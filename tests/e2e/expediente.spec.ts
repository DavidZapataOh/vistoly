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
  await expect(page.getByText("Acompañante adicional")).toBeVisible();
  await expect(page.locator(".ex-price-line").filter({ hasText: "Acompañante adicional" })).toContainText("COP 149.000");
  await expect(page.getByText("2 acompañantes")).toBeVisible();
  await page.getByRole("button", { name: /Agregar menor a mi cargo/ }).click();
  await expect(page.getByRole("checkbox")).not.toBeChecked();
  await expect(page.locator(".ex-member").filter({ hasText: "Hijo menor" }).getByRole("link", { name: "Continuar" })).toHaveAttribute(
    "href",
    "/expediente?viajero=t3",
  );
  await assertBannedCopyAbsent(page);
  await assertNoHorizontalOverflow(page);
});

test("minor dossier links keep the selected traveler in the URL", async ({ page }) => {
  await page.route("**/api/expediente**", async (route) => {
    const url = new URL(route.request().url());
    const travelerId = url.searchParams.get("travelerId") ?? "titular-1";
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        travelers: [
          {
            travelerId: "titular-1",
            role: "titular",
            roleLabel: "Titular",
            isMinor: false,
            canReadAnswers: true,
            status: "expediente",
            progress: { chapters_done: 0, chapters_total: 10 },
            name: "Titular",
            short: "Titular",
            initials: "TI",
          },
          {
            travelerId: "minor-1",
            role: "acompanante",
            roleLabel: "Hijo menor",
            isMinor: true,
            canReadAnswers: true,
            status: "expediente",
            progress: { chapters_done: 0, chapters_total: 10 },
            name: "LUCIA",
            short: "LUCIA",
            initials: "LU",
          },
        ],
        activeTravelerId: travelerId,
        active: {
          travelerId,
          status: "expediente",
          canReadAnswers: true,
          answers: travelerId === "minor-1" ? { givenNames: "LUCIA" } : { surnames: "TITULAR" },
          prefills: { mrz: {}, scanner: {} },
          progress: { chapters_done: 0, chapters_total: 10, chapters: {} },
          flags: [],
          readyForCheckout: false,
        },
        readyForCheckout: false,
      }),
    });
  });

  await page.goto("/expediente?viajero=minor-1");
  await expect(page.getByRole("button", { name: /LUCIA/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("link", { name: /Continuar con/ })).toHaveAttribute(
    "href",
    "/expediente/pasaporte-personal?viajero=minor-1",
  );
  await page.goto("/expediente/pasaporte-personal?viajero=minor-1");
  await expect(page.getByRole("heading", { name: "Apellidos" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Guardar y salir" })).toHaveAttribute(
    "href",
    "/expediente?viajero=minor-1",
  );
});

test("adult companion dossier stays read-only", async ({ page }) => {
  await page.route("**/api/expediente**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        travelers: [
          {
            travelerId: "titular-1",
            role: "titular",
            roleLabel: "Titular",
            isMinor: false,
            canReadAnswers: true,
            status: "expediente",
            progress: { chapters_done: 1, chapters_total: 10 },
            name: "Titular",
            short: "Titular",
            initials: "TI",
          },
          {
            travelerId: "adult-2",
            role: "acompanante",
            roleLabel: "Acompañante",
            isMinor: false,
            canReadAnswers: false,
            status: "expediente",
            progress: { chapters_done: 2, chapters_total: 10 },
            name: "Acompañante",
            short: "Acompañante",
            initials: "AC",
          },
        ],
        activeTravelerId: "adult-2",
        active: {
          travelerId: "adult-2",
          status: "expediente",
          canReadAnswers: false,
          answers: null,
          prefills: { mrz: {}, scanner: {} },
          progress: { chapters_done: 2, chapters_total: 10, chapters: {} },
          flags: [],
          readyForCheckout: false,
        },
        readyForCheckout: false,
      }),
    });
  });

  await page.goto("/expediente?viajero=adult-2");
  await expect(page.getByText("De esta persona solo ves el avance. Sus respuestas permanecen privadas.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Continuar con/ })).toHaveCount(0);
  await page.goto("/expediente/pasaporte-personal?viajero=adult-2");
  await expect(page.getByRole("heading", { name: "Este expediente es privado" })).toBeVisible();
  await expect(page.getByLabel("Apellidos")).toHaveCount(0);
});

test("wizard saves only the field that changed", async ({ page }) => {
  const travelerId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const puts: Array<Record<string, unknown>> = [];
  await page.route("**/api/expediente?*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        activeTravelerId: travelerId,
        active: {
          canReadAnswers: true,
          answers: { surnames: "ERIKSSON", givenNames: "ANNA MARIA" },
          prefills: { mrz: {}, scanner: {} },
        },
      }),
    });
  });
  await page.route("**/api/expediente", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        activeTravelerId: travelerId,
        active: {
          canReadAnswers: true,
          answers: { surnames: "ERIKSSON", givenNames: "ANNA MARIA" },
          prefills: { mrz: {}, scanner: {} },
        },
      }),
    });
  });
  await page.route(`**/api/expediente/${travelerId}/answers`, async (route) => {
    puts.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ progress: { chapters_done: 0, chapters_total: 10 }, flags: [], missing: [], status: "expediente" }),
    });
  });

  await page.goto("/expediente/pasaporte-personal");
  await expect(page.getByLabel("Apellidos")).toHaveValue("ERIKSSON");
  await page.getByLabel("Apellidos").fill("ZAPATA");
  await expect.poll(() => puts.length).toBeGreaterThan(0);
  expect(puts.at(-1)).toEqual({ answers: { surnames: "ZAPATA" } });
});

test("revision hides payment when the server says the dossier is not ready", async ({ page }) => {
  await page.route("**/api/expediente", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        activeTravelerId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        readyForCheckout: false,
        active: {
          travelerId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
          status: "ds160_listo",
          canReadAnswers: true,
          answers: {},
          prefills: { mrz: {}, scanner: {} },
          progress: { chapters_done: 0, chapters_total: 10, chapters: {} },
          flags: [],
          readyForCheckout: false,
        },
        pricing: { serviceTotalCop: 199000 },
      }),
    });
  });
  await page.goto("/expediente/revision");
  await expect(page.getByRole("heading", { name: "Revisa tu expediente antes de seguir" })).toBeVisible();
  await expect(page.getByText("Expediente listo. Ya puedes pasar al pago.")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Ir a pagar/ })).toHaveCount(0);
});

test("revision blocks ds160_listo when required fields are missing", async ({ page }) => {
  await page.goto("/expediente/revision");
  await expect(page.getByRole("heading", { name: "Revisa tu expediente antes de seguir" })).toBeVisible();
  await page.getByRole("button", { name: "Validar expediente" }).click();
  await expect(page.locator(".ex-pay-block")).toContainText(/Faltan \d+ campos obligatorios/);
  await expect(page.getByText("ds160_listo")).toHaveCount(0);
  await expect(page.getByText("Expediente listo. Ya puedes pasar al pago.")).toHaveCount(0);
  await assertBannedCopyAbsent(page);
  await assertNoHorizontalOverflow(page);
});
