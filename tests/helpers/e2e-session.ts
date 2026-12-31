import type { Page } from "@playwright/test";

export async function grantPermanentE2eSession(page: Page, consented = false) {
  await page.context().addCookies([
    {
      name: "vistoly_e2e_account",
      value: "permanent",
      url: "http://127.0.0.1:3100",
    },
    {
      name: "vistoly_e2e_consent",
      value: consented ? "1" : "0",
      url: "http://127.0.0.1:3100",
    },
  ]);
}

export async function grantAnonymousE2eSession(page: Page, consented = false) {
  await page.context().addCookies([
    {
      name: "vistoly_e2e_account",
      value: "anonymous",
      url: "http://127.0.0.1:3100",
    },
    {
      name: "vistoly_e2e_consent",
      value: consented ? "1" : "0",
      url: "http://127.0.0.1:3100",
    },
  ]);
}
