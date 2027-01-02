import { expect, test, type Page } from "@playwright/test";
import { buildCeacPages } from "@/lib/ds160/ceac-pages";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import { completeDs160Answers } from "../helpers/complete-ds160";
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
  await expect(page.getByRole("heading", { name: "Tu guía para el DS-160" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /terminas tus respuestas y pagas/ })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("link", { name: "Ir a la revisión" })).toHaveAttribute("href", "/expediente/revision");
  await assertBannedCopyAbsent(page);
  await assertNoHorizontalOverflow(page);
});

test("the guide copies one page at a time and shows the honest preparer", async ({ page, context }) => {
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
  await expect(page.getByRole("heading", { name: "Tus respuestas en inglés" })).toBeVisible();
  await expect(page.getByText("ERIKSSON")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Copiar" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ver qué es" })).toHaveAttribute("href", "/expediente/revision?viajero=titular-1");
  await page.getByRole("button", { name: "Siguiente" }).click();
  await expect(page.getByRole("link", { name: "Abrir la página oficial" })).toHaveAttribute("href", "https://ceac.state.gov/genniv/");
  await page.getByRole("button", { name: "Siguiente" }).click();
  await expect(page.getByText("Surnames")).toBeVisible();
  await page.getByRole("button", { name: "Copiar" }).click();
  await expect(page.getByRole("button", { name: "Copiado" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("ERIKSSON");

  // Whoever comes back goes on where they were.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Copia tus respuestas" })).toBeVisible();
  await page.getByRole("button", { name: "Siguiente" }).click();
  await expect(page.getByText("Did anyone assist you in filling out this application?", { exact: true })).toBeVisible();
  await expect(page.locator(".ds-value", { hasText: "YES" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ya lo firmé" })).toBeDisabled();
  await expect(page.getByText("Hay algo en tus respuestas que no cuadra.")).toBeVisible();
  await expect(page.getByText("ya no puedes pedir la devolución")).toBeVisible();
  await expect(page.getByRole("button", { name: "Descargar mis respuestas en PDF" })).toBeVisible();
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
  await page.getByRole("button", { name: "2 Abre" }).click();
  await expect(page.getByLabel("Número de tu solicitud")).toHaveValue("AA00TITULAR1");
  await expect(page.getByLabel("Pregunta que escogiste")).toHaveValue("CITY");
  await expect(page.getByLabel("Tu respuesta", { exact: true })).toHaveValue("BOGOTA");

  await page.getByRole("button", { name: /LUCIA/ }).click();
  await expect(page).toHaveURL(/viajero=minor-1/);
  await expect(page.locator('.ex-person-chip[aria-pressed="true"]')).toContainText("LUCIA");
  await page.getByRole("button", { name: "2 Abre" }).click();
  await expect(page.getByLabel("Número de tu solicitud")).toHaveValue("");
  await expect(page.getByLabel("Pregunta que escogiste")).toHaveValue("");
  await expect(page.getByLabel("Tu respuesta", { exact: true })).toHaveValue("");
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
  await expect(page.getByRole("button", { name: "Pasar a inglés" })).toHaveCount(0);
  await expect(page.locator(".ds-answer")).toHaveText("I SERVE CUSTOMERS AND HANDLE THE CASH REGISTER");
  await expect(page.getByRole("heading", { name: "Así quedó lo que escribiste" })).toBeVisible();
  await expect(page.getByText("Atiendo clientes y manejo la caja")).toBeVisible();
  await page.getByRole("button", { name: "3 Copia" }).click();
  await expect(page.getByRole("button", { name: "Copiar" })).toBeVisible();
  await assertNoHorizontalOverflow(page);
});

test("a change opens its question and comes back to the same place of the guide", async ({ page }) => {
  let answers: Record<string, unknown> = { ...completeDs160Answers(), workStatus: "retired" };
  await page.route("**/api/ds160**", (route) =>
    route.fulfill({
      json: {
        unlocked: true,
        status: "pagado",
        activeTravelerId: "titular-1",
        travelers: [],
        pages: buildCeacPages(answers as Ds160Answers),
        openRedFlags: 0,
        missingRequired: 0,
        signed: false,
        canSign: true,
        pdfGenerated: false,
        ceacMeta: null,
      },
    }),
  );
  await page.route("**/api/expediente**", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        json: {
          activeTravelerId: "titular-1",
          travelers: [{ travelerId: "titular-1", role: "titular" }],
          active: { canReadAnswers: true, answers, flags: [] },
        },
      });
      return;
    }
    answers = { ...answers, ...(route.request().postDataJSON() as { answers: Record<string, unknown> }).answers };
    await route.fulfill({ json: { missing: [], flags: [], status: "pagado" } });
  });

  await page.goto("/ds160");
  await page.getByRole("button", { name: "Ver o cambiar mis respuestas" }).click();
  await page.getByText("Información personal 1").click();
  await expect(page.getByText("12 de abril de 1990")).toBeVisible();
  await page.getByText("Dirección y teléfono").click();
  await page.getByRole("link", { name: "Cambiar: Correo electrónico" }).click();
  await expect(page).toHaveURL(/desde=guia/);
  await page.getByLabel("Correo", { exact: true }).fill("nuevo@example.com");
  await page.getByRole("button", { name: "Guardar y volver" }).click();
  await expect(page).toHaveURL(/\/ds160/);
  await expect(page.getByText("nuevo@example.com", { exact: true })).toBeInViewport();
});

test("the number of the official page is saved on the way to the next step", async ({ page }) => {
  let saved: unknown = null;
  await page.route("**/api/ds160**", async (route) => {
    if (route.request().method() === "PUT") {
      saved = route.request().postDataJSON();
      await route.fulfill({ json: { applicationIdMasked: "******1234" } });
      return;
    }
    if (route.request().method() === "POST") {
      await route.fulfill({ json: { status: "firmado" } });
      return;
    }
    await route.fulfill({
      json: {
        unlocked: true, status: "pagado", activeTravelerId: "titular-1", travelers: [], pages: buildCeacPages(completeDs160Answers()),
        openRedFlags: 0, missingRequired: 0, signed: false, canSign: true, pdfGenerated: false, ceacMeta: null,
      },
    });
  });
  await page.goto("/ds160");
  await page.getByRole("button", { name: "2 Abre" }).click();
  await page.getByLabel("Número de tu solicitud").fill("AA00ABC1234");
  await page.getByLabel("Pregunta que escogiste").fill("Nombre de tu mamá");
  await page.getByLabel("Tu respuesta", { exact: true }).fill("Rosa");
  await page.getByRole("button", { name: "Siguiente" }).click();
  await expect(page.getByRole("heading", { name: "Copia tus respuestas" })).toBeVisible();
  expect(saved).toEqual({ applicationId: "AA00ABC1234", securityQuestion: "Nombre de tu mamá", securityAnswer: "Rosa" });
  await page.getByRole("button", { name: "4 Firma" }).click();
  await page.getByRole("button", { name: "Ya lo firmé" }).click();
  await expect(page.getByText("Tu DS-160 quedó firmado.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Ya lo firmé" })).toHaveCount(0);
});

test("when the English does not arrive, the traveler can try again", async ({ page }) => {
  let tries = 0;
  await page.route("**/api/ds160**", async (route) => {
    if (route.request().method() === "POST") {
      tries += 1;
      await route.fulfill(tries === 1 ? { status: 500, json: {} } : { json: { pending: 0 } });
      return;
    }
    const field = { id: "jobDuties", ceacPageId: "present-work", ceacLabelEn: "Duties", helperEs: "", copiedHintEs: "", sourceEs: "Atiendo clientes", valueEn: tries > 1 ? "I SERVE CUSTOMERS" : "" };
    await route.fulfill({
      json: {
        unlocked: true, status: "pagado", activeTravelerId: "titular-1", travelers: [],
        pages: [{ id: "present-work", titleEn: "Present Work", titleEs: "Trabajo actual", fields: [field] }],
        openRedFlags: 0, missingRequired: 0, signed: false, canSign: true, pdfGenerated: false, ceacMeta: null,
      },
    });
  });
  await page.goto("/ds160");
  const again = page.getByRole("button", { name: "Intentar otra vez" });
  // React runs effects twice in development, so the first answer may already be the good one.
  await expect(again.or(page.getByText("I SERVE CUSTOMERS"))).toBeVisible();
  if (await again.isVisible()) await again.click();
  await expect(page.getByText("I SERVE CUSTOMERS")).toBeVisible();
  await expect(page.getByRole("button", { name: "Siguiente" })).toBeVisible();
});
