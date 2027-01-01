import type { Page } from "@playwright/test";
import { grantPermanentE2eSession } from "./e2e-session";

const TRAVELER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

/** Opens a dossier with these saved answers and returns everything the page saves afterwards. */
export async function openDossier(page: Page, path: string, answers: Record<string, string | number>) {
  const saved: Record<string, unknown> = {};
  await grantPermanentE2eSession(page);
  await page.route("**/api/expediente**", async (route) => {
    if (route.request().method() === "PUT") {
      Object.assign(saved, (route.request().postDataJSON() as { answers: Record<string, unknown> }).answers);
      await route.fulfill({ json: { missing: [], status: "expediente" } });
      return;
    }
    await route.fulfill({
      json: {
        activeTravelerId: TRAVELER,
        accountEmail: "ana@correo.co",
        active: { canReadAnswers: true, answers: { ...answers, ...saved }, prefills: { mrz: {}, scanner: {} } },
      },
    });
  });
  await page.goto(`/expediente/${path}`);
  return saved;
}
