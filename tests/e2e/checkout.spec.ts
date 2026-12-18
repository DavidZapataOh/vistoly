import { expect, test } from "@playwright/test";

test("checkout shows the price breakdown without console errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));

  const checkoutCalls: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/api/checkout")) {
      checkoutCalls.push(request.url());
    }
  });

  await page.goto("/checkout");
  await expect(page.getByRole("heading", { name: "Tu pago a Vistoly" })).toBeVisible();
  await expect(page.getByText("Total a Vistoly")).toBeVisible();
  await expect(page.getByText(/derecho de retracto dentro de los 5 días hábiles/)).toBeVisible();
  await expect(page.getByText(/USD 185/)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Autorizo a Vistoly/ })).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Pagar con Wompi" })).toBeEnabled();
  expect(checkoutCalls).toEqual([]);
  expect(errors).toEqual([]);
});

test("checkout requires Ley 1581 consent before creating an order", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "vistoly.scan.v1",
      JSON.stringify({
        answers: { purpose: "tourism", durationDays: 12, ties: ["work"] },
        cardId: null,
        personalConsent: null,
        sensitiveConsent: false,
        updatedAt: "2026-12-18T00:00:00.000Z",
      }),
    );
  });

  const order: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() !== "POST") return;
    if (url.pathname === "/api/consent" || url.pathname === "/api/scan/answers" || url.pathname === "/api/checkout") {
      order.push(url.pathname);
    }
  });

  await page.route("**/api/consent", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: '{"granted":true}' });
  });
  await page.route("**/api/scan/answers", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: '{"persisted":true}' });
  });
  await page.route("**/api/checkout", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ sandboxReady: false, publicKey: null, integritySignature: "" }),
    });
  });

  await page.goto("/checkout");
  await page.getByRole("button", { name: "Pagar con Wompi" }).click();
  await expect(page.getByText("Marca la autorización")).toBeVisible();
  expect(order).toEqual([]);

  await page.getByRole("checkbox", { name: /Autorizo a Vistoly/ }).check();
  await page.getByRole("button", { name: "Pagar con Wompi" }).click();
  await expect(page.getByRole("status")).toBeVisible();
  expect(order).toEqual(["/api/consent", "/api/scan/answers", "/api/checkout"]);

  const draft = await page.evaluate(() => window.localStorage.getItem("vistoly.scan.v1"));
  expect(draft).toContain('"personalConsent":true');

  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
});

test("checkout skips the consent checkbox after personal consent is granted", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "vistoly.scan.v1",
      JSON.stringify({
        answers: { purpose: "tourism", durationDays: 12, ties: ["work"] },
        cardId: null,
        personalConsent: true,
        sensitiveConsent: false,
        updatedAt: "2026-12-18T00:00:00.000Z",
      }),
    );
  });
  await page.goto("/checkout");
  await expect(page.getByRole("checkbox", { name: /Autorizo a Vistoly/ })).toHaveCount(0);
});
