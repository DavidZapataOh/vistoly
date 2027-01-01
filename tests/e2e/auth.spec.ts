import { expect, test } from "@playwright/test";
import { grantAnonymousE2eSession, grantPermanentE2eSession } from "../helpers/e2e-session";
import { mockSupabaseAuth } from "../helpers/supabase-auth";

test("opening /escaner does not ask for personal data", async ({ page }) => {
  const response = await page.goto("/escaner");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "¿Para qué viajas a Estados Unidos?" })).toBeVisible();
  await expect(page.locator('input[type="email"]')).toHaveCount(0);
  await expect(page.locator('input[name="passport"], input[name="pasaporte"]')).toHaveCount(0);
  await expect(page.getByLabel(/pasaporte|nombre|correo/i)).toHaveCount(0);
});

test("expired magic link shows a clear error and a resend action", async ({ page }) => {
  await page.goto("/cuenta?error=expired");
  await expect(page.getByRole("main").getByRole("status")).toContainText("venció");
  await expect(page.getByRole("button", { name: /pedir otro enlace/i })).toBeVisible();
});

test("Google sign-in failure keeps a Spanish recovery message", async ({ page }) => {
  await page.goto("/cuenta?error=google&next=/expediente");
  await expect(page.getByRole("main").getByRole("status")).toContainText(
    "No pudimos abrir Google. Puedes guardar el progreso con tu correo.",
  );
});

test("account page offers email and Google without losing the scanner path", async ({ page }) => {
  await page.goto("/cuenta?next=/escaner");
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
  await expect(page.getByLabel("Tu correo")).toBeVisible();
  const googleButton = page.getByRole("button", { name: "Continuar con Google" });
  await expect(googleButton).toBeVisible();
  await expect(googleButton.locator("svg")).toHaveAttribute("aria-hidden", "true");
  await expect(page.getByRole("button", { name: "Guardar mi diagnóstico" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Autorizo a Vistoly/ })).not.toBeChecked();
  await expect(page.getByRole("link", { name: /volver al diagnóstico/i })).toHaveAttribute(
    "href",
    "/escaner",
  );
});

test("account save stays local until the Ley 1581 checkbox is checked", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    const url = request.url();
    if (
      request.method() === "POST" &&
      (url.includes("/api/scan/answers") || url.includes("/api/consent"))
    ) {
      writes.push(`${request.method()} ${new URL(url).pathname}`);
    }
  });

  await page.addInitScript(() => {
    window.localStorage.setItem(
      "vistoly.scan.v1",
      JSON.stringify({
        answers: { purpose: "tourism", durationDays: 12, ties: ["work"] },
        cardId: "companion",
        personalConsent: null,
        sensitiveConsent: false,
        updatedAt: "2026-12-18T00:00:00.000Z",
      }),
    );
  });

  await page.goto("/cuenta?next=/resultado");
  await page.getByLabel("Tu correo").fill("laura@correo.com");
  await page.getByRole("button", { name: "Guardar mi diagnóstico" }).click();
  await expect(page.getByText("Marca la autorización")).toBeVisible();
  expect(writes).toEqual([]);

  const consentBodies: string[] = [];
  const answerBodies: string[] = [];
  await page.route("**/api/consent", async (route) => {
    consentBodies.push(route.request().postData() ?? "");
    await route.fulfill({ status: 200, contentType: "application/json", body: '{"granted":true}' });
  });
  await page.route("**/api/scan/answers", async (route) => {
    answerBodies.push(route.request().postData() ?? "");
    await route.fulfill({ status: 200, contentType: "application/json", body: '{"persisted":true}' });
  });

  await mockSupabaseAuth(page, { updateUser: "ok" });
  await page.route("**/api/auth/magic-link", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: '{"status":"sent"}' });
  });
  await page.getByRole("checkbox", { name: /Autorizo a Vistoly/ }).check();
  await page.getByRole("button", { name: "Guardar mi diagnóstico" }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("Te enviamos un enlace al correo");

  expect(consentBodies.join("\n")).toContain('"purpose":"datos_personales"');
  expect(consentBodies.join("\n")).toContain('"granted":true');
  expect(answerBodies.join("\n")).toContain('"purpose":"tourism"');
  expect(answerBodies.join("\n")).toContain('"durationDays":12');
  expect(answerBodies.join("\n")).toContain('"ties":["work"]');
  const draft = await page.evaluate(() => window.localStorage.getItem("vistoly.scan.v1"));
  expect(draft).toContain('"personalConsent":true');
  expect(draft).toContain('"sensitiveConsent":false');
});

test("direct account visit asks for an access link when there is no diagnosis", async ({ page }) => {
  await page.goto("/cuenta");
  await expect(page.getByRole("button", { name: "Recibir enlace de acceso" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Guardar mi diagnóstico" })).toHaveCount(0);
});

test("signed-in account shows the masked email and sign out", async ({ page }) => {
  await grantPermanentE2eSession(page, true);
  await page.goto("/cuenta");
  await expect(page.getByRole("heading", { name: "Tu cuenta" })).toBeVisible();
  await expect(page.getByText("v***@correo.com")).toBeVisible();
  await expect(page.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
});

test("anonymous or logged-out /cuenta still shows the account form", async ({ page }) => {
  await page.goto("/cuenta");
  await expect(page.getByRole("heading", { name: "Guarda tu progreso" })).toBeVisible();
  await expect(page.getByLabel("Tu correo")).toBeVisible();
  await expect(page.getByRole("button", { name: /continuar con google/i })).toBeVisible();
  await expect(page.getByRole("link", { name: "Seguir sin guardar" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tu cuenta" })).toHaveCount(0);

  await page.reload();
  await expect(page.getByLabel("Tu correo")).toBeVisible();
  await expect(page.getByRole("button", { name: /continuar con google/i })).toBeVisible();
  await expect(page.getByRole("link", { name: "Seguir sin guardar" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tu cuenta" })).toHaveCount(0);
});

test("start trámite from the account screen keeps consent unchecked and can return to the result", async ({
  page,
}) => {
  await page.goto("/cuenta?next=/expediente");
  await expect(page.getByRole("heading", { name: "Empieza tu trámite" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continuar a mi expediente" })).toBeVisible();
  const googleButton = page.getByRole("button", { name: "Continuar con Google" });
  await expect(googleButton).toBeVisible();
  await expect(googleButton.locator("svg")).toHaveAttribute("aria-hidden", "true");
  await expect(googleButton.locator('path[fill="#4285F4"]')).toHaveCount(1);
  await expect(googleButton.locator('path[fill="#34A853"]')).toHaveCount(1);
  await expect(googleButton.locator('path[fill="#FBBC05"]')).toHaveCount(1);
  await expect(googleButton.locator('path[fill="#EA4335"]')).toHaveCount(1);
  await expect(page.getByRole("checkbox", { name: /Autorizo a Vistoly/ })).not.toBeChecked();
  await page.getByRole("button", { name: "Continuar a mi expediente" }).click();
  await expect(page.getByText("Marca la autorización")).toBeVisible();
  await page.getByRole("link", { name: "Seguir sin guardar" }).click();
  await expect(page).toHaveURL(/\/resultado$/);
});

test("anonymous consented visitors stay on the account form before the paid journey", async ({
  page,
}) => {
  await grantAnonymousE2eSession(page, true);
  await page.goto("/cuenta?next=/expediente");
  await expect(page.getByRole("heading", { name: "Empieza tu trámite" })).toBeVisible();
  await expect(page.getByLabel("Tu correo")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continuar con Google" })).toBeVisible();
  await expect(page.getByText("Tu autorización para guardar respuestas y diagnóstico ya está registrada")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Autorizo a Vistoly/ })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Tu expediente, por secciones" })).toHaveCount(0);
});

test("anonymous visitors hitting the dossier are sent to the account screen", async ({ page }) => {
  await page.goto("/expediente");
  await expect(page).toHaveURL(/\/cuenta\?next=%2Fexpediente/);
  await expect(page.getByRole("heading", { name: "Empieza tu trámite" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tu expediente, por secciones" })).toHaveCount(0);
});

test("permanent consented accounts continue to the requested journey path", async ({ page }) => {
  await grantPermanentE2eSession(page, true);
  await page.goto("/cuenta?next=/expediente");
  await expect(page).toHaveURL(/\/expediente$/);
});

test("returning customers with an anonymous session can request a magic link", async ({ page }) => {
  await grantAnonymousE2eSession(page, true);
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "vistoly.scan.v1",
      JSON.stringify({
        answers: { purpose: "tourism", durationDays: 12, ties: ["work"] },
        cardId: "companion",
        personalConsent: true,
        sensitiveConsent: false,
        updatedAt: "2026-12-18T00:00:00.000Z",
      }),
    );
  });

  const { calls } = await mockSupabaseAuth(page, { updateUser: "email_exists", otp: "ok" });
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  await page.route("**/api/auth/magic-link", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: '{"status":"sent"}' });
  });
  const consentBodies: string[] = [];
  await page.route("**/api/consent", async (route) => {
    consentBodies.push(route.request().postData() ?? "");
    await route.fulfill({ status: 200, contentType: "application/json", body: '{"granted":true}' });
  });
  await page.route("**/api/scan/answers", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: '{"persisted":true}' });
  });

  await page.goto("/cuenta?next=/resultado");
  await page.getByLabel("Tu correo").fill("laura@correo.com");
  await page.getByRole("button", { name: "Guardar mi diagnóstico" }).click();

  await expect(page.getByRole("main").getByRole("status")).toContainText("Te enviamos un enlace al correo");
  await expect(page.getByRole("main").getByRole("status")).not.toContainText("No pudimos enviar el enlace");
  await expect(page.getByText(/ya existe|already registered|email_exists/i)).toHaveCount(0);

  const updateCall = calls.find((call) => call.method === "PUT" && call.path.endsWith("/auth/v1/user"));
  expect(updateCall).toBeUndefined();
  expect(consoleErrors.join("\n")).not.toMatch(/email_exists|422/);
  expect(await page.evaluate(() => window.sessionStorage.getItem("vistoly.auth.restore"))).toBe("1");

  consentBodies.length = 0;
  await page.goto("/auth/continuar?next=/resultado");
  await expect.poll(() => new URL(page.url()).pathname).toBe("/resultado");
  expect(consentBodies.join("\n")).toContain('"purpose":"datos_personales"');
  expect(consentBodies.join("\n")).toContain('"granted":true');
});

test("email rate limits show a clear Spanish recovery message", async ({ page }) => {
  await grantAnonymousE2eSession(page, true);
  await mockSupabaseAuth(page, { updateUser: "rate_limit" });
  await page.route("**/api/auth/magic-link", async (route) => {
    await route.fulfill({
      status: 429,
      contentType: "application/json",
      body: JSON.stringify({ error: "Pediste demasiados enlaces. Espera un momento e inténtalo de nuevo." }),
    });
  });
  await page.goto("/cuenta?next=/resultado");
  await page.getByLabel("Tu correo").fill("laura@correo.com");
  await page.getByRole("button", { name: "Guardar mi diagnóstico" }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText(
    "Pediste demasiados enlaces. Espera un momento e inténtalo de nuevo.",
  );
});

test("unknown routes show a Spanish not-found page", async ({ page }) => {
  const response = await page.goto("/esta-ruta-no-existe");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "No encontramos esta página" })).toBeVisible();
  await expect(page.getByText("This page could not be found")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ir al inicio" })).toHaveAttribute("href", "/");
  await expect(page.getByRole("link", { name: "Diagnóstico gratis" })).toHaveAttribute("href", "/escaner");
});

test("landing names payment methods without Bold", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Pagas con PSE, Nequi, Botón Bancolombia o tarjeta.")).toBeVisible();
  await expect(page.getByText("Bold")).toHaveCount(0);
});

test("returning sign-in without a next path uses the saved dossier", async ({ page }) => {
  await grantPermanentE2eSession(page, true);
  await page.route("**/api/auth/destination", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ path: "/expediente" }),
    });
  });
  await page.route("**/api/consent", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: '{"granted":true}' });
  });
  await page.goto("/auth/continuar");
  await expect.poll(() => new URL(page.url()).pathname).toBe("/expediente");
});

test("seguir sin guardar returns to the safe next path", async ({ page }) => {
  await page.goto("/cuenta?next=//evil.com");
  await page.getByRole("link", { name: "Seguir sin guardar" }).click();
  await expect(page).toHaveURL(/\/escaner$/);

  await page.goto("/cuenta?next=/resultado");
  await page.getByRole("link", { name: "Seguir sin guardar" }).click();
  await expect(page).toHaveURL(/\/resultado$/);
});
