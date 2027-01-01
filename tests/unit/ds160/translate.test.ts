import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCeacPages } from "@/lib/ds160/ceac-pages";
import { pendingTexts, TRANSLATIONS_KEY, translateTexts, withTranslations } from "@/lib/ds160/translate";
import { minimizeDs160ForAi } from "@/lib/visa-engine/ai-review/review";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";

const ANSWERS = { workStatus: "employed", employerName: "Éxito", jobDuties: "Atiendo clientes desde 2018", surnames: "RUIZ" };
const row = (answers: Ds160Answers, id: string) =>
  buildCeacPages(answers)
    .flatMap((page) => page.fields)
    .find((field) => field.id === id);
const reply = (content: string) =>
  vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ choices: [{ message: { content } }] })));

describe("free texts in English", () => {
  afterEach(() => {
    delete process.env.AI_GATEWAY_API_KEY;
  });

  it("never give the Spanish text as a value to copy", () => {
    expect(row(ANSWERS, "jobDuties")).toMatchObject({ valueEn: "", sourceEs: "Atiendo clientes desde 2018" });
    expect(row(ANSWERS, "employerName")).toMatchObject({ valueEn: "EXITO" });
    expect(row({ ...ANSWERS, otherPreviousJobs: "" }, "otherPreviousJobs")).toBeUndefined();
  });

  it("use the saved English until the Spanish changes", () => {
    const source = pendingTexts(US_B1B2_DS160_SCHEMA, ANSWERS);
    expect(source).toEqual({ jobDuties: "Atiendo clientes desde 2018" });
    const saved = { ...ANSWERS, [TRANSLATIONS_KEY]: withTranslations(ANSWERS, source, { jobDuties: "I serve customers since 2018" }) };
    expect(row(saved, "jobDuties")?.valueEn).toBe("I SERVE CUSTOMERS SINCE 2018");
    expect(pendingTexts(US_B1B2_DS160_SCHEMA, saved)).toEqual({});
    expect(row({ ...saved, jobDuties: "Manejo la caja" }, "jobDuties")?.valueEn).toBe("");
    expect(minimizeDs160ForAi(saved)[TRANSLATIONS_KEY]).toBe("[redacted]");
    expect(row({ ...ANSWERS, [TRANSLATIONS_KEY]: "{broken" }, "jobDuties")?.valueEn).toBe("");
  });

  it("send only the texts and drop an answer that loses a year", async () => {
    process.env.AI_GATEWAY_API_KEY = "test-key";
    const texts = { jobDuties: "Atiendo clientes desde 2018", visaRefusedExplain: "Me la negaron en 2019", unemployedReason: "Cuido a mi mamá" };
    const fetchImpl = reply('```json\n{"jobDuties":"I have served customers since 2018","visaRefusedExplain":"It was refused in 2020"}\n```');
    expect(await translateTexts(texts, fetchImpl)).toEqual({ jobDuties: "I have served customers since 2018" });
    const body = JSON.parse(String(fetchImpl.mock.calls[0]![1]!.body)) as { messages: Array<{ content: string }> };
    expect(JSON.parse(body.messages[1]!.content)).toEqual(texts);
  });

  it("return nothing when the service is off or fails", async () => {
    const fetchImpl = reply("nope");
    expect(await translateTexts({ jobDuties: "Vendo" }, fetchImpl)).toEqual({});
    expect(fetchImpl).not.toHaveBeenCalled();
    process.env.AI_GATEWAY_API_KEY = "test-key";
    expect(await translateTexts({ jobDuties: "Vendo" }, fetchImpl)).toEqual({});
  });

  it("write well-known places in English", () => {
    const places = { specificPlans: "yes", visitPlaces: "Nueva York, Filadelfia" };
    expect([row(places, "visitPlaces")?.valueEn, row(places, "visitPlaces~2")?.valueEn]).toEqual(["NEW YORK", "PHILADELPHIA"]);
    expect(row({ homeCountry: "COL", homeCity: "Filadelfia" }, "homeCity")?.valueEn).toBe("FILADELFIA");
    expect(row({ homeCountry: "USA", homeCity: "Filadelfia" }, "homeCity")?.valueEn).toBe("PHILADELPHIA");
  });
});
