import { expect, test } from "@playwright/test";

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
  await expect(page.getByRole("status")).toContainText("venció");
  await expect(page.getByRole("button", { name: /pedir otro enlace/i })).toBeVisible();
});

test("account page offers email and Google without losing the scanner path", async ({ page }) => {
  await page.goto("/cuenta?next=/escaner");
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
  await expect(page.getByLabel("Tu correo")).toBeVisible();
  await expect(page.getByRole("button", { name: /continuar con google/i })).toBeVisible();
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

  await page.getByRole("checkbox", { name: /Autorizo a Vistoly/ }).check();
  await page.getByRole("button", { name: "Guardar mi diagnóstico" }).click();
  await expect(page.getByRole("status")).toContainText("Registramos tu autorización");

  expect(consentBodies.join("\n")).toContain('"purpose":"datos_personales"');
  expect(consentBodies.join("\n")).toContain('"granted":true');
  expect(answerBodies.join("\n")).toContain('"purpose":"tourism"');
  expect(answerBodies.join("\n")).toContain('"durationDays":12');
  expect(answerBodies.join("\n")).toContain('"ties":["work"]');
  const draft = await page.evaluate(() => window.localStorage.getItem("vistoly.scan.v1"));
  expect(draft).toContain('"personalConsent":true');
  expect(draft).toContain('"sensitiveConsent":false');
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
  await expect(page.getByRole("checkbox", { name: /Autorizo a Vistoly/ })).not.toBeChecked();
  await page.getByRole("button", { name: "Continuar a mi expediente" }).click();
  await expect(page.getByText("Marca la autorización")).toBeVisible();
  await page.getByRole("link", { name: "Seguir sin guardar" }).click();
  await expect(page).toHaveURL(/\/resultado$/);
});

test("seguir sin guardar returns to the safe next path", async ({ page }) => {
  await page.goto("/cuenta?next=//evil.com");
  await page.getByRole("link", { name: "Seguir sin guardar" }).click();
  await expect(page).toHaveURL(/\/escaner$/);

  await page.goto("/cuenta?next=/resultado");
  await page.getByRole("link", { name: "Seguir sin guardar" }).click();
  await expect(page).toHaveURL(/\/resultado$/);
});
