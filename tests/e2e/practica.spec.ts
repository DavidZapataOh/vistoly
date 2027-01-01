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

async function assertD1Tokens(page: Page) {
  const tokens = await page.evaluate(() => {
    const shell = document.querySelector(".ex-shell");
    if (!shell) return null;
    const styles = getComputedStyle(shell);
    return {
      paper: styles.getPropertyValue("--ex-papel").trim(),
      petrol: styles.getPropertyValue("--ex-petroleo").trim(),
      mango: styles.getPropertyValue("--ex-mango").trim(),
      ink: styles.getPropertyValue("--ex-tinta").trim(),
    };
  });
  expect(tokens).toEqual({
    paper: "#f6f8f7",
    petrol: "#0b5351",
    mango: "#ffb23f",
    ink: "#0f1c1d",
  });
}

const CARDS = [
  {
    id: "purpose",
    promptEs: "¿Cuál es el motivo principal de tu viaje a Estados Unidos?",
    whyEs: "El cónsul compara esta respuesta con el motivo que quedó en tu DS-160.",
    cueEs: "En tu DS-160 el motivo es turismo o vacaciones.",
  },
  {
    id: "stay",
    promptEs: "¿Cuántos días planeas quedarte y cuándo regresas a Colombia?",
    whyEs: "La duración del viaje tiene que coincidir con las fechas del formulario.",
    cueEs: "Declaraste 14 días.",
  },
];

test("practica renders D1 tokens and empty state without banned copy", async ({ page }) => {
  await page.goto("/practica");
  await expect(page.getByRole("heading", { name: "Practica con tus propias respuestas" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Responder por escrito" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Practicar en silencio" })).toBeVisible();
  await assertD1Tokens(page);
  await assertBannedCopyAbsent(page);
  await assertNoHorizontalOverflow(page);
});

test("typed and silent practice modes work with mocked cards", async ({ page }) => {
  await page.route("**/api/practica**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/practica") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ready: true,
          travelerId: "titular-1",
          cards: CARDS,
          sessionCount: 0,
        }),
      });
      return;
    }
    await route.fallback();
  });
  await page.route("**/api/practica/evaluate", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        verdict: "Clara",
        reasonEs: "La respuesta es directa y coincide con lo que ya declaraste en tu DS-160.",
        tipEs: "Mantén el mismo dato, sin agregar planes que no estén en el formulario.",
      }),
    });
  });
  await page.route("**/api/practica/complete", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ recorded: true, sessionCount: 1 }),
    });
  });

  await page.goto("/practica");
  await expect(page.getByRole("heading", { name: CARDS[0].promptEs })).toBeVisible();
  await page.getByLabel("Escribe tu respuesta").fill("Voy de turismo.");
  await page.getByRole("button", { name: "Revisar respuesta" }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("Clara");

  await page.getByRole("button", { name: "Practicar en silencio" }).click();
  await page.getByRole("button", { name: "Ver el dato de tu DS-160" }).click();
  await expect(page.getByText("turismo o vacaciones")).toBeVisible();

  await page.getByRole("button", { name: "Siguiente" }).click();
  await expect(page.getByRole("heading", { name: CARDS[1].promptEs })).toBeVisible();
  await page.getByRole("button", { name: "Anterior" }).click();
  await expect(page.getByRole("heading", { name: CARDS[0].promptEs })).toBeVisible();
  await page.getByRole("button", { name: "Siguiente" }).click();
  await page.getByRole("button", { name: "Terminar práctica" }).click();
  await expect(page.getByRole("heading", { name: "Sesión terminada" })).toBeVisible();
  await assertBannedCopyAbsent(page);
  await assertNoHorizontalOverflow(page);
});
