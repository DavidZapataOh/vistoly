import { expect, test } from "@playwright/test";

const BANNED = ["1 toque", "Toca una respuesta", "Demostración", "Ejemplo ilustrativo"];
const PUBLIC_ROUTES = ["/", "/escaner", "/agencias", "/privacidad", "/terminos", "/offline"];

test.describe("public routes, legal copy, and recovery pages", () => {
  for (const route of PUBLIC_ROUTES) {
    test(`${route} renders Spanish copy without banned phrases`, async ({ page }) => {
      const response = await page.goto(route);
      expect(response?.ok()).toBeTruthy();
      const text = await page.locator("body").innerText();
      for (const phrase of BANNED) {
        expect(text).not.toContain(phrase);
      }
      expect(text).not.toMatch(/\d+\s*%\s*(de\s+)?aprobaci[oó]n/i);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1);
    });
  }

  test("unknown routes show the Spanish 404 recovery page", async ({ page }) => {
    const response = await page.goto("/esta-ruta-no-existe");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "No encontramos esta página" })).toBeVisible();
    await expect(page.getByRole("link", { name: /inicio|diagnóstico/i }).first()).toBeVisible();
  });

  test("legal pages keep the consular fee separate and name the operator", async ({ page }) => {
    await page.goto("/terminos");
    await expect(page.locator("body")).toContainText("USD 185");
    await expect(page.locator("body")).toContainText("GLEMO S.A.S.");
    await expect(page.locator("body")).toContainText("YES — VISTOLY");
    await page.goto("/privacidad");
    await expect(page.locator("body")).toContainText("Ley 1581 de 2012");
  });

  test("scanner reload keeps the first question instead of skipping ahead", async ({ page }) => {
    await page.goto("/escaner");
    await expect(page.getByRole("heading", { name: "¿Para qué viajas a Estados Unidos?" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("heading", { name: "¿Para qué viajas a Estados Unidos?" })).toBeVisible();
  });

  test("robots and sitemap are public", async ({ request }) => {
    const robots = await request.get("/robots.txt");
    expect(robots.ok()).toBeTruthy();
    expect(await robots.text()).toContain("Sitemap: https://vistoly.com/sitemap.xml");
    const sitemap = await request.get("/sitemap.xml");
    expect(sitemap.ok()).toBeTruthy();
    expect(await sitemap.text()).toContain("https://vistoly.com/escaner");
  });
});
