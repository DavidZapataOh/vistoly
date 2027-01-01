import { expect, test } from "@playwright/test";
import { openDossier, TRAVELER } from "../helpers/open-dossier";

test("a long answer is saved once and does not hold the button", async ({ page }) => {
  const text = "Desarrollo paginas web para tiendas y reviso los pedidos";
  const sent: Array<Record<string, unknown>> = [];
  await openDossier(page, "trabajo-estudios", {
    workStatus: "employed",
    occupation: "employed",
    occupationArea: "computer",
    jobTitle: "Programadora",
    jobStartDate: "2020-01-01",
    monthlyIncome: 4000000,
  });
  await page.route(`**/api/expediente/${TRAVELER}/answers`, async (route) => {
    sent.push((route.request().postDataJSON() as { answers: Record<string, unknown> }).answers);
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.fulfill({ json: { missing: [], status: "expediente" } });
  });
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "¿En qué trabajas?" })).toBeVisible();
  sent.length = 0;

  await page.getByLabel("¿Qué haces en tu trabajo?").pressSequentially(text, { delay: 40 });
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "¿Dónde trabajas?" })).toBeVisible();
  expect(sent.length).toBeLessThanOrEqual(3);
  expect(sent.at(-1)).toMatchObject({ jobDuties: text });
});

for (const leave of ["another section", "another app", "another page"] as const) {
  test(`an answer typed right before going to ${leave} is not lost`, async ({ page }) => {
    // Requests from a page that is closing are not reported, so the page writes them down itself.
    await page.addInitScript(() => {
      const send = window.fetch;
      window.fetch = (input, init) => {
        if (init?.method === "PUT") localStorage.setItem("sent", JSON.stringify({ body: init.body, keepalive: init.keepalive }));
        return send(input, init);
      };
    });
    const sent = () => page.evaluate(() => localStorage.getItem("sent") ?? "");
    await openDossier(page, "trabajo-estudios", { workStatus: "employed", occupation: "employed" });
    await page.getByRole("button", { name: "Continuar" }).click();
    await page.getByLabel("Tu cargo").fill("Programadora");
    if (leave === "another section") await page.evaluate(() => document.querySelector<HTMLAnchorElement>(".ex-rail-item")!.click());
    if (leave === "another app") {
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
      });
    }
    if (leave === "another page") await page.goto("/offline");
    await expect.poll(sent).toContain("Programadora");
    expect(JSON.parse(await sent())).toMatchObject({ keepalive: true });
  });
}

test("validating without internet says so", async ({ page }) => {
  await openDossier(page, "revision", { surnames: "Ruiz" });
  await expect(page.getByRole("button", { name: "Validar expediente" })).toBeEnabled();
  await page.route("**/review", (route) => route.abort());
  await page.getByRole("button", { name: "Validar expediente" }).click();
  await expect(page.getByRole("status").filter({ hasText: "No pudimos validar" })).toBeVisible();
});

test("a dossier that does not load offers to try again instead of an empty one", async ({ page }) => {
  await openDossier(page, "", {});
  let broken = true;
  await page.route("**/api/expediente?*", (route) => (broken ? route.fulfill({ status: 500, json: {} }) : route.fallback()));
  await page.route("**/api/expediente", (route) => (broken ? route.fulfill({ status: 500, json: {} }) : route.fallback()));
  await page.goto("/expediente/pasaporte-personal");
  const again = page.getByRole("button", { name: "Intentar otra vez" });
  await expect(again).toBeVisible();
  await expect(page.getByLabel("Apellidos")).toHaveCount(0);
  broken = false;
  await again.click();
  await expect(page.getByLabel("Apellidos")).toBeVisible();
});

test("the browser's back button goes to the question before", async ({ page }) => {
  await openDossier(page, "pasaporte-personal?pregunta=nationalId", {});
  await page.getByRole("button", { name: "No tengo cédula" }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByRole("heading", { name: "¿Cuál es tu estado civil?" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Tu cédula" })).toBeVisible();
});
