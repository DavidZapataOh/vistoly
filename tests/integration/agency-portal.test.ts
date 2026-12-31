import { describe, expect, it, vi } from "vitest";
import { loadAgencyPortal, onboardAgency, updateAgencyProfile } from "@/lib/agencies/portal";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";

vi.mock("server-only", () => ({}));

const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

describe("agency portal", () => {
  it("rejects invalid onboarding and registers a valid agency", async () => {
    const memory = createMemoryAdmin({ profiles: [{ id: USER, email: "agencia@example.com" }] });
    const admin = asAdminClient(memory) as never;

    const empty = await loadAgencyPortal(admin, USER, "https://vistoly.test");
    expect(empty.ok).toBe(true);
    if (empty.ok) expect(empty.needsOnboarding).toBe(true);

    await expect(
      onboardAgency(admin, USER, "agencia@example.com", { name: "A", rntNumber: "1234" }),
    ).resolves.toMatchObject({ ok: false, status: 400 });
    await expect(
      onboardAgency(admin, USER, "agencia@example.com", { name: "Viajes Andes", rntNumber: "12" }),
    ).resolves.toMatchObject({ ok: false, status: 400 });
    await expect(
      onboardAgency(admin, USER, "agencia@example.com", {
        name: "Viajes Andes",
        rntNumber: "12345",
        brandAccentHex: "blue",
      }),
    ).resolves.toMatchObject({ ok: false, status: 400 });

    const created = await onboardAgency(admin, USER, "agencia@example.com", {
      name: "Viajes Andes",
      rntNumber: "12345",
      referralCode: "ANDES1",
      brandAccentHex: "#112233",
    });
    expect(created.ok).toBe(true);
    expect(memory.tables.agencies).toHaveLength(1);
    expect(memory.tables.agency_members[0]?.role).toBe("owner");

    const again = await onboardAgency(admin, USER, "agencia@example.com", {
      name: "Otra",
      rntNumber: "99999",
    });
    expect(again).toMatchObject({ ok: false, status: 409 });

    const updated = await updateAgencyProfile(admin, USER, { name: "Viajes Andes SAS", brandAccentHex: null });
    expect(updated.ok).toBe(true);
    expect(memory.tables.agencies[0]?.name).toBe("Viajes Andes SAS");

    const portal = await loadAgencyPortal(admin, USER, "https://vistoly.test");
    expect(portal.ok).toBe(true);
    if (portal.ok) expect(portal.needsOnboarding).toBeFalsy();
  });
});
