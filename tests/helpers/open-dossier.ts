import type { Page } from "@playwright/test";
import { grantPermanentE2eSession } from "./e2e-session";

export const TRAVELER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

/** Opens a dossier with these saved answers, after this diagnosis, and returns everything the page saves afterwards. */
export async function openDossier(page: Page, path: string, answers: Record<string, string | number>, role = "titular", diagnosis: Record<string, string | number> = {}) {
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
        travelers: [
          { travelerId: TRAVELER, role, roleLabel: "Titular", isMinor: false, canReadAnswers: true, status: "expediente", progress: { chapters_done: 0, chapters_total: 10 }, name: "Ana", short: "Ana", initials: "A" },
        ],
        active: { canReadAnswers: true, answers: { ...diagnosis, ...answers, ...saved }, prefills: { mrz: {}, scanner: diagnosis }, flags: [], progress: { chapters_done: 0, chapters_total: 10, chapters: {} } },
      },
    });
  });
  await page.goto(path ? `/expediente/${path}` : "/expediente");
  return saved;
}
