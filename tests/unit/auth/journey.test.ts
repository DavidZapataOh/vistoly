import { describe, expect, it } from "vitest";
import { canEnterPaidJourney, continuesPaidJourney, cuentaPathForJourney } from "@/lib/auth/journey";

describe("paid journey access", () => {
  it("treats expediente, passport, group, DS-160, practice, and checkout as the paid journey", () => {
    expect(continuesPaidJourney("/expediente")).toBe(true);
    expect(continuesPaidJourney("/expediente/revision")).toBe(true);
    expect(continuesPaidJourney("/pasaporte")).toBe(true);
    expect(continuesPaidJourney("/grupo")).toBe(true);
    expect(continuesPaidJourney("/ds160")).toBe(true);
    expect(continuesPaidJourney("/practica")).toBe(true);
    expect(continuesPaidJourney("/checkout")).toBe(true);
    expect(continuesPaidJourney("/radar")).toBe(true);
    expect(continuesPaidJourney("/resultado")).toBe(false);
    expect(continuesPaidJourney("/escaner")).toBe(false);
  });

  it("lets only a permanent consented account enter the next journey path", () => {
    const permanent = { sub: "user-1", is_anonymous: false };
    const anonymous = { sub: "anon-1", is_anonymous: true };
    expect(canEnterPaidJourney({ claims: permanent, consented: true, nextPath: "/expediente" })).toBe(true);
    expect(canEnterPaidJourney({ claims: anonymous, consented: true, nextPath: "/expediente" })).toBe(false);
    expect(canEnterPaidJourney({ claims: permanent, consented: false, nextPath: "/expediente" })).toBe(false);
    expect(canEnterPaidJourney({ claims: null, consented: true, nextPath: "/expediente" })).toBe(false);
  });

  it("sends unsigned visitors back to the account screen with the original next path", () => {
    expect(cuentaPathForJourney("/expediente")).toBe("/cuenta?next=%2Fexpediente");
  });
});
