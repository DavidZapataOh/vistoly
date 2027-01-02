import { bogotaIsoDate } from "@/lib/expediente/adult-age";
import { wholeDate } from "@/lib/expediente/month-date";
import { ageOf } from "@/lib/expediente/options";
import { isStudent } from "@/lib/expediente/work";
import { readEntries, repeatGroup, writeEntries } from "@/lib/visa-engine/ds160/repeat";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";

const SCHOOL_FROM_TODAY: Record<string, string> = {
  schoolName: "employerName",
  schoolStart: "jobStartDate",
  schoolCountry: "employerCountry",
  schoolStreet: "employerStreet",
  schoolCity: "employerCity",
  schoolState: "employerState",
};
/** Age at which Colombian children start secondary school. */
const SECONDARY_AGE = 12;

function yesterday(): string {
  return bogotaIsoDate(new Date(Date.now() - 86_400_000));
}

/** The DS-160 counts the school of today too, even for someone who never studied anywhere else. */
function withCurrentSchool(answers: Ds160Answers): Ds160Answers {
  const age = ageOf(answers);
  if (!isStudent(answers) || answers.attendedSchool !== "no" || (age !== null && age < SECONDARY_AGE)) return answers;
  // A date of today is refused, so someone who started today has nothing to put yet.
  if (wholeDate(answers.jobStartDate) > yesterday()) return answers;
  const course = String(answers.jobDuties ?? "").split(/[,.;\n]/).find((part) => (part.match(/[a-záéíóúñü]/gi) ?? []).length > 2)?.trim() ?? "Estudios";
  return {
    ...answers,
    attendedSchool: "yes",
    ...Object.fromEntries(Object.entries(SCHOOL_FROM_TODAY).map(([id, from]) => [id, answers[from] ?? ""])),
    schoolCourse: course.length > 40 ? course.slice(0, 41).replace(/\s+\S*$/, "").slice(0, 40) : course,
    schoolEnd: yesterday(),
    // "No" also takes back whatever was listed before.
    otherSchools: "",
  };
}

/** The form starts with the last visit, and people remember them in any order. */
function withVisitsInOrder(answers: Ds160Answers): Ds160Answers {
  const group = repeatGroup("otherUsVisits")!;
  const others = readEntries(group, answers.otherUsVisits);
  if (answers.beenToUs !== "yes" || others.length === 0) return answers;
  const first = Object.fromEntries(group.fields.map((id) => [id, answers[id] ?? ""]));
  const [last, ...rest] = [first, ...others].sort((a, b) => String(b.lastArrivalDate ?? "").localeCompare(String(a.lastArrivalDate ?? "")));
  return { ...answers, ...Object.fromEntries(group.fields.map((id) => [id, last![id] ?? ""])), otherUsVisits: writeEntries(rest) };
}

/** Where the answers about the school of today come from, or null when the traveler wrote about that school on its own. */
export function currentSchoolSource(saved: Ds160Answers): Record<string, string> | null {
  return saved.attendedSchool === "no" && withCurrentSchool(saved).attendedSchool === "yes" ? { ...SCHOOL_FROM_TODAY, schoolCourse: "jobDuties" } : null;
}

/** The dossier as the DS-160 asks for it. */
export function formAnswers(answers: Ds160Answers): Ds160Answers {
  return withCurrentSchool(withVisitsInOrder(answers));
}
