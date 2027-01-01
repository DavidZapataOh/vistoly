import { expect, test } from "@playwright/test";
import { openDossier } from "../helpers/open-dossier";

test("a payer in the United States gives the address box by box", async ({ page }) => {
  const saved = await openDossier(page, "plan-viaje?pregunta=payerName", { tripPurpose: "family", payer: "host_us" });
  await page.getByLabel("Nombres").fill("Luis");
  await page.getByLabel("Apellidos").fill("Gomez");
  await page.getByLabel("¿Qué es tuyo?").selectOption("relative");
  await page.getByLabel("Teléfono").fill("+1 305 555 0100");
  await page.getByRole("button", { name: "No tengo su correo" }).click();
  await page.getByRole("group", { name: "¿Vive en tu misma dirección?" }).getByRole("button", { name: "No" }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "¿Dónde vive quien paga?" })).toBeVisible();
  await page.getByLabel("Dirección", { exact: true }).fill("100 Ocean Dr");
  await page.getByLabel("Ciudad").fill("Miami");
  await page.getByLabel("Estado o provincia").fill("Florida");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "¿Cuándo quieres viajar?" })).toBeVisible();
  expect(saved).toMatchObject({ payerSurnames: "Gomez", payerCountry: "USA", payerAddress: "100 Ocean Dr", payerState: "Florida" });
});

test("a company that pays is not asked as a person", async ({ page }) => {
  await openDossier(page, "plan-viaje?pregunta=payerName", { tripPurpose: "business", payer: "company", payerSameAddress: "no" });
  await expect(page.getByLabel("Nombre de la empresa")).toBeVisible();
  await expect(page.getByLabel("Apellidos")).toHaveCount(0);
  await expect(page.getByText("¿Vive en tu misma dirección?")).toHaveCount(0);
  await expect(page.getByLabel("¿Qué relación tienes con esa empresa?")).toBeVisible();
});

test("the address of a partner who lives apart can be unknown", async ({ page }) => {
  const saved = await openDossier(page, "familia?pregunta=spouseSurnames", {
    maritalStatus: "married",
    spouseGivenNames: "Luis",
    spouseSurnames: "Gomez",
    spouseBirthDate: "1988-02-01",
    spouseBirthCountry: "COL",
    spouseBirthCity: "Cali",
  });
  await page.getByRole("checkbox", { name: "No vivimos juntos" }).check();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "¿Dónde vive tu pareja?" })).toBeVisible();
  await expect(page.getByLabel("Dirección")).toBeVisible();
  await page.getByRole("checkbox", { name: "No sé dónde vive" }).check();
  await expect(page.getByLabel("Dirección")).toHaveCount(0);
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: /familia en Estados Unidos/ })).toBeVisible();
  expect(saved).toMatchObject({ spouseSameAddress: "no", spouseAddressUnknown: "yes" });
});

test("a boss the traveler does not remember is one checkbox", async ({ page }) => {
  const saved = await openDossier(page, "trabajo-estudios?pregunta=previousEmployerStreet", { workStatus: "retired", previousJobKind: "employed", previouslyEmployed: "yes" });
  await page.getByRole("checkbox", { name: "No recuerdo a mi jefe" }).check();
  await expect(page.getByLabel("Nombres de tu jefe")).toHaveCount(0);
  await expect.poll(() => saved.previousSupervisorSurnames).toBe("DO_NOT_KNOW");
});
