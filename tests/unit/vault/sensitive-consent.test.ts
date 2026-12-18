import { describe, expect, it } from "vitest";
import { SENSITIVE_DATA_TEXT_VERSION } from "@/lib/vault/consent";
import {
  hasCurrentSensitiveConsent,
  hasMinorRepresentationConsent,
} from "@/lib/vault/sensitive-consent";

type ConsentRow = {
  granted: boolean;
  text_version?: string;
  traveler_id?: string | null;
};

function adminWithLatest(row: ConsentRow | null, error: { message: string } | null = null) {
  const builder = {
    select() {
      return builder;
    },
    eq() {
      return builder;
    },
    order() {
      return builder;
    },
    limit() {
      return builder;
    },
    async maybeSingle() {
      return { data: row, error };
    },
  };

  return {
    from() {
      return builder;
    },
  } as never;
}

describe("sensitive consent helpers", () => {
  it("returns true only for a current granted datos_sensibles row", async () => {
    const admin = adminWithLatest({
      granted: true,
      text_version: SENSITIVE_DATA_TEXT_VERSION,
    });
    await expect(hasCurrentSensitiveConsent(admin, "subject-1")).resolves.toBe(true);
  });

  it("returns false when sensitive consent is missing, revoked, or stale", async () => {
    await expect(hasCurrentSensitiveConsent(adminWithLatest(null), "subject-1")).resolves.toBe(false);
    await expect(
      hasCurrentSensitiveConsent(
        adminWithLatest({ granted: false, text_version: SENSITIVE_DATA_TEXT_VERSION }),
        "subject-1",
      ),
    ).resolves.toBe(false);
    await expect(
      hasCurrentSensitiveConsent(
        adminWithLatest({ granted: true, text_version: "2020-01-01.sensitive.v0" }),
        "subject-1",
      ),
    ).resolves.toBe(false);
  });

  it("does not treat a personal-data grant as sensitive consent", async () => {
    const admin = adminWithLatest(null);
    await expect(hasCurrentSensitiveConsent(admin, "subject-1")).resolves.toBe(false);
  });

  it("accepts an active menor_representado grant for the named minor", async () => {
    const admin = adminWithLatest({
      granted: true,
      traveler_id: "minor-1",
    });
    await expect(hasMinorRepresentationConsent(admin, "guardian-1", "minor-1")).resolves.toBe(true);
  });

  it("rejects guardian consent for a different traveler or a revoked grant", async () => {
    await expect(
      hasMinorRepresentationConsent(
        adminWithLatest({ granted: true, traveler_id: "minor-2" }),
        "guardian-1",
        "minor-1",
      ),
    ).resolves.toBe(false);
    await expect(
      hasMinorRepresentationConsent(
        adminWithLatest({ granted: false, traveler_id: "minor-1" }),
        "guardian-1",
        "minor-1",
      ),
    ).resolves.toBe(false);
  });
});
