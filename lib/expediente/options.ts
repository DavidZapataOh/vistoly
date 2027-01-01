import { ageInBogota } from "@/lib/expediente/adult-age";
import { contactSourceAllowed } from "@/lib/expediente/trip";
import { isWorking, previousKindOptions, startedRecently } from "@/lib/expediente/work";
import type { Ds160Answers, Ds160Field, Ds160Option } from "@/lib/visa-engine/ds160/types";

const WITH_PARTNER = new Set(["married", "common_law", "separated"]);

export function ageOf(answers: Ds160Answers): number | null {
  return ageInBogota(String(answers.birthDate ?? ""));
}

/** The DS-160 calls spouse only who is married or lives in a common-law marriage. Before the question, anyone may be. */
export function mayHaveSpouse(answers: Ds160Answers): boolean {
  return !answers.maritalStatus || WITH_PARTNER.has(String(answers.maritalStatus));
}

/** The options of a question that can be true for this traveler, in their words. */
export function optionsFor(field: Ds160Field, screenId: string, answers: Ds160Answers): Ds160Option[] {
  const options = field.options ?? [];
  const age = ageOf(answers);
  const without = (...values: string[]) => options.filter((option) => !values.includes(option.value));
  const named = (list: Ds160Option[], names: Record<string, string>) =>
    list.map((option) => (names[option.value] ? { ...option, labelEs: names[option.value]! } : option));
  switch (field.id) {
    case "contactSource":
      return named(
        options.filter((option) => contactSourceAllowed(option.value, answers)),
        answers.stayType === "host" ? { other: "Sí, otra persona" } : {},
      );
    case "usContactRelationship":
      // The hotel and the company are chosen in the question before.
      return without("hotel", "company", "employer", ...(mayHaveSpouse(answers) ? [] : ["spouse"]));
    case "payerRelationship":
    case "companionRelationship":
    case "relativeRelationship": {
      const list = mayHaveSpouse(answers) ? options : without("spouse");
      const spouse = answers.maritalStatus === "common_law" ? "Pareja con la que vives" : "Esposo o esposa";
      return answers.maritalStatus ? named(list, { spouse }) : list;
    }
    case "payer":
      return answers.workStatus && answers.workStatus !== "employed" && answers.workStatus !== "business" && !isWorking(answers)
        ? without("employer")
        : options;
    case "maritalStatus":
      return age !== null && age < 14 ? options.filter((option) => option.value === "single") : options;
    case "workStatus":
      return age !== null && age < 14
        ? named(
            options.filter((option) => ["student", "unemployed"].includes(option.value)),
            { unemployed: "Todavía no estudio" },
          )
        : options;
    case "previousJobKind": {
      const kinds = previousKindOptions(options, screenId);
      if (screenId === "previous-job-question" && age !== null && age < 14) {
        return named(kinds.filter((option) => ["student", "same"].includes(option.value)), { same: "Nada más" });
      }
      return startedRecently(answers) ? kinds.filter((option) => option.value !== "same") : kinds;
    }
    default:
      return options;
  }
}
