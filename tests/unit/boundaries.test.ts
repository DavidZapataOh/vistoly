import { afterEach, describe, expect, it, vi } from "vitest";
import { ageInBogota, bogotaIsoDate, minorHasTurnedAdult } from "@/lib/expediente/adult-age";
import { optionsFor } from "@/lib/expediente/options";
import { screenIssues } from "@/lib/expediente/wizard";
import { evaluateDs160Coherence } from "@/lib/visa-engine/coherence-ds160";
import { fieldIssue } from "@/lib/visa-engine/answer-validation";
import { REPEAT_GROUPS, writeEntries } from "@/lib/visa-engine/ds160/repeat";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import type { Ds160Answers, Ds160AnswerValue } from "@/lib/visa-engine/ds160/types";
import { isAnswerValid } from "@/lib/visa-engine/ds160/validate";
import { isFieldVisible } from "@/lib/visa-engine/mapping";
import { guideOf } from "../simulation/check";
import { add, FACTORS, readLevels } from "../simulation/combinations";
import { fillForm } from "../simulation/form";
import { planTraveler, random, type Plan } from "../simulation/traveler";

const field = (id: string) => US_B1B2_DS160_SCHEMA.fields.find((item) => item.id === id)!;
const takes = (id: string, value: Ds160AnswerValue) => isAnswerValid(field(id), value);
const day = (from: string, days: number) => new Date(Date.parse(from) + days * 86_400_000).toISOString().slice(0, 10);
afterEach(() => vi.useRealTimers());

/** People who between them are asked every question. */
const people = (() => {
  const r = random(7);
  const found: Ds160Answers[] = [];
  const open = (id: string) => found.some((answers) => isFieldVisible(field(id), answers));
  const wanted: Plan[] = [
    { AGE: "adult", maritalStatus: "married", spouseSameAddress: "no", spouseAddressUnknown: "no", payer: "family_co", payerSameAddress: "no", workStatus: "employed", previousJobKind: "employed", UNKNOWN_BOSS: "no" },
    { AGE: "adult", maritalStatus: "divorced", payer: "company", workStatus: "business", previousJobKind: "freelance", groupTravel: "yes" },
    { AGE: "adult", maritalStatus: "single", workStatus: "unemployed", previousJobKind: "business" },
    { AGE: "adult", workStatus: "student", previousJobKind: "employed", groupTravel: "no", RELATIVES: "distant", photoLater: "no", stayType: "hotel" },
  ];
  for (const plan of wanted) {
    for (const more of [{ US_HISTORY: "been", NEVER_HAD_VISA: "no", RELATIVES: "close", stayType: "host", contactSource: "other", OTHER_MAIL: "yes", UNKNOWN_FATHER: "no", UNKNOWN_MOTHER: "no", LIVES_IN: "ESP", travelingWithOthers: "yes" }] as Plan[]) add(plan, more, r);
    // Every other question is opened.
    for (const item of FACTORS) if (item.levels.includes("yes") && plan[item.id] === undefined) add(plan, { [item.id]: "yes" }, r);
    found.push(planTraveler(found.length + 1, plan).answers);
  }
  const asked = US_B1B2_DS160_SCHEMA.fields.filter((item) => item.assumed === undefined && !open(item.id)).map((item) => item.id);
  return { found, asked };
})();

describe("the last letter that fits and one more", () => {
  /** What the boxes of the form take, as known from outside. Names go in cut, because the passport says them whole. */
  const ROOM: Array<[RegExp, number]> = [
    [/Explain$|Duties$|Reason$/, 250],
    [/(City|State)$/, 20],
    [/(Street|Address)$/, 80],
    [/^(employerName|previousEmployer|schoolName|groupName|organizationNames|stayName)$/, 75],
    [/^(jobTitle|previousJobTitle|schoolCourse|militaryRank|militarySpecialty|clanName|payerCompanyRelationship)$/, 40],
  ];
  const texts = US_B1B2_DS160_SCHEMA.fields.filter((item) => (item.type === "text" || item.type === "textarea") && ROOM.some(([name]) => name.test(item.id)) && !/^(us|usContact|arrival|departure|usDriverLicense)State$/.test(item.id));

  it("asks these people everything", () => {
    expect(people.asked).toEqual([]);
  });

  it.each(texts.map((item) => item.id))("%s", (id) => {
    const room = ROOM.find(([name]) => name.test(id))![1];
    // An address has two lines of 40, and a word is not split between them.
    const words = (length: number) => (room === 80 ? `${"A".repeat(40)} ${"B".repeat(length - 41 + 1)}`.slice(0, length + 1) : "A".repeat(length));
    const full = words(room);
    // Only a hotel has a name of an organization here.
    const answers = people.found.find((item) => isFieldVisible(field(id), item) && (id !== "stayName" || item.stayType === "hotel"))!;
    expect(takes(id, full), "the last letter").toBe(true);
    expect(takes(id, `${full}A`), "one more").toBe(false);
    expect(fieldIssue(field(id), `${full}A`)).toMatch(/Escríbelo más corto|más corto/);
    const before = fillForm(guideOf(answers).pages, answers).map((item) => item.box);
    const { pages, translated } = guideOf({ ...answers, [id]: full, ...(id === "jobTitle" ? { occupationArea: "other" } : {}) });
    expect(fillForm(pages, translated).filter((item) => !before.includes(item.box))).toEqual([]);
    // The DS-160 has no box for the name of the hotel where somebody stays.
    if (id !== "stayName") expect(JSON.stringify(pages)).toContain(full.slice(-20));
  });

  it("names of 33 letters go in whole, and longer ones up to where they fit", () => {
    const name = `${"A".repeat(20)} ${"B".repeat(12)}`;
    const whole = guideOf({ ...people.found[0]!, surnames: name });
    expect(JSON.stringify(whole.pages)).toContain(`"${name}"`);
    const longer = guideOf({ ...people.found[0]!, surnames: `${name}B` });
    expect(longer.pages.flatMap((page) => page.fields).find((row) => row.id === "surnames")!.valueEn).toBe(name);
    expect(fillForm(longer.pages, longer.translated)).toEqual([]);
  });
});

describe("the first and the last number", () => {
  it.each<[string, Ds160AnswerValue[], Ds160AnswerValue[]]>([
    ["stayLengthDays", [1, 999], [0, 1000, 1.5, -1]],
    ["lastStayDays", [1, 9999], [0, 10_000, 2.5]],
    ["monthlyIncome", [0, 1_000_000_000], [-1, 1_000_000_001]],
    ["primaryPhone", ["6041234", "300 123 4567", "+123456789012345"], ["604123", "1234567890123456"]],
    ["passportNumber", ["AO123", "AO1234567890"], ["AO12", "AO12345678901"]],
    ["nationalId", ["12345", "1".repeat(20)], ["1234", "1".repeat(21)]],
    ["visaNumber", ["L1234567", "AB1234567890"], ["L123456", "L12345678", "AB123456789", "AB12345678901"]],
    ["usSsn", ["123-45-6789"], ["123-45-678", "123-45-67890"]],
    ["email", [`${"a".repeat(41)}@mail.com`], [`${"a".repeat(42)}@mail.com`]],
    ["visaLostYear", ["1900", String(new Date().getUTCFullYear())], ["1899", String(new Date().getUTCFullYear() + 1)]],
    ["homePostal", ["1", "1234567890"], ["12345678901"]],
  ])("%s", (id, good, bad) => {
    expect(good.filter((value) => !takes(id, value))).toEqual([]);
    expect(bad.filter((value) => takes(id, value))).toEqual([]);
  });

  it.each(REPEAT_GROUPS.map((group) => [group.listId, group] as const))("%s takes its last one and not another", (listId, group) => {
    const answers = { ...people.found[0]!, birthDate: "1950-01-01", maritalStatus: "divorced" };
    const samples: Record<string, Ds160AnswerValue> = Object.fromEntries(
      people.found.flatMap((person) => group.fields.filter((id) => String(person[id] ?? "") && isFieldVisible(field(id), person)).map((id) => [id, person[id]!])),
    );
    const many = (count: number) => writeEntries(Array.from({ length: count }, (_, index) => ({ ...samples, ...("lastArrivalDate" in samples ? { lastArrivalDate: `20${10 + index}-03-01`, lastStayDays: 1, lastStayPeriod: "days" } : {}) })));
    expect(takes(listId, many(group.max))).toBe(true);
    expect(takes(listId, many(group.max + 1))).toBe(false);
    expect(screenIssues([field(listId)], { ...answers, [listId]: many(group.max + 1) })[0]?.message).toContain(`solo caben ${group.max + 1}`);
  });
});

describe("yesterday, today and tomorrow", () => {
  const BEFORE = ["schoolStart", "schoolEnd", "previousJobStart", "previousJobEnd"];
  const LATER = ["passportExpiryDate", "arrivalDate", "tripEndDate"];
  const dates = US_B1B2_DS160_SCHEMA.fields.filter((item) => item.type === "date").map((item) => item.id);

  // The day changes in Bogotá five hours after it changes in UTC.
  it.each(["2026-07-31T12:00:00Z", "2026-08-01T04:59:59Z", "2026-08-01T05:00:00Z", "2027-01-01T03:00:00Z", "2028-02-29T15:00:00Z", "2028-03-01T04:00:00Z"])("at %s", (now) => {
    vi.useFakeTimers({ now: new Date(now) });
    const today = bogotaIsoDate();
    for (const id of dates.filter((item) => !LATER.includes(item))) {
      expect([id, takes(id, day(today, -1)), takes(id, today), takes(id, day(today, 1))]).toEqual([id, true, !BEFORE.includes(id), false]);
    }
    const trip = (arrivalDate: string) => screenIssues([field("arrivalDate")], { arrivalDate }).length;
    expect([trip(day(today, -3)), trip(today), trip(day(today, 1))]).toEqual([1, 0, 0]);
    const back = (tripEndDate: string) => screenIssues([field("tripEndDate")], { specificPlans: "yes", arrivalDate: day(today, 10), tripEndDate }).length;
    expect([back(day(today, 9)), back(day(today, 10)), back(day(today, 11))]).toEqual([1, 1, 0]);
  });

  it("nothing happens before the day somebody was born", () => {
    const birthDate = "1990-04-12";
    for (const id of ["passportIssueDate", "lastArrivalDate", "visaIssueDate", "jobStartDate", "previousJobStart", "schoolStart", "militaryStart"]) {
      const told = (date: string) => screenIssues([field(id)], { birthDate, [id]: date }).some((issue) => issue.id === id);
      expect([id, told("1990-04-11"), told("1990-04-12")]).toEqual([id, true, false]);
    }
  });

  it("nothing ends before it starts, and it can end the same day", () => {
    for (const [start, end] of [["previousJobStart", "previousJobEnd"], ["schoolStart", "schoolEnd"], ["militaryStart", "militaryEnd"], ["marriageDate", "marriageEndDate"]] as const) {
      const told = (date: string) => screenIssues([field(end)], { [start]: "2020-05-10", [end]: date }).some((issue) => issue.id === end);
      expect([end, told("2020-05-09"), told("2020-05-10"), told("2020-05-11")]).toEqual([end, true, false, false]);
    }
  });

  it("no date exists that is not in the calendar", () => {
    for (const id of dates) expect([id, ...["2023-02-29", "2023-02-31", "2023-13-01", "2023-00-10", "0202-01-01", ""].filter((value) => takes(id, value))]).toEqual([id]);
    expect(takes("birthDate", "2024-02-29")).toBe(true);
  });
});

describe("birthdays", () => {
  const NOW = "2027-03-01T12:00:00Z";
  const kinds = (id: string, screen: string, birthDate: string) => optionsFor(field(id), screen, { birthDate }).length;

  it("one day before 14, and the day itself", () => {
    vi.useFakeTimers({ now: new Date(NOW) });
    expect([ageInBogota("2013-03-02"), ageInBogota("2013-03-01")]).toEqual([13, 14]);
    for (const [id, screen, child, grown] of [["maritalStatus", "marital", 1, 6], ["workStatus", "occupation", 2, 7], ["previousJobKind", "previous-job-question", 2, 8]] as const) {
      expect([id, kinds(id, screen, "2013-03-02"), kinds(id, screen, "2013-03-01")]).toEqual([id, child, grown]);
    }
  });

  it("one day before 18, and the day itself, also when born on February 29", () => {
    vi.useFakeTimers({ now: new Date(NOW) });
    expect([minorHasTurnedAdult("2009-03-02"), minorHasTurnedAdult("2009-03-01")]).toEqual([false, true]);
    vi.setSystemTime(new Date("2026-02-28T12:00:00Z"));
    expect(minorHasTurnedAdult("2008-02-29")).toBe(false);
    vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
    expect(minorHasTurnedAdult("2008-02-29")).toBe(true);
  });

  it("five years in today's job, and one day less", () => {
    vi.useFakeTimers({ now: new Date(NOW) });
    const answer = (jobStartDate: string): Ds160Answers => ({ birthDate: "1980-01-01", workStatus: "employed", jobStartDate, previousJobKind: "same" });
    const told = (start: string) => screenIssues([field("previousJobKind")], answer(start)).length;
    expect([told("2022-03-01"), told("2022-03-02")]).toEqual([0, 1]);
  });
});

describe("the review notices what stopped being true", () => {
  const person = () => people.found[0]!;
  const red = (answers: Ds160Answers) => evaluateDs160Coherence({ ds160: answers }).filter((flag) => flag.severity === "roja").map((flag) => flag.ruleId);

  it("a second trip from before birth, and the same nationality twice", () => {
    expect(red(person())).toEqual([]);
    const trips = writeEntries([{ lastArrivalDate: "1970-01-01", lastStayDays: 3, lastStayPeriod: "days" }]);
    expect(red({ ...person(), otherUsVisits: trips })).toContain("date_against_birth:otherUsVisits");
    const third = writeEntries([{ otherNationality: String(person().nationality), otherPassport: "no" }]);
    expect(red({ ...person(), otherNationalities: third })).toContain("answers_contradict:otherNationalities");
    expect(red({ ...person(), nationality: String(person().otherNationality) })).toContain("answers_contradict:otherNationality");
  });

  it("covers every kind of situation with these people", () => {
    expect(readLevels(person(), FACTORS).filter((level) => level >= 0).length).toBeGreaterThan(70);
  });
});
