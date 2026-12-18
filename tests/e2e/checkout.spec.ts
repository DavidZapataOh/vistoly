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
  await expect(page.getByRole("button", { name: "Pagar con Wompi" })).toBeEnabled();
  expect(checkoutCalls).toEqual([]);
  expect(errors).toEqual([]);
});
