import { expect, test, type Page } from "@playwright/test";

async function answer(page: Page, label: string) {
  await page.getByRole("button", { name: label, exact: true }).click();
}

async function completeScan(page: Page, days = "15 días") {
  await answer(page, "Turismo");
  await finishScan(page, days);
}

async function finishScan(page: Page, days = "15 días") {
  await answer(page, "Nunca");
  await answer(page, "Trabajo como empleado");
  await answer(page, "Más de 3 años");
  await answer(page, "Menos de 2 millones");
  await answer(page, "Yo");
  await answer(page, days);
  await answer(page, "Nunca");
  await answer(page, "Mi trabajo");
  await answer(page, "Hotel");
}

test("full scan reaches a word-only thermometer result", async ({ page }) => {
  await page.goto("/escaner");
  await completeScan(page);
  await expect(page).toHaveURL(/\/resultado/);
  await expect(page.getByText("Arraigo")).toBeVisible();
  await expect(page.getByText("Finanzas")).toBeVisible();
  await expect(page.getByText("Coherencia")).toBeVisible();
  await expect(page.getByText("Plan de viaje")).toBeVisible();
  const body = await page.locator("main").innerText();
  expect(body).not.toMatch(/%/);
  expect(body.toLowerCase()).not.toContain("aprobación");
  expect(body).toMatch(/Sólido|Mejorable|Revisar/);
});

test("a contradiction shows Dejarlo claro with the consul question and source", async ({ page }) => {
  await page.goto("/escaner");
  await answer(page, "Turismo");
  await answer(page, "Nunca");
  await answer(page, "Trabajo como empleado");
  await answer(page, "Más de 3 años");
  await answer(page, "Menos de 2 millones");
  await answer(page, "Yo");
  await answer(page, "45 días");
  await expect(page.getByRole("status")).toContainText("Esto no cuadra");
  await page.getByRole("button", { name: "Dejarlo claro" }).click();
  await expect(page.getByRole("status")).toContainText("¿Cómo cubres más de 30 días");
  await expect(page.getByRole("status")).toContainText("Fuente:");
});

test("reloading mid-scan resumes on the same card", async ({ page }) => {
  await page.goto("/escaner");
  await answer(page, "Turismo");
  await answer(page, "Nunca");
  await expect(page.getByRole("heading", { name: "¿A qué te dedicas hoy en Colombia?" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "¿A qué te dedicas hoy en Colombia?" })).toBeVisible();
});

test("the data-saving consent card uses clear copy and links to the privacy policy", async ({
  page,
}) => {
  await page.goto("/escaner");
  await answer(page, "Turismo");
  await expect(page.getByText("¿Quieres guardar tu avance en Vistoly?")).toBeVisible();
  await expect(
    page.getByText(
      "Si eliges guardar, autorizas a Vistoly a conservar tus respuestas según nuestra Política de privacidad para que no pierdas tu diagnóstico. Si no, todo se calcula aquí y no guardamos nada en nuestros servidores.",
    ),
  ).toBeVisible();
  const privacyLink = page.getByRole("link", { name: "Política de privacidad" });
  await expect(privacyLink).toBeVisible();
  await expect(privacyLink).toHaveAttribute("href", "/privacidad");
  await expect(privacyLink).toHaveAttribute("target", "_blank");
  await expect(privacyLink).toHaveAttribute("rel", "noopener noreferrer");
  await expect(page.getByRole("button", { name: "Sí, guardar mi avance" })).toBeVisible();
  await expect(page.getByRole("button", { name: "No, continuar sin guardar" })).toBeVisible();
  await expect(page.getByText("pasaporte")).toHaveCount(0);
});

test("without personal-data consent answers stay in the browser", async ({ page }) => {
  const answerPosts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/api/scan/answers")) {
      answerPosts.push(request.url());
    }
  });

  await page.goto("/escaner");
  await answer(page, "Turismo");
  const consentRequest = page.waitForRequest(
    (request) => request.method() === "POST" && request.url().includes("/api/consent"),
  );
  await page.getByRole("button", { name: "No, continuar sin guardar" }).click();
  expect((await consentRequest).postDataJSON()).toEqual({
    purpose: "datos_personales",
    textVersion: "2026-12-18.personal.v1",
    granted: false,
    channel: "web",
  });
  const draft = await page.evaluate(() => window.localStorage.getItem("vistoly.scan.v1"));
  expect(draft).toContain("turismo");
  expect(draft).toContain('"personalConsent":false');
  expect(draft).toContain('"sensitiveConsent":false');
  expect(answerPosts).toEqual([]);
});

test("accepting personal-data consent never marks sensitive-data consent", async ({ page }) => {
  await page.goto("/escaner");
  await answer(page, "Turismo");
  const consentRequest = page.waitForRequest(
    (request) => request.method() === "POST" && request.url().includes("/api/consent"),
  );
  await page.getByRole("button", { name: "Sí, guardar mi avance" }).click();
  expect((await consentRequest).postDataJSON()).toEqual({
    purpose: "datos_personales",
    textVersion: "2026-12-18.personal.v1",
    granted: true,
    channel: "web",
  });
  const draft = await page.evaluate(() => window.localStorage.getItem("vistoly.scan.v1"));
  expect(draft).toContain('"personalConsent":true');
  expect(draft).toContain('"sensitiveConsent":false');
});

test("scanner and result have no horizontal overflow", async ({ page }, testInfo) => {
  await page.goto("/escaner");
  const scanOverflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scanOverflow.scrollWidth).toBeLessThanOrEqual(scanOverflow.clientWidth);

  await answer(page, "Turismo");
  await expect(page.getByText("¿Quieres guardar tu avance en Vistoly?")).toBeVisible();
  const consentOverflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(consentOverflow.scrollWidth).toBeLessThanOrEqual(consentOverflow.clientWidth);

  await finishScan(page);
  await expect(page).toHaveURL(/\/resultado/);
  const resultOverflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(resultOverflow.scrollWidth).toBeLessThanOrEqual(resultOverflow.clientWidth);
  expect(["desktop", "mobile"]).toContain(testInfo.project.name);
});
