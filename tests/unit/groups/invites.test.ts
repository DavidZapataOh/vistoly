import { describe, expect, it } from "vitest";
import {
  adultPrivacyCopy,
  canAddMember,
  generateInviteToken,
  hashInviteToken,
  inviteExpiresAt,
  isInviteExpired,
  remainingCapacity,
} from "@/lib/groups/invites";
import { canReadTravelerAnswers } from "@/lib/expediente/access";

describe("family invite tokens and privacy", () => {
  it("hashes invite tokens with SHA-256 and never stores the raw token", () => {
    const token = generateInviteToken();
    const hash = hashInviteToken(token);
    expect(token).not.toEqual(hash);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hashInviteToken(token)).toBe(hash);
    expect(hashInviteToken(`${token}x`)).not.toBe(hash);
  });

  it("expires invites after seven days", () => {
    const now = new Date("2026-12-27T00:00:00.000Z");
    const expires = inviteExpiresAt(now);
    expect(expires.toISOString()).toBe("2027-01-03T00:00:00.000Z");
    expect(isInviteExpired(expires.toISOString(), new Date("2027-01-03T00:00:00.000Z"))).toBe(true);
    expect(isInviteExpired(expires.toISOString(), new Date("2027-01-02T23:59:59.000Z"))).toBe(false);
  });

  it("enforces the six-member cap", () => {
    expect(canAddMember(5)).toBe(true);
    expect(canAddMember(6)).toBe(false);
    expect(remainingCapacity(4)).toBe(2);
    expect(remainingCapacity(6)).toBe(0);
  });

  it("keeps adult companion answers private from the group owner", () => {
    expect(canReadTravelerAnswers({ role: "acompanante", is_minor: false })).toBe(false);
    expect(
      canReadTravelerAnswers(
        { role: "acompanante", is_minor: false },
        { travelerOwnerId: "companion", userId: "owner" },
      ),
    ).toBe(false);
    expect(
      canReadTravelerAnswers(
        { role: "acompanante", is_minor: false },
        { travelerOwnerId: "companion", userId: "companion" },
      ),
    ).toBe(true);
    expect(
      canReadTravelerAnswers(
        { role: "titular", is_minor: false },
        { travelerOwnerId: "owner", userId: "companion" },
      ),
    ).toBe(false);
    expect(
      canReadTravelerAnswers(
        { role: "acompanante", is_minor: true },
        { travelerOwnerId: "owner", userId: "companion" },
      ),
    ).toBe(false);
    expect(
      canReadTravelerAnswers(
        { role: "acompanante", is_minor: true },
        { travelerOwnerId: "owner", userId: "owner" },
      ),
    ).toBe(true);
    expect(canReadTravelerAnswers({ role: "acompanante", is_minor: true })).toBe(true);
    expect(adultPrivacyCopy()).toContain("porcentaje de avance");
  });
});
