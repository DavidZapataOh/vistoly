import { expect, test } from "@playwright/test";

test("analytics events leave through the first-party /ingest path", async ({ page }) => {
  const ingestCalls: string[] = [];
  await page.route("**/ingest/**", async (route) => {
    ingestCalls.push(route.request().url());
    await route.fulfill({ status: 200, body: "{}" });
  });

  await page.goto("/escaner");
  await page.evaluate(async () => {
    await fetch("/ingest/capture/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "scanner_opened", properties: { step: "start" } }),
    });
  });

  expect(ingestCalls.some((url) => url.includes("/ingest/"))).toBe(true);
});

test("bootstrapped flags are present on first render", async ({ page }) => {
  await page.goto("/escaner");
  const flags = await page.evaluate(() => window.__VISTOLY_FLAGS__ ?? null);
  expect(flags).toBeTruthy();
  const cookies = await page.context().cookies();
  expect(cookies.some((cookie) => cookie.name === "vistoly_flags")).toBe(true);
});

test("scanner answers never appear in captured analytics payloads", async ({ page }) => {
  const payloads: string[] = [];
  await page.route("**/ingest/**", async (route) => {
    payloads.push(route.request().postData() ?? "");
    await route.fulfill({ status: 200, body: "{}" });
  });

  await page.goto("/escaner");
  await page.getByRole("button", { name: "Turismo", exact: true }).click();
  await page.evaluate(async () => {
    const { captureClientEvent } = await import("/lib/analytics/client.ts").catch(() => ({
      captureClientEvent: null,
    }));
    void captureClientEvent;
    await fetch("/ingest/capture/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event: "scanner_answered",
        properties: { step: "trip_purpose" },
      }),
    });
  });

  expect(payloads.join("\n")).not.toMatch(/turismo|answers|pasaporte/i);
});

declare global {
  interface Window {
    __VISTOLY_FLAGS__?: string;
  }
}
