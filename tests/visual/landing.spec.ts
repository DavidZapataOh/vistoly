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
  for (let y = 0; y < height; y += 700) {
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    await page.waitForTimeout(40);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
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
