import { expect, test } from "@playwright/test";

const ROUTES = [
  { path: "/", slug: "home" },
  { path: "/agencias", slug: "agencias" },
  { path: "/privacidad", slug: "privacidad" },
  { path: "/terminos", slug: "terminos" },
] as const;

async function settle(page: import("@playwright/test").Page) {
  await page.evaluate(() => document.fonts.ready);
  const height = await page.evaluate(() => document.body.scrollHeight);
  for (let y = 0; y < height; y += 600) {
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    await page.waitForTimeout(20);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page
    .waitForFunction(() => {
      const images = Array.from(document.images);
      return images.every((img) => img.complete);
    }, undefined, { timeout: 8_000 })
    .catch(() => undefined);
  await page.evaluate(() => {
    document.querySelectorAll("nextjs-portal").forEach((node) => node.remove());
  });
  await page.waitForTimeout(400);
}

for (const route of ROUTES) {
  test(`${route.path} responde 200 y coincide con la v5`, async ({ page }, testInfo) => {
    const response = await page.goto(route.path, { waitUntil: "networkidle" });
    expect(response?.status()).toBe(200);
    await settle(page);

    if (testInfo.project.name === "mobile") {
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
    }

    await expect(page).toHaveScreenshot(`${testInfo.project.name}-${route.slug}.png`, {
      fullPage: true,
      maxDiffPixelRatio: 0.01,
      animations: "disabled",
    });
  });
}

test("primary diagnostic CTAs open /escaner", async ({ page }) => {
  await page.goto("/");
  const diagnosticLinks = page.locator(
    'a:has-text("diagnóstico gratis"), a:has-text("Diagnóstico gratis"), a:has-text("Empezar gratis")',
  );
  const count = await diagnosticLinks.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    await expect(diagnosticLinks.nth(index)).toHaveAttribute("href", "/escaner");
  }
});
