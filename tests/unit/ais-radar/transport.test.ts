import { describe, expect, it } from "vitest";
import { classifyAisHttpStatus, HttpAisTransport } from "@/lib/ais-radar/transport";
import { AisAuthError, AisRateLimitError, AisSessionExpiredError, AisTransientError } from "@/lib/ais-radar/types";

describe("AIS HTTP transport status checks", () => {
  it("throws typed errors for auth, rate limit, and transient statuses", () => {
    expect(() => classifyAisHttpStatus(401, null, "days")).toThrow(AisSessionExpiredError);
    expect(() => classifyAisHttpStatus(403, null, "days")).toThrow(AisSessionExpiredError);
    expect(() => classifyAisHttpStatus(302, "/es-co/niv/users/sign_in", "days")).toThrow(AisSessionExpiredError);
    expect(() => classifyAisHttpStatus(429, null, "days")).toThrow(AisRateLimitError);
    expect(() => classifyAisHttpStatus(503, null, "days")).toThrow(AisTransientError);
    expect(() => classifyAisHttpStatus(302, "/es-co/niv/users/sign_in", "login")).toThrow(AisAuthError);
  });

  it("does not parse an unauthorized days response as JSON", async () => {
    const transport = new HttpAisTransport(async () => new Response("nope", { status: 401 }));
    await expect(
      transport.getDays({ sessionCookie: "stale", scheduleId: "1", facilityId: 25 }),
    ).rejects.toBeInstanceOf(AisSessionExpiredError);
  });
});
