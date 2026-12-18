import { expect, test, type Page } from "@playwright/test";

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

test("expediente hub renders D1 tokens and chapter rows", async ({ page }) => {
  await page.goto("/expediente");
  await expect(page.getByRole("heading", { name: "Tu expediente, por secciones" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Continuar con/ })).toBeVisible();
  await expect(page.locator(".ex-chapter-title", { hasText: "Pasaporte y datos personales" })).toBeVisible();
  await expect(page.locator(".ex-chapter-title", { hasText: "Foto" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Administrar grupo" })).toBeVisible();
  await assertD1Tokens(page);
  await assertBannedCopyAbsent(page);
  await assertNoHorizontalOverflow(page);
});

test("wizard navigation moves between focused questions", async ({ page }) => {
  await page.goto("/expediente/pasaporte-personal");
  await expect(page.getByRole("heading", { name: "Apellidos" })).toBeVisible();
  await expect(page.getByText("¿Por qué pregunta esto un cónsul?")).toBeVisible();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Nombres" })).toBeVisible();
  await page.getByRole("button", { name: "Anterior" }).click();
  await expect(page.getByRole("heading", { name: "Apellidos" })).toBeVisible();
  await assertBannedCopyAbsent(page);
  await assertNoHorizontalOverflow(page);
});

test("grupo shows the three-person AE1 price with the consular fee apart", async ({ page }) => {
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
            progress: { chapters_done: 2, chapters_total: 10 },
          },
          {
            travelerId: "t2",
            role: "acompanante",
            roleLabel: "Acompañante",
            isMinor: false,
            name: "Acompañante",
            initials: "AC",
            progress: { chapters_done: 0, chapters_total: 10 },
          },
          {
            travelerId: "t3",
            role: "acompanante",
            roleLabel: "Hijo menor",
            isMinor: true,
            name: "Menor",
            initials: "ME",
            progress: { chapters_done: 0, chapters_total: 10 },
          },
        ],
        pricing: {
          people: 3,
          serviceTotalCop: 497000,
          consularFeeUsd: 555,
          firstPersonCop: 199000,
        },
      }),
    });
  });

  await page.goto("/grupo");
  await expect(page.getByRole("heading", { name: "Las personas de tu solicitud" })).toBeVisible();
  await expect(page.locator(".ex-price-line.total .amt")).toHaveText("COP 497.000");
  await expect(page.getByText("USD 185 × 3")).toBeVisible();
  await expect(page.locator(".ex-price-line").filter({ hasText: "Titular" })).toContainText("COP 199.000");
  await expect(page.getByText("2 acompañantes · COP 149.000")).toBeVisible();
  await page.getByRole("button", { name: "Agregar persona" }).click();
  await page.getByRole("button", { name: "Hijo menor" }).click();
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await assertBannedCopyAbsent(page);
  await assertNoHorizontalOverflow(page);
});

test("revision blocks ds160_listo when required fields are missing", async ({ page }) => {
  await page.goto("/expediente/revision");
  await expect(page.getByRole("heading", { name: "Revisa tu expediente antes de seguir" })).toBeVisible();
  await page.getByRole("button", { name: "Validar expediente" }).click();
  await expect(page.locator(".ex-pay-block")).toContainText(/Faltan \d+ campos obligatorios/);
  await expect(page.getByText("ds160_listo desbloqueado")).toHaveCount(0);
  await assertBannedCopyAbsent(page);
  await assertNoHorizontalOverflow(page);
});
