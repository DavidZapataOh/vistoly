import { expect, test, type Page } from "@playwright/test";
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
  const groupCard = page.locator(".ex-side-card").filter({ hasText: "Tu grupo" });
  await expect(groupCard.locator(".ex-mini-name")).toHaveText("Tú");
  await expect(groupCard.locator(".ex-mini-role")).toHaveText("Titular");
  await expect(groupCard.getByText("Titular", { exact: true })).toHaveCount(1);
  await assertD1Tokens(page);
  await assertBannedCopyAbsent(page);
  await assertNoHorizontalOverflow(page);
});

test("wizard navigation moves between focused questions", async ({ page }) => {
  await page.goto("/expediente/pasaporte-personal");
  await expect(page.getByRole("heading", { name: "Apellidos" })).toBeVisible();
  await expect(page.getByText("¿Por qué pregunta esto un cónsul?")).toBeVisible();
  await page.getByLabel("Apellidos").fill("Lopez");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Nombres" })).toBeVisible();
  await page.getByRole("button", { name: "Anterior" }).click();
  await expect(page.getByRole("heading", { name: "Apellidos" })).toBeVisible();
  await assertBannedCopyAbsent(page);
  await assertNoHorizontalOverflow(page);
});

test("consul helper is a disclosure with a large tap target", async ({ page }) => {
  await page.goto("/expediente/pasaporte-personal");
  const summary = page.locator("details.vk-disclosure summary", { hasText: "cónsul" });
  await expect(summary).toHaveAttribute("aria-expanded", "false");
  const box = await summary.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
  await summary.click();
  await expect(summary).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("details.vk-disclosure[open] .vk-disclosure-panel")).toBeVisible();
});

test("continuar rejects a future birth date, a bad passport, and a bad email", async ({ page }) => {
  await page.goto("/expediente/pasaporte-personal?pregunta=birthDate");
  await expect(page.getByRole("heading", { name: "Fecha de nacimiento" })).toBeVisible();
  await expect(page.locator("#birthDate")).toBeVisible();
  await expect
    .poll(async () => {
      await page.locator("#birthDate").evaluate((element) => {
        const input = element as HTMLInputElement;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        setter?.call(input, "2099-01-01");
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await page.getByRole("button", { name: "Continuar" }).click();
      return page.locator("#birthDate-error").innerText().catch(() => "");
    })
    .toContain("futura");

  await page.goto("/expediente/pasaporte-personal?pregunta=passportNumber");
  await expect(page.getByLabel("Número de pasaporte")).toBeVisible();
  await page.getByLabel("Número de pasaporte").fill("AB-12");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.locator("#passportNumber-error")).toContainText("pasaporte");

  await page.goto("/expediente/direccion-contacto?pregunta=email");
  await expect(page.getByLabel(/correo/i)).toBeVisible();
  await expect(page.getByLabel(/correo/i)).toHaveAttribute("type", "email");
  await page.getByLabel(/correo/i).fill("ana");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.locator("#email-error")).toContainText("correo");
});

test("continuar stays on an empty required field and does not mark progress complete", async ({ page }) => {
  await page.goto("/expediente/pasaporte-personal");
  await expect(page.getByRole("heading", { name: "Apellidos" })).toBeVisible();
  const before = await page.getByRole("progressbar").getAttribute("aria-valuenow");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Apellidos" })).toBeVisible();
  await expect(page.locator("#surnames-error")).toHaveText("Completa este dato.");
  await expect(page.getByLabel("Apellidos")).toBeFocused();
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", before ?? "0");
  await assertNoHorizontalOverflow(page);
});

test("partial answers do not complete a chapter", async ({ page }) => {
  await page.goto("/expediente/pasaporte-personal");
  await page.getByLabel("Apellidos").fill("Lopez");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Nombres" })).toBeVisible();
  const now = Number(await page.getByRole("progressbar").getAttribute("aria-valuenow"));
  expect(now).toBeGreaterThan(0);
  expect(now).toBeLessThan(100);
  const segments = page.locator(".ex-q-progress span");
  const filled = await page.locator(".ex-q-progress span.on").count();
  expect(filled).toBeLessThan(await segments.count());
});

test("No aplica is an explicit answer for a field that may not apply", async ({ page }) => {
  await page.goto("/expediente/pasaporte-personal");
  await page.getByLabel("Apellidos").fill("Lopez");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByLabel("Nombres").fill("Ana");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Nombre completo en alfabeto nativo" })).toBeVisible();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.locator("#fullNameNative-error")).toContainText("No aplica");
  await page.getByRole("button", { name: "No aplica" }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Sexo" })).toBeVisible();
});

test("birth place asks country first and finds municipalities without accents", async ({ page }) => {
  await page.goto("/expediente/pasaporte-personal");
  await page.getByLabel("Apellidos").fill("Lopez");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByLabel("Nombres").fill("Ana");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("button", { name: "No aplica" }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("button", { name: "Femenino" }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("button", { name: "Soltero o soltera" }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByLabel("Fecha de nacimiento").fill("1990-04-12");
  await page.getByRole("button", { name: "Continuar" }).click();

  await expect(page.getByRole("heading", { name: "Lugar de nacimiento" })).toBeVisible();
  await expect(page.getByText("Colombia")).toBeVisible();
  await expect(page.locator(".ex-q-progress span.on")).toHaveCount(6);
  await expect(page.getByRole("button", { name: "Cambiar" })).toBeVisible();
  await page.getByRole("combobox", { name: "Ciudad de nacimiento" }).fill("bogota");
  await page.getByRole("option", { name: "Bogotá, D.C." }).click();
  await expect(page.getByLabel("Departamento")).toHaveValue("Bogotá, D.C.");
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "Nacionalidad" })).toBeVisible();

  await page.getByRole("button", { name: "Anterior" }).click();
  await page.getByRole("combobox", { name: "Ciudad de nacimiento" }).fill("xyzzy");
  await expect(page.getByRole("option", { name: "Usar “xyzzy”" })).toBeVisible();
  await assertNoHorizontalOverflow(page);
});

test("birth place save status settles and default country does not fill progress", async ({ page }) => {
  const travelerId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  await page.route("**/api/expediente**", async (route) => {
    if (route.request().method() === "PUT") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ missing: [], status: "expediente" }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        activeTravelerId: travelerId,
        active: {
          canReadAnswers: true,
          answers: {
            surnames: "LOPEZ",
            givenNames: "ANA",
            fullNameNative: "__NO_APLICA__",
            sex: "F",
            maritalStatus: "single",
            birthDate: "1990-04-12",
          },
          prefills: { mrz: {}, scanner: {} },
        },
      }),
    });
  });

  await page.goto("/expediente/pasaporte-personal?pregunta=birthCountry");
  await expect(page.getByRole("heading", { name: "Lugar de nacimiento" })).toBeVisible();
  await expect(page.locator(".ex-autosave")).toHaveText("Guardado automático", { timeout: 5000 });
  await expect(page.locator(".ex-q-progress span.on")).toHaveCount(6);
  await expect(page.locator(".ex-progress-rail")).toHaveAttribute("aria-valuenow", /\d+/);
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
  await expect(page.getByText("2 acompañantes · COP 149.000 c/u")).toBeVisible();
  await expect(page.getByText("COP 199.000 + 2 × COP 149.000")).toHaveCount(0);
  await expect(page.locator(".ex-price-line").filter({ hasText: "2 acompañantes" })).toContainText("COP 298.000");
  await expect(page.getByText("Radar de citas · opcional")).toBeVisible();
  await expect(page.locator(".ex-price-line.total")).not.toContainText("100.000");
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
  await page.getByRole("button", { name: "Guardar y salir" }).click();
  await expect(page).toHaveURL(/\/cuenta/);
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
  await expect(page.getByRole("heading", { name: "Revisa tu expediente" })).toBeVisible();
  await expect(page.getByText("Expediente listo. Ya puedes pasar al pago.")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Ir a pagar/ })).toHaveCount(0);
});

test("revision blocks ds160_listo when required fields are missing", async ({ page }) => {
  await page.goto("/expediente/revision");
  await expect(page.getByRole("heading", { name: "Revisa tu expediente" })).toBeVisible();
  await page.getByRole("button", { name: "Validar expediente" }).click();
  await expect(page.locator(".ex-review-summary")).toContainText(/Faltan \d+ datos en \d+ secciones/);
  await expect(page.getByRole("link", { name: "Completar" }).first()).toHaveAttribute("href", /pregunta=/);
  const words = (await page.locator("body").innerText()).split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token));
  expect(words.length).toBeLessThanOrEqual(150);
  await expect(page.getByText("ds160_listo")).toHaveCount(0);
  await expect(page.getByText("Expediente listo. Ya puedes pasar al pago.")).toHaveCount(0);
  await assertBannedCopyAbsent(page);
  await assertNoHorizontalOverflow(page);
});

test("revision never offers payment next to an unanswered No aplica field", async ({ page }) => {
  const complete = completeDs160Answers();
  let answers: Record<string, unknown> = { ...complete, fullNameNative: "" };
  await page.route("**/api/expediente", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        activeTravelerId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        readyForCheckout: true,
        active: { status: "ds160_listo", canReadAnswers: true, answers, flags: [], readyForCheckout: true },
        pricing: { serviceTotalCop: 199000 },
      }),
    });
  });
  await page.goto("/expediente/revision");
  await expect(page.locator(".ex-review-summary")).toContainText("Falta 1 dato en 1 sección");
  await expect(page.locator(".ex-review-summary")).not.toContainText("100%");
  await expect(page.getByRole("link", { name: /Ir a pagar/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Falta 1 dato" }).click();
  await expect(page.getByRole("link", { name: "Nombre completo en alfabeto nativo" })).toBeVisible();

  answers = { ...complete, fullNameNative: "DOES_NOT_APPLY" };
  await page.reload();
  await expect(page.locator(".ex-review-summary")).toContainText("100%");
  await expect(page.getByRole("link", { name: /Ir a pagar/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Validar expediente" })).toHaveCount(0);
});
