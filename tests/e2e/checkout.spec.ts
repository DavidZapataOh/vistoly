import { expect, test, type Page } from "@playwright/test";

async function waitForPayButtonReady(page: Page) {
  const payButton = page.getByRole("button", { name: "Pagar con Bold" });
  await expect(payButton).toBeVisible();
  await expect(payButton).toBeEnabled({ timeout: 15_000 });
  return payButton;
}

test("checkout shows the price breakdown without console errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const location = message.location().url;
    if (location.includes("/api/checkout") && message.text().includes("503")) return;
    errors.push(message.text());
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
  await waitForPayButtonReady(page);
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
  const payButton = await waitForPayButtonReady(page);
  await payButton.click();
  await expect(page.getByText("Marca la autorización")).toBeVisible();
  expect(order).toEqual([]);

  await page.getByRole("checkbox", { name: /Autorizo a Vistoly/ }).check();
  await payButton.click();
  await expect(page.getByText("El checkout queda listo cuando el servidor genera el link de Bold.")).toBeVisible();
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
