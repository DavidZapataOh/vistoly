import { expect, test, type Page } from "@playwright/test";
import { grantPermanentE2eSession } from "../helpers/e2e-session";

test.beforeEach(async ({ page }) => {
  await grantPermanentE2eSession(page);
});

const BANNED = ["1 toque", "Toca una respuesta", "Demostración", "Ejemplo ilustrativo"];

async function assertBannedCopyAbsent(page: Page) {
  const text = await page.locator("body").innerText();
  for (const phrase of BANNED) {
    expect(text).not.toContain(phrase);
  }
}

test("grupo shows private adult invites, minor consent, capacity, and option A pricing", async ({ page }) => {
  await page.route("**/api/grupo", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        members: [
          {
            travelerId: "t1",
            role: "titular",
            roleLabel: "Titular",
            isMinor: false,
            name: "Titular",
            initials: "TI",
            canReadAnswers: true,
            completionPercent: 20,
            progress: { chapters_done: 2, chapters_total: 10 },
          },
          {
            travelerId: "t2",
            role: "acompanante",
            roleLabel: "Acompañante",
            isMinor: false,
            name: "Acompañante",
            initials: "AC",
            canReadAnswers: false,
            completionPercent: 40,
            progress: { chapters_done: 4, chapters_total: 10 },
          },
        ],
        pricing: {
          people: 2,
          serviceTotalCop: 348000,
          consularFeeUsd: 370,
          firstPersonCop: 199000,
        },
        capacity: { used: 2, max: 6 },
        invites: [],
      }),
    });
  });

  await page.goto("/grupo");
  await expect(page.getByRole("heading", { name: "Las personas de tu solicitud" })).toBeVisible();
  await expect(page.getByText("2 / 6")).toBeVisible();
  await expect(page.getByRole("button", { name: /Invitar adulto con enlace privado/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Agregar menor a mi cargo/ })).toBeVisible();
  await expect(page.getByText("Solo ves el avance. Sus respuestas son privadas.")).toBeVisible();
  await expect(page.locator(".ex-price-line.total .amt")).toHaveText("COP 348.000");
  await expect(page.getByText("USD 185 × 2")).toBeVisible();
  await expect(page.getByText("1 acompañante · COP 149.000 c/u")).toBeVisible();
  await expect(page.locator(".ex-price-line").filter({ hasText: "1 acompañante" })).toContainText("COP 149.000");
  await expect(page.getByText("Radar de citas · opcional")).toBeVisible();
  await expect(page.getByRole("link", { name: "Abrir el radar del grupo" })).toHaveAttribute("href", "/radar");
  await page.getByRole("button", { name: /Agregar menor a mi cargo/ }).click();
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await assertBannedCopyAbsent(page);
});

test("invite acceptance explains adult privacy isolation", async ({ page }) => {
  await page.route("**/api/groups/invites/accept?token=demo-token", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        invitedLabel: "Hermana — Laura",
        privacyCopy: "Tus respuestas y pasaporte son privados; el titular del grupo solo ve tu porcentaje de avance",
      }),
    });
  });
  await page.route("**/api/consent", async (route) => {
    await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "Sesión requerida" }) });
  });

  await page.goto("/grupo/invitacion/demo-token");
  await expect(page.getByRole("heading", { name: "Te invitaron a un grupo familiar" })).toBeVisible();
  await expect(page.locator(".ex-session-note")).toContainText(
    "Tus respuestas y pasaporte son privados; el titular del grupo solo ve tu porcentaje de avance",
  );
  await expect(page.getByRole("link", { name: "Entrar para aceptar" })).toBeVisible();
  await assertBannedCopyAbsent(page);
});

test("agency portal shows onboarding or the zero-PII dashboard", async ({ page }) => {
  await page.route("**/api/agency", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        needsOnboarding: false,
        agency: { name: "Viajes Andes", rntNumber: "123456", referralCode: "ANDES01", commissionRateBps: 2000, brandAccentHex: null, status: "active" },
        referralUrl: "https://vistoly.com/a/ANDES01",
        qrSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>',
        kpis: { attributedClients: 1, inProgress: 1, paid: 0, commissionTotalCop: 0 },
        clients: [
          {
            clientCode: "VIS-ABC123",
            peopleCount: 3,
            stage: "expediente",
            completionPercent: 40,
            ds160Paid: false,
            radarStatus: "none",
            attributedAt: "2026-12-01T00:00:00.000Z",
            lastActivityAt: "2026-12-20T00:00:00.000Z",
          },
        ],
        commissions: [],
      }),
    });
  });

  await page.goto("/agencia");
  await expect(page.getByRole("heading", { name: "Viajes Andes" })).toBeVisible();
  await expect(page.getByText("https://vistoly.com/a/ANDES01")).toBeVisible();
  await expect(page.getByRole("button", { name: "Copiar enlace" })).toBeVisible();
  await expect(page.getByText("VIS-ABC123")).toBeVisible();
  await expect(page.getByText("Clientes atribuidos")).toBeVisible();
  await expect(page.getByText("Comisiones acumuladas")).toBeVisible();
  await expect(page.getByText(/Comisión de 20 %: COP 39\.800 sobre el trámite de COP 199\.000/)).toBeVisible();
  await assertBannedCopyAbsent(page);
  await expect(page.getByRole("cell", { name: "Sin radar" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Expediente" })).toBeVisible();
  await expect(page.getByText("Aún no hay comisiones.")).toBeVisible();
  // The layout viewport grows with overflowing content on phones, so compare with the device width.
  const deviceWidth = page.viewportSize()!.width;
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(deviceWidth);
});
