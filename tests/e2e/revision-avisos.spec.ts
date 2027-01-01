import { expect, test } from "@playwright/test";
import { copyForRule } from "../../lib/expediente/flag-copy";
import { completeDs160Answers } from "../helpers/complete-ds160";
import { openDossier } from "../helpers/open-dossier";

test("a warning says which answer is wrong and opens it", async ({ page }) => {
  const answers = completeDs160Answers({ birthDate: "1990-04-12", workStatus: "employed", jobStartDate: "1980-01-01" }) as Record<string, string>;
  const flag = { id: "1", severity: "roja", citation: null, ...copyForRule("date_against_birth:jobStartDate") };
  await openDossier(page, "", answers);
  await page.route("**/api/expediente", async (route) => {
    await route.fulfill({
      json: {
        activeTravelerId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        readyForCheckout: false,
        active: { canReadAnswers: true, status: "expediente", answers, flags: [flag], progress: { chapters_done: 9, chapters_total: 10, chapters: {} } },
      },
    });
  });
  await page.goto("/expediente/revision");
  await expect(page.getByText("Hay una fecha que no cuadra con tu nacimiento")).toBeVisible();
  await expect(page.getByText('Revisa "Fecha de inicio en el cargo" y tu fecha de nacimiento.')).toBeVisible();
  if (process.env.SHOT) await page.locator(".ex-flags").screenshot({ path: process.env.SHOT });
  await page.getByRole("link", { name: "Corregir" }).click();
  await expect(page).toHaveURL(/trabajo-estudios\?pregunta=jobStartDate/);
  await expect(page.locator("[id='jobStartDate'], [name='jobStartDate']").first()).toBeVisible();
});
