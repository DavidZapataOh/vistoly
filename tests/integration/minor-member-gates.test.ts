import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { addGroupMember } from "@/lib/expediente/service";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";

vi.mock("server-only", () => ({}));

const OWNER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

describe("minor member gates", () => {
  it("refuses an adult add, a missing guardian, and a minor guardian", async () => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    const memory = createMemoryAdmin({ profiles: [{ id: OWNER, email: "owner@example.com" }] });
    const admin = asAdminClient(memory) as never;

    const adult = await addGroupMember(admin, OWNER, "owner@example.com", { isMinor: false });
    expect(adult).toMatchObject({ ok: false, status: 400 });

    const missingGuardian = await addGroupMember(admin, OWNER, "owner@example.com", { isMinor: true });
    expect(missingGuardian).toMatchObject({ ok: false, status: 400 });

    const noConsent = await addGroupMember(admin, OWNER, "owner@example.com", {
      isMinor: true,
      guardianTravelerId: "dddddddd-dddd-dddd-dddd-dddddddddddd",
    });
    expect(noConsent).toMatchObject({ ok: false, status: 400 });
  });
});
