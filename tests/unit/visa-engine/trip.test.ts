import { describe, expect, it } from "vitest";
import { buildCeacPages, flattenCeacFields } from "@/lib/ds160/ceac-pages";
import { returnDate, usHistory, withTripAnswers } from "@/lib/expediente/trip";
import { ds160FieldById } from "@/lib/visa-engine/ds160/schema";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import { isFieldVisible } from "@/lib/visa-engine/mapping";

const apply = (answers: Ds160Answers, change: Ds160Answers) => ({ ...answers, ...withTripAnswers(answers, change) });
const row = (answers: Ds160Answers, id: string) =>
  flattenCeacFields(buildCeacPages(answers)).find((item) => item.id === id)?.valueEn;

describe("trip answers", () => {
  it("work out the return date, or the days when the traveler has tickets", () => {
    expect(returnDate({ arrivalDate: "2027-06-15", stayLengthDays: 12 })).toBe("2027-06-27");
    expect(returnDate({ arrivalDate: "2027-02-31", stayLengthDays: 12 })).toBeNull();
    const planned = apply({ stayLengthDays: 12 }, { arrivalDate: "2027-06-15" });
    expect(planned.tripEndDate).toBe("2027-06-27");
    expect(apply(planned, { tripEndDate: "2027-06-20" }).stayLengthDays).toBe(5);
    expect(apply(planned, { arrivalDate: "" }).tripEndDate).toBe("");
  });

  it("use the hotel as contact and follow later corrections", () => {
    const stay = { stayType: "hotel", stayName: "Hotel Sol", usStreet: "1 Main St", usCity: "Miami", usState: "FL" };
    const contact = apply(stay, { contactSource: "hotel" });
    expect(contact).toMatchObject({ usContactName: "Hotel Sol", usContactRelationship: "hotel", usContactCity: "Miami" });
    expect(apply(contact, { usCity: "Orlando" }).usContactCity).toBe("Orlando");
    expect(row(contact, "usContactName")).toBe("DO NOT KNOW");
    expect(row(contact, "usContactOrganization")).toBe("HOTEL SOL");

    const moved = apply(contact, { stayType: "host" });
    expect(moved).toMatchObject({ contactSource: "", usContactName: "", stayName: "" });
  });

  it("keep a contact the traveler wrote when the place to stay changes", () => {
    const contact = { stayType: "hotel", contactSource: "other", usContactName: "Luis Gomez", usContactRelationship: "friend" };
    expect(apply(contact, { stayType: "host" }).usContactName).toBe("Luis Gomez");
    expect(row(contact, "usContactName")).toBe("LUIS GOMEZ");
    expect(row(contact, "usContactOrganization")).toBe("DO NOT KNOW");
  });

  it("read the travel history from the two saved answers", () => {
    expect(usHistory({})).toBeNull();
    expect(usHistory({ hadUsVisa: "no" })).toBe("first");
    expect(usHistory({ hadUsVisa: "yes" })).toBeNull();
    expect(usHistory({ beenToUs: "no", hadUsVisa: "yes" })).toBe("visa-only");
    expect(usHistory({ beenToUs: "yes", hadUsVisa: "no" })).toBe("been");
  });

  it("copy only the dates CEAC asks for", () => {
    const dates = { arrivalDate: "2027-06-15", stayLengthDays: 12, tripEndDate: "2027-06-27" };
    expect(row({ ...dates, specificPlans: "no" }, "tripEndDate")).toBeUndefined();
    expect(row({ ...dates, specificPlans: "yes" }, "stayLengthDays")).toBeUndefined();
  });

  it("drop a follow-up when the question before it disappears", () => {
    const address = ds160FieldById("payerAddress")!;
    expect(isFieldVisible(address, { payer: "host_us", payerSameAddress: "no" })).toBe(true);
    expect(isFieldVisible(address, { payer: "self", payerSameAddress: "no" })).toBe(false);
  });

  it("keep what was said about a person apart from a company that pays", () => {
    const person = { payer: "host_us", payerName: "Luis", payerSurnames: "Gomez", payerSameAddress: "yes" };
    const company = apply(person, { payer: "company" });
    expect(company).toMatchObject({ payerName: "", payerSurnames: "", payerSameAddress: "no" });
    expect(row(company, "payerSameAddress")).toBeUndefined();
    expect(row(company, "payer")).toBe("OTHER COMPANY/ORGANIZATION");
    expect(apply(company, { payer: "other" }).payerSameAddress).toBe("");
    expect(apply(person, { payer: "family_co" }).payerName).toBe("Luis");
    expect(apply(person, { payerSameAddress: "no" }).payerCountry).toBe("USA");
    expect(row({ payer: "employer", payerName: "ACME" }, "payerName")).toBeUndefined();
  });

  it("use the host's two names as contact", () => {
    const stay = { stayType: "host", stayName: "Luis", staySurnames: "Gomez", usStreet: "1 Main St", usCity: "Miami", usState: "FL" };
    const contact = apply(stay, { contactSource: "host" });
    expect(row(contact, "usContactName")).toBe("LUIS");
    expect(row(contact, "usContactSurnames")).toBe("GOMEZ");
    expect(row(contact, "usContactOrganization")).toBe("DO NOT KNOW");
  });
});
