import { isParentUnknown, relativesInUs } from "@/lib/expediente/family";
import { usHistory } from "@/lib/expediente/trip";
import { isSupervisorUnknown } from "@/lib/expediente/work";
import { ageOf } from "@/lib/expediente/options";
import { readEntries, repeatGroup } from "@/lib/visa-engine/ds160/repeat";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import { isFieldVisible } from "@/lib/visa-engine/mapping";
import type { Plan, random } from "./traveler";

type Random = ReturnType<typeof random>;
export type Factor = { id: string; levels: string[]; needs?: Plan; read: (answers: Ds160Answers) => string };

const DAY = 86_400_000;
const text = (value: unknown) => String(value ?? "");
const schema = US_B1B2_DS160_SCHEMA;
const byId = new Map(schema.fields.map((field) => [field.id, field]));
/** Two boxes that one question of the page answers, or that nobody is asked. */
const TOGETHER = new Set(["beenToUs", "hadUsVisa", "immediateRelativesInUs", "otherRelativesInUs", "mailingSame", "previouslyEmployed"]);

/** The question before this one already says so. */
const CHOSEN_BEFORE = new Set(["hotel", "company", "employer"]);
const NEEDS: Record<string, Plan> = {
  usContactRelationship: { contactSource: "other" },
  otherPreviousJobs: { previousJobKind: "employed" },
  workFromHome: { workStatus: "freelance" },
  previousWorkFromHome: { previousJobKind: "freelance" },
};

const SITUATIONS: Factor[] = [
  { id: "AGE", levels: ["baby", "child", "teen", "adult", "old"], read: (a) => { const age = ageOf(a); return age === null ? "" : age < 6 ? "baby" : age < 14 ? "child" : age < 18 ? "teen" : age < 65 ? "adult" : "old"; } },
  { id: "NATIONALITY", levels: ["COL", "VEN"], read: (a) => text(a.nationality) },
  { id: "LIVES_IN", levels: ["COL", "ESP", "USA"], read: (a) => text(a.homeCountry) },
  { id: "US_HISTORY", levels: ["first", "been", "visa-only"], read: (a) => text(usHistory(a)) },
  { id: "NEVER_HAD_VISA", levels: ["yes", "no"], needs: { US_HISTORY: "been" }, read: (a) => (a.beenToUs === "yes" ? (a.hadUsVisa === "no" ? "yes" : "no") : "") },
  { id: "VISA_ISSUED", levels: ["before 2008", "later"], needs: { US_HISTORY: "visa-only" }, read: (a) => (a.hadUsVisa === "yes" && text(a.visaIssueDate) && a.visaIssueDate !== "DO_NOT_KNOW" ? (text(a.visaIssueDate) < "2008" ? "before 2008" : "later") : "") },
  { id: "RELATIVES", levels: ["none", "close", "distant"], read: (a) => text(relativesInUs(a)) },
  { id: "OTHER_MAIL", levels: ["yes", "no"], read: (a) => (a.mailingSame === "no" ? "yes" : "no") },
  { id: "UNKNOWN_FATHER", levels: ["yes", "no"], read: (a) => (isParentUnknown("father", a) ? "yes" : "no") },
  { id: "UNKNOWN_MOTHER", levels: ["yes", "no"], read: (a) => (isParentUnknown("mother", a) ? "yes" : "no") },
  { id: "UNKNOWN_BOSS", levels: ["yes", "no"], needs: { previousJobKind: "employed" }, read: (a) => (a.previousJobKind === "employed" ? (isSupervisorUnknown(a) ? "yes" : "no") : "") },
  { id: "JOB_START", levels: ["recent", "old"], needs: { workStatus: "employed" }, read: (a) => (["employed", "freelance", "business", "student"].includes(text(a.workStatus)) && text(a.jobStartDate) ? (text(a.jobStartDate) > new Date(Date.now() - 1826 * DAY).toISOString() ? "recent" : "old") : "") },
];

/** Every question with options, every list and every situation that changes what is asked. */
export const FACTORS: Factor[] = [
  ...SITUATIONS,
  ...schema.fields
    .filter((field) => (field.type === "select" || field.type === "yesno") && field.assumed === undefined && !TOGETHER.has(field.id))
    .map((field) => ({ id: field.id, levels: field.options!.map((option) => option.value).filter((value) => field.id !== "usContactRelationship" || !CHOSEN_BEFORE.has(value)), needs: NEEDS[field.id], read: (a: Ds160Answers) => (isFieldVisible(field, a) ? text(a[field.id]) : "") })),
  ...schema.fields
    .filter((field) => field.type === "repeat")
    .map((field) => ({ id: field.id, levels: ["0", "1", "2"].slice(0, repeatGroup(field.id)!.max + 1), read: (a: Ds160Answers) => (isFieldVisible(field, a) ? String(Math.min(2, readEntries(repeatGroup(field.id)!, a[field.id]).length)) : "") })),
];
const factor = new Map(FACTORS.map((item) => [item.id, item]));

/** The situation that answers this box in the page. */
function asPlan(fieldId: string, value: string): Plan {
  switch (fieldId) {
    case "beenToUs": return { US_HISTORY: value === "yes" ? "been" : "first" };
    case "hadUsVisa": return { US_HISTORY: value === "yes" ? "visa-only" : "first" };
    case "immediateRelativesInUs": return { RELATIVES: value === "yes" ? "close" : "none" };
    case "previouslyEmployed": return { previousJobKind: value === "yes" ? "employed" : "student" };
    default: return { [fieldId]: value };
  }
}

/** Adds these answers and the ones that open their questions. False when they cannot go with the rest. */
export function add(plan: Plan, wanted: Plan, r: Random): boolean {
  const next = { ...plan };
  const queue = Object.entries(wanted);
  while (queue.length > 0) {
    const [id, value] = queue.pop()!;
    if (next[id] !== undefined) {
      if (next[id] !== value) return false;
      continue;
    }
    next[id] = value;
    const rule = byId.get(id)?.showIf;
    if (rule) {
      const open = (given: string) => (rule.in ? rule.in.includes(given) : rule.notIn ? !rule.notIn.includes(given) : rule.notEquals !== undefined ? given !== rule.notEquals : given === rule.equals);
      const levels = (TOGETHER.has(rule.field) ? ["yes", "no"] : (factor.get(rule.field)?.levels ?? [])).filter(open);
      if (levels.length > 0) {
        const parents = levels.map((level) => asPlan(rule.field, level));
        const agreed = parents.find((parent) => Object.entries(parent).every(([key, given]) => next[key] === given));
        // Someone who has been there had a visa too.
        const both = rule.field === "hadUsVisa" && levels.includes("yes") && next.US_HISTORY === "been";
        const worked = rule.field === "previouslyEmployed" && levels.includes("yes") && ["employed", "freelance", "business"].includes(next.previousJobKind ?? "");
        if (!agreed && !both && !worked) queue.push(...Object.entries(r.pick(parents)));
      }
    }
    for (const [key, given] of Object.entries(factor.get(id)?.needs ?? {})) {
      if (next[key] === undefined) queue.push([key, given]);
    }
  }
  Object.assign(plan, next);
  return true;
}

/** What everybody answered, by position, with -1 for what nobody asked them. */
export function readLevels(answers: Ds160Answers, factors: Factor[]): number[] {
  return factors.map((item) => item.levels.indexOf(item.read(answers)));
}

/** Combinations of that many answers that already happened together. */
export class Covered {
  private seen = new Map<number, Uint8Array>();
  private groups: number[][] = [];
  private left: Array<[number, number]> = [];
  private impossible: Array<[number, number]> = [];
  private tried = new Map<number, Uint8Array>();
  total = 0;
  done = 0;
  constructor(readonly factors: Factor[], readonly strength: 2 | 3, shard = 0, shards = 1, impossible?: (plan: Plan) => boolean) {
    let index = 0;
    const visit = (group: number[]) => {
      if (group.length === strength) {
        if (index++ % shards !== shard) return;
        const size = group.reduce((product, item) => product * factors[item]!.levels.length, 1);
        this.seen.set(this.groups.length, new Uint8Array(size));
        this.tried.set(this.groups.length, new Uint8Array(size));
        this.groups.push(group);
        for (let cell = 0; cell < size; cell += 1) {
          if (impossible?.(this.plan(this.groups.length - 1, cell))) continue;
          this.left.push([this.groups.length - 1, cell]);
          this.total += 1;
        }
        return;
      }
      for (let item = (group.at(-1) ?? -1) + 1; item < factors.length; item += 1) visit([...group, item]);
    };
    visit([]);
  }
  mark(levels: number[]) {
    for (let index = 0; index < this.groups.length; index += 1) {
      let cell = 0;
      for (const item of this.groups[index]!) {
        const level = levels[item]!;
        if (level < 0) { cell = -1; break; }
        cell = cell * this.factors[item]!.levels.length + level;
      }
      if (cell < 0) continue;
      const cells = this.seen.get(index)!;
      if (!cells[cell]) { cells[cell] = 1; this.done += 1; }
    }
  }
  /** Nobody else has anything new to try. */
  get finished() {
    return this.left.length === 0;
  }
  private plan(index: number, cell: number): Plan {
    const plan: Plan = {};
    for (const item of [...this.groups[index]!].reverse()) {
      const { id, levels } = this.factors[item]!;
      plan[id] = levels[cell % levels.length]!;
      cell = Math.floor(cell / levels.length);
    }
    return plan;
  }
  private place(plan: Plan): [number, number] {
    const items = Object.keys(plan).map((id) => this.factors.findIndex((item) => item.id === id)).sort((a, b) => a - b);
    const index = this.groups.findIndex((group) => group.every((item, at) => item === items[at]));
    return [index, items.reduce((cell, item) => cell * this.factors[item]!.levels.length + this.factors[item]!.levels.indexOf(plan[this.factors[item]!.id]!), 0)];
  }
  /** Never happened, although people tried. */
  missing(only?: Plan[]): Plan[] {
    if (only) return only.filter((plan) => { const [index, cell] = this.place(plan); return !this.seen.get(index)![cell]; });
    return [...this.left, ...this.impossible].filter(([index, cell]) => !this.seen.get(index)![cell]).map(([index, cell]) => this.plan(index, cell));
  }
  /** Somebody who tries as many missing combinations as fit together. */
  next(r: Random, tries = 400, limit = 12): Plan {
    const plan: Plan = {};
    for (let count = 0; count < tries && this.left.length > 0; count += 1) {
      const at = r.int(0, this.left.length - 1);
      const [index, cell] = this.left[at]!;
      if (this.seen.get(index)![cell] || this.tried.get(index)![cell]! >= limit) {
        if (!this.seen.get(index)![cell]) this.impossible.push([index, cell]);
        this.left[at] = this.left.at(-1)!;
        this.left.pop();
        continue;
      }
      if (add(plan, this.plan(index, cell), r)) this.tried.get(index)![cell]! += 1;
    }
    for (const item of this.factors) if (plan[item.id] === undefined) add(plan, { [item.id]: r.pick(item.levels) }, r);
    for (const item of this.factors) plan[item.id] ??= r.pick(item.levels);
    plan.DIAGNOSIS = r.chance(0.5) ? "yes" : "no";
    plan.PASSPORT = r.chance(0.5) ? "yes" : "no";
    return plan;
  }
}

/** One topic: every answer with every other, and a question only when the ones before open it. */
type Branch = { id: string; levels: string[]; when?: (plan: Plan) => boolean };
const each = (id: string, when?: Branch["when"], levels?: string[]): Branch => ({ id, levels: levels ?? factor.get(id)!.levels, when });
const is = (id: string, ...values: string[]) => (plan: Plan) => values.includes(plan[id]!);
const all = (...rules: Array<(plan: Plan) => boolean>) => (plan: Plan) => rules.every((rule) => rule(plan));
const PERSON = is("payer", "family_co", "host_us", "other");
const PARTNER = is("maritalStatus", "married", "common_law", "separated");
const HAD_VISA = (plan: Plan) => plan.US_HISTORY === "visa-only" || (plan.US_HISTORY === "been" && plan.NEVER_HAD_VISA === "no");

export const TOPICS: Record<string, Branch[]> = {
  work: [
    each("AGE"), each("LIVES_IN"), each("workStatus"),
    each("JOB_START", is("workStatus", "employed", "freelance", "business", "student")), each("workFromHome", is("workStatus", "freelance", "business")),
    each("previousJobKind"), each("previousWorkFromHome", is("previousJobKind", "freelance", "business")), each("UNKNOWN_BOSS", is("previousJobKind", "employed")),
    each("otherPreviousJobs", is("previousJobKind", "employed", "freelance", "business")), each("attendedSchool"),
  ],
  family: [
    each("AGE", undefined, ["child", "adult"]), each("maritalStatus"), each("spouseSameAddress", PARTNER), each("spouseAddressUnknown", all(PARTNER, is("spouseSameAddress", "no"))),
    each("otherFormerSpouses", is("maritalStatus", "divorced")), each("UNKNOWN_FATHER"), each("fatherInUs", is("UNKNOWN_FATHER", "no")), each("UNKNOWN_MOTHER"), each("motherInUs", is("UNKNOWN_MOTHER", "no")),
    each("RELATIVES"), each("relativeRelationship", is("RELATIVES", "close")), each("otherImmediateRelatives", is("RELATIVES", "close"), ["0", "2"]),
  ],
  trip: [
    each("maritalStatus", undefined, ["single", "married"]), each("payer"), each("payerRelationship", PERSON), each("payerSameAddress", PERSON), each("stayType"), each("contactSource"),
    each("usContactRelationship", is("contactSource", "other")), each("specificPlans"), each("travelingWithOthers"), each("groupTravel", is("travelingWithOthers", "yes")),
    each("otherCompanions", all(is("travelingWithOthers", "yes"), is("groupTravel", "no")), ["0", "2"]),
  ],
  visits: [
    each("AGE", undefined, ["child", "adult"]), each("US_HISTORY"), each("NEVER_HAD_VISA", is("US_HISTORY", "been")), each("lastStayPeriod", is("US_HISTORY", "been")),
    each("usDriverLicense", is("US_HISTORY", "been")), each("otherUsLicenses", all(is("US_HISTORY", "been"), is("usDriverLicense", "yes")), ["0", "1"]), each("otherUsVisits", is("US_HISTORY", "been"), ["0", "2"]),
    ...["VISA_ISSUED", "visaSameType", "visaSameCountry", "visaTenPrinted", "visaLost", "visaCancelled"].map((id) => each(id, HAD_VISA)), each("visaRefused"),
  ],
  identity: [
    each("NATIONALITY"), each("hasOtherNationality"), each("otherPassport", is("hasOtherNationality", "yes")), each("otherNationalities", is("hasOtherNationality", "yes")), each("permanentResidentElsewhere"),
    each("usedOtherName"), each("moreOtherNames", is("usedOtherName", "yes")), each("lostPassport"), each("otherLostPassports", is("lostPassport", "yes")),
    each("militaryService"), each("otherMilitary", is("militaryService", "yes")), each("hasUsNumbers"),
  ],
  contact: [each("LIVES_IN"), each("AGE"), each("OTHER_MAIL"), each("usedOtherPhone"), each("usedOtherEmail"), each("usesSocialMedia"), each("organizationMember"), each("clanMember"), each("traveledAbroad"), each("photoLater")],
};

export function topicPlans(topic: string): Plan[] {
  return TOPICS[topic]!.reduce<Plan[]>((plans, { id, levels, when }) => plans.flatMap((plan) => (when && !when(plan) ? [plan] : levels.map((level) => ({ ...plan, [id]: level })))), [{}]);
}

/** Questions that only make sense after this one, directly or through another. */
export function followUps(fieldId: string): string[] {
  const direct = schema.fields.filter((field) => field.showIf?.field === fieldId).map((field) => field.id);
  return [...direct, ...direct.flatMap(followUps)];
}

const KIDS = ["baby", "child"];
/** Why two answers never go together. What is not here and never happened is a question nobody can answer. */
export function isImpossible(plan: Plan, r: Random): boolean {
  if (!add({}, plan, r) && !add({}, plan, r)) return true;
  const has = (id: string, ...values: string[]) => plan[id] !== undefined && (values.length === 0 || values.includes(plan[id]!));
  const partnerless = has("maritalStatus", "single", "divorced", "widowed") || has("otherFormerSpouses") || has("AGE", ...KIDS);
  const spouse = ["payerRelationship", "companionRelationship", "relativeRelationship", "usContactRelationship"].some((id) => has(id, "spouse"));
  const jobless = has("workStatus", "student", "retired", "homemaker", "unemployed") || has("AGE", ...KIDS);
  const noEarlierJob = has("previousJobKind", "student", "homemaker", "retired", "unemployed", "same") || has("AGE", ...KIDS);
  return [
    partnerless && (spouse || has("spouseSameAddress") || has("spouseAddressUnknown") || (has("AGE") && (has("maritalStatus") || has("otherFormerSpouses")))),
    jobless && (has("payer", "employer") || has("occupationArea") || has("workFromHome") || (has("AGE") && has("workStatus"))),
    has("workStatus", "retired", "homemaker", "unemployed") && has("JOB_START"),
    noEarlierJob && (has("previousWorkFromHome") || has("UNKNOWN_BOSS") || has("otherPreviousJobs") || (has("AGE") && has("previousJobKind"))),
    has("previousWorkFromHome") && (has("previousJobKind", "employed") || has("UNKNOWN_BOSS")),
    has("workFromHome", "yes") && has("workStatus", "employed"),
    has("UNKNOWN_BOSS") && has("previousJobKind"),
    has("previousJobKind", "same") && has("JOB_START", "recent"),
    has("contactSource", "host") && has("stayType", "hotel"),
    has("contactSource", "hotel") && has("stayType", "host"),
    has("usContactRelationship") && has("contactSource", "hotel", "company"),
    spouse && has("RELATIVES", "none", "distant"),
    has("VISA_ISSUED", "before 2008") && has("AGE", "baby", "child", "teen"),
    has("VISA_ISSUED") && has("US_HISTORY", "first"),
    has("payerSameAddress", "yes") && has("payer", "company"),
    has("JOB_START", "old") && has("AGE", "baby"),
    has("NEVER_HAD_VISA") && has("US_HISTORY"),
    has("NEVER_HAD_VISA", "yes") && ["VISA_ISSUED", "visaLost", "visaCancelled", "visaSameType", "visaSameCountry", "visaTenPrinted"].some((id) => has(id)),
  ].some(Boolean);
}
