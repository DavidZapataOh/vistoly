import { expect, test, type Page } from "@playwright/test";
import { grantPermanentE2eSession } from "../helpers/e2e-session";

test.beforeEach(async ({ page }) => {
  await grantPermanentE2eSession(page);
});

const BANNED = ["1 toque", "Toca una respuesta", "Demostración", "Ejemplo ilustrativo"];

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
}

async function assertBannedCopyAbsent(page: Page) {
  const text = await page.locator("body").innerText();
  for (const phrase of BANNED) {
    expect(text).not.toContain(phrase);
  }
  expect(text).not.toMatch(/\d+\s*%\s*(de\s+)?aprobaci[oó]n/i);
}

test("ds160 locked state explains the payment gate", async ({ page }) => {
  await page.goto("/ds160");
  await expect(page.getByRole("heading", { name: "Copia tu DS-160 campo por campo" })).toBeVisible();
  await expect(page.getByText("Abre CEAC en tu computador")).toBeVisible();
  await expect(page.getByRole("heading", { name: /expediente está listo y pagado/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Ir a la revisión" })).toHaveAttribute("href", "/expediente/revision");
  await assertBannedCopyAbsent(page);
  await assertNoHorizontalOverflow(page);
});

test("ds160 unlocked copilot copies CEAC values and shows the honest preparer", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.route("**/api/ds160**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== "/api/ds160") {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        unlocked: true,
        status: "pagado",
        activeTravelerId: "titular-1",
        travelers: [
          {
            travelerId: "titular-1",
            role: "titular",
            roleLabel: "Titular",
            isMinor: false,
            canReadAnswers: true,
            status: "pagado",
            name: "ANNA MARIA ERIKSSON",
            short: "ANNA",
            initials: "AE",
          },
        ],
        pages: [
          {
            id: "personal-1",
            titleEn: "Personal Information 1",
            titleEs: "Información personal 1",
            fields: [
              {
                id: "surnames",
                ceacPageId: "personal-1",
                ceacLabelEn: "Surnames",
                helperEs: "Cópialos exactamente como aparecen en el pasaporte.",
                valueEn: "ERIKSSON",
                copiedHintEs: "Copia este valor exactamente en CEAC.",
              },
            ],
          },
          {
            id: "sign-submit",
            titleEn: "Sign and Submit / Preparer of Application",
            titleEs: "Firma y envío / Preparador",
            fields: [
              {
                id: "preparerAssisted",
                ceacPageId: "sign-submit",
                ceacLabelEn: "Did anyone assist you in filling out this application?",
                helperEs: "La respuesta honesta es SÍ: Vistoly preparó los valores.",
                valueEn: "YES",
                copiedHintEs: "Copia este valor exactamente en CEAC.",
              },
            ],
          },
        ],
        openRedFlags: 1,
        missingRequired: 0,
        signed: false,
        canSign: false,
        pdfGenerated: false,
        ceacMeta: null,
      }),
    });
  });

  await page.goto("/ds160?viajero=titular-1");
  await expect(page.getByText("Guarda en CEAC cada 15 min.")).toBeVisible();
  await expect(page.getByText("Surnames")).toBeVisible();
  await expect(page.locator(".ds-value", { hasText: "ERIKSSON" })).toBeVisible();
  await page.getByRole("button", { name: "Copiar" }).click();
  await expect(page.getByRole("button", { name: "Copiado" })).toBeVisible();
  await page.getByRole("button", { name: "Firma y envío / Preparador" }).click();
  await expect(page.getByText("Did anyone assist you in filling out this application?", { exact: true })).toBeVisible();
  await expect(page.locator(".ds-value", { hasText: "YES" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Marcar como firmado" })).toBeDisabled();
  await expect(page.getByText(/bandera roja abierta/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Descargar PDF de verificación" })).toBeVisible();
  await assertBannedCopyAbsent(page);
  await assertNoHorizontalOverflow(page);
});

test("switching traveler clears CEAC credentials from the previous person", async ({ page }) => {
  await page.route("**/api/ds160**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== "/api/ds160") {
      await route.fallback();
      return;
    }
    const travelerId = url.searchParams.get("travelerId") ?? "titular-1";
    const isMinor = travelerId === "minor-1";
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        unlocked: true,
        status: "pagado",
        activeTravelerId: travelerId,
        travelers: [
          {
            travelerId: "titular-1",
            role: "titular",
            roleLabel: "Titular",
            isMinor: false,
            canReadAnswers: true,
            status: "pagado",
            name: "ANNA MARIA ERIKSSON",
            short: "ANNA",
            initials: "AE",
          },
          {
            travelerId: "minor-1",
            role: "acompanante",
            roleLabel: "Hijo menor",
            isMinor: true,
            canReadAnswers: true,
            status: "pagado",
            name: "LUCIA ERIKSSON",
            short: "LUCIA",
            initials: "LE",
          },
        ],
        pages: [
          {
            id: "personal-1",
            titleEn: "Personal Information 1",
            titleEs: "Información personal 1",
            fields: [
              {
                id: "surnames",
                ceacPageId: "personal-1",
                ceacLabelEn: "Surnames",
                helperEs: "Cópialos exactamente como aparecen en el pasaporte.",
                valueEn: isMinor ? "LUCIA" : "ERIKSSON",
                copiedHintEs: "Copia este valor exactamente en CEAC.",
              },
            ],
          },
        ],
        openRedFlags: 0,
        missingRequired: 0,
        signed: false,
        canSign: true,
        pdfGenerated: false,
        ceacMeta: isMinor
          ? null
          : {
              applicationId: "AA00TITULAR1",
              securityQuestion: "CITY",
              securityAnswer: "BOGOTA",
            },
      }),
    });
  });

  await page.goto("/ds160?viajero=titular-1");
  await expect(page.getByLabel("Application ID")).toHaveValue("AA00TITULAR1");
  await expect(page.getByLabel("Pregunta de seguridad")).toHaveValue("CITY");
  await expect(page.getByLabel("Respuesta de seguridad")).toHaveValue("BOGOTA");

  await page.getByRole("button", { name: /LUCIA/ }).click();
  await expect(page).toHaveURL(/viajero=minor-1/);
  await expect(page.getByLabel("Application ID")).toHaveValue("");
  await expect(page.getByLabel("Pregunta de seguridad")).toHaveValue("");
  await expect(page.getByLabel("Respuesta de seguridad")).toHaveValue("");
  await assertBannedCopyAbsent(page);
  await assertNoHorizontalOverflow(page);
});

test("checkout shows the withdrawal notice and the dossier gate", async ({ page }) => {
  await page.route("**/api/checkout", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ready: false, pendingTravelers: [{ travelerId: "t1", status: "expediente" }] }),
      });
      return;
    }
    await route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({ error: "dossier_not_ready", pendingTravelers: [] }),
    });
  });

  await page.goto("/checkout");
  await expect(page.getByText(/Después del pago, tienes 5 días hábiles para retractarte/)).toBeVisible();
  await expect(page.getByText("El expediente todavía no está listo para pagar")).toBeVisible();
  await expect(page.getByRole("link", { name: "Terminar la revisión" })).toHaveAttribute(
    "href",
    "/expediente/revision",
  );
  await expect(page.getByRole("button", { name: /Pagar \$/ })).toHaveCount(0);
  await assertBannedCopyAbsent(page);
  await assertNoHorizontalOverflow(page);
});

test("texts in Spanish are turned into English before they can be copied", async ({ page }) => {
  let translated = false;
  const field = (id: string, label: string, valueEn: string, sourceEs: string) => ({
    id, ceacPageId: "present-work", ceacLabelEn: label, helperEs: "", valueEn, copiedHintEs: "", sourceEs,
  });
  await page.route("**/api/ds160**", async (route) => {
    if (new URL(route.request().url()).pathname.endsWith("/translate")) {
      translated = true;
      await route.fulfill({ json: { pending: 0 } });
      return;
    }
    await route.fulfill({
      json: {
        unlocked: true,
        status: "pagado",
        activeTravelerId: "titular-1",
        travelers: [],
        pages: [
          {
            id: "present-work",
            titleEn: "Present Work/Education/Training Information",
            titleEs: "Trabajo, estudio o formación actual",
            fields: [
              field("jobDuties", "Briefly Describe Your Duties", translated ? "I SERVE CUSTOMERS AND HANDLE THE CASH REGISTER" : "", "Atiendo clientes y manejo la caja"),
            ],
          },
        ],
        openRedFlags: 0,
        missingRequired: 0,
        signed: false,
        canSign: true,
        pdfGenerated: false,
        ceacMeta: null,
      },
    });
  });
  await page.goto("/ds160");
  await expect(page.getByText("Escribiste: «Atiendo clientes y manejo la caja»")).toBeVisible();
  await expect(page.getByText("Falta pasarlo a inglés")).toBeVisible();
  await expect(page.getByRole("button", { name: "Copiar" })).toHaveCount(0);
  await page.getByRole("button", { name: "Pasar a inglés" }).click();
  await expect(page.locator(".ds-value")).toHaveText("I SERVE CUSTOMERS AND HANDLE THE CASH REGISTER");
  await expect(page.getByRole("button", { name: "Copiar" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pasa tus textos a inglés" })).toHaveCount(0);
  await assertNoHorizontalOverflow(page);
});
