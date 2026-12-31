import { expect, test, type Page } from "@playwright/test";
import { grantPermanentE2eSession } from "../helpers/e2e-session";
import { mockSupabaseAuth } from "../helpers/supabase-auth";

test.beforeEach(async ({ page }) => {
  await grantPermanentE2eSession(page);
});

const PAY_BUTTON = /Pagar \$/;

async function waitForPayButtonReady(page: Page) {
  const payButton = page.getByRole("button", { name: PAY_BUTTON });
  await expect(payButton).toBeVisible();
  await expect(payButton).toBeEnabled({ timeout: 15_000 });
  return payButton;
}

test("checkout shows the price breakdown without console errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const location = message.location().url;
    if (
      (location.includes("/api/checkout") || location.includes("/api/consent")) &&
      (message.text().includes("503") || message.text().includes("401"))
    ) {
      return;
    }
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
  await expect(page.getByRole("heading", { name: "Pagas hoy" })).toBeVisible();
  await expect(page.getByText("Total")).toBeVisible();
  await expect(page.getByRole("button", { name: /Pagar \$[\s\u00a0]*199\.000/ })).toBeVisible();
  await expect(page.getByText("Pagas con PSE, Nequi, Bancolombia o tarjeta.")).toBeVisible();
  await expect(page.getByText("Bold")).toHaveCount(0);
  await expect(page.getByText(/Después del pago, tienes 5 días hábiles para retractarte/)).toBeVisible();
  await expect(page.getByText("Hoy pagas")).toHaveCount(0);
  await expect(page.getByText("Preparación de tu DS-160 con Vistoly.")).toHaveCount(0);
  await expect(page.getByText(/USD 185/)).toBeVisible();
  await expect(page.getByText(/plataforma tecnológica de autoservicio/)).toHaveCount(0);
  await expect(page.getByText(/SaaS excluida de IVA/)).toHaveCount(0);
  await expect(page.getByText(/Adelantar cita/)).toHaveCount(0);
  await expect(page.getByText(/PDF final de verificación/)).toHaveCount(0);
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
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ datos_personales: false }),
      });
      return;
    }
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
  await mockSupabaseAuth(page);

  await page.goto("/checkout");
  const payButton = await waitForPayButtonReady(page);
  await payButton.click();
  await expect(page.getByText("Marca la autorización")).toBeVisible();
  expect(order).toEqual([]);

  await page.getByRole("checkbox", { name: /Autorizo a Vistoly/ }).check();
  await payButton.click();
  await expect(page.getByText("No pudimos abrir el pago. Inténtalo de nuevo.")).toBeVisible();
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
  await page.route("**/api/consent", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ datos_personales: true }),
    });
  });
  await page.route("**/api/checkout", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ready: true, paid: false, personalConsentGranted: true }),
    });
  });
  await page.goto("/checkout");
  await expect(page.getByRole("checkbox", { name: /Autorizo a Vistoly/ })).toHaveCount(0);
});

test("checkout shows a group total and hides pay after the order is paid", async ({ page }) => {
  await page.route("**/api/checkout", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ready: true,
        paid: false,
        quote: {
          groupId: "g3",
          people: 3,
          firstPersonCop: 199000,
          extraPeopleCop: 298000,
          serviceTotalCop: 497000,
          consularFeeUsd: 555,
          secondAttempt: false,
          radarFeeCop: 100000,
          radarTotalCop: 0,
          lines: [
            { key: "titular", label: "DS-160 y preparación · titular", amountCop: 199000 },
            { key: "acompanante", label: "Acompañante", amountCop: 149000 },
            { key: "acompanante", label: "Acompañante", amountCop: 149000 },
            { key: "tasa_consular", label: "Tasa consular · USD 185 × 3", amountUsd: 555 },
          ],
        },
      }),
    });
  });

  await page.goto("/checkout");
  await expect(page.getByText("Preparación del DS-160, titular")).toBeVisible();
  await expect(page.getByText("Total")).toBeVisible();
  await expect(page.locator("span.display.tnum")).toHaveText(/497\.000|497,000/);
  await expect(page.getByRole("button", { name: /Pagar \$[\s\u00a0]*497\.000/ })).toBeVisible();
  await expect(page.getByText("Bold")).toHaveCount(0);
  await expect(page.getByText(/USD 555/)).toBeVisible();
  await expect(page.getByText(/USD 185 × 3/)).toBeVisible();

  await page.unroute("**/api/checkout");
  await page.route("**/api/checkout", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        ready: true,
        paid: true,
        withdrawalEligible: true,
        quote: {
          groupId: "g1",
          people: 1,
          firstPersonCop: 199000,
          extraPeopleCop: 0,
          serviceTotalCop: 199000,
          consularFeeUsd: 185,
          secondAttempt: false,
          radarFeeCop: 100000,
          radarTotalCop: 0,
          lines: [{ key: "titular", label: "DS-160 y preparación · titular", amountCop: 199000 }],
        },
      }),
    });
  });

  await page.goto("/checkout");
  await expect(page.getByRole("heading", { name: "Ya pagaste" })).toBeVisible();
  await expect(page.getByRole("button", { name: PAY_BUTTON })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Continuar al DS-160" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Solicitar retracto" })).toBeVisible();
});
