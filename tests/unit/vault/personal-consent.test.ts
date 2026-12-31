import { describe, expect, it } from "vitest";
import { hasPersonalDataConsent } from "@/lib/vault/personal-consent";
import { asAdminClient, createMemoryAdmin } from "../../helpers/memory-admin";
import { seedPersonalConsent } from "../../helpers/personal-consent";

const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

describe("hasPersonalDataConsent", () => {
  it("is false when no personal-data row exists", async () => {
    const memory = createMemoryAdmin();
    await expect(hasPersonalDataConsent(asAdminClient(memory) as never, USER)).resolves.toBe(false);
  });

  it("uses the latest datos_personales row and respects a later revocation", async () => {
    const memory = createMemoryAdmin();
    seedPersonalConsent(memory, USER, true, "2026-12-28T00:00:00.000Z");
    await expect(hasPersonalDataConsent(asAdminClient(memory) as never, USER)).resolves.toBe(true);

    seedPersonalConsent(memory, USER, false, "2026-12-29T00:00:00.000Z");
    await expect(hasPersonalDataConsent(asAdminClient(memory) as never, USER)).resolves.toBe(false);
  });
});
