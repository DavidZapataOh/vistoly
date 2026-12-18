import { describe, expect, it } from "vitest";
import { canContact, nextSendSlot } from "@/lib/messaging/schedule";

function bogota(isoLocal: string): Date {
  return new Date(`${isoLocal}-05:00`);
}

const base = {
  channel: "email" as const,
  hasMarketingConsent: true,
  isUnsubscribed: false,
  recentMessages: [],
};

describe("Ley 2300 schedule", () => {
  it("allows weekday contact inside 07:00-19:00 Bogota", () => {
    const now = bogota("2026-12-14T10:00:00");
    expect(canContact({ ...base, now, category: "marketing" })).toEqual({ allowed: true });
    expect(nextSendSlot(now, "marketing").toISOString()).toBe(now.toISOString());
  });

  it("moves weekday contact before 07:00 to 07:00 the same day", () => {
    const now = bogota("2026-12-14T06:30:00");
    const decision = canContact({ ...base, now, category: "transactional" });
    expect(decision.allowed).toBe(false);
    if (decision.allowed || decision.reason !== "outside_ley_2300_window") throw new Error("expected window block");
    expect(decision.nextSlot.toISOString()).toBe(bogota("2026-12-14T07:00:00").toISOString());
  });

  it("moves weekday contact at 19:00 to the next allowed slot", () => {
    const now = bogota("2026-12-14T19:00:00");
    const next = nextSendSlot(now, "marketing");
    expect(next.toISOString()).toBe(bogota("2026-12-15T07:00:00").toISOString());
  });

  it("allows Saturday only between 08:00 and 15:00", () => {
    expect(canContact({ ...base, now: bogota("2026-12-19T08:00:00"), category: "marketing" })).toEqual({
      allowed: true,
    });
    const late = canContact({ ...base, now: bogota("2026-12-19T15:00:00"), category: "marketing" });
    expect(late.allowed).toBe(false);
    if (late.allowed || late.reason !== "outside_ley_2300_window") throw new Error("expected window block");
    expect(late.nextSlot.toISOString()).toBe(bogota("2026-12-21T07:00:00").toISOString());
  });

  it("never sends on Sunday and moves to Monday 07:00", () => {
    const now = bogota("2026-12-20T11:00:00");
    const decision = canContact({ ...base, now, category: "marketing" });
    expect(decision).toMatchObject({ allowed: false, reason: "outside_ley_2300_window" });
    expect(nextSendSlot(now, "marketing").toISOString()).toBe(bogota("2026-12-21T07:00:00").toISOString());
  });

  it("never sends on a Colombian statutory holiday", () => {
    const now = bogota("2026-12-25T10:00:00");
    const decision = canContact({ ...base, now, category: "transactional" });
    expect(decision.allowed).toBe(false);
    expect(nextSendSlot(now, "transactional").toISOString()).toBe(bogota("2026-12-26T08:00:00").toISOString());
  });

  it("blocks a second marketing message on the same Bogota calendar day", () => {
    const now = bogota("2026-12-16T11:00:00");
    const decision = canContact({
      ...base,
      now,
      category: "marketing",
      recentMessages: [{ category: "marketing", channel: "email", sentAt: bogota("2026-12-16T08:15:00") }],
    });
    expect(decision).toEqual({ allowed: false, reason: "daily_limit" });
  });

  it("blocks a second marketing channel inside a rolling 7-day window", () => {
    const now = bogota("2026-12-16T11:00:00");
    const decision = canContact({
      ...base,
      now,
      category: "marketing",
      channel: "whatsapp",
      recentMessages: [{ category: "marketing", channel: "email", sentAt: bogota("2026-12-14T09:00:00") }],
    });
    expect(decision).toEqual({ allowed: false, reason: "weekly_channel_limit" });
  });

  it("blocks marketing without consent", () => {
    const decision = canContact({
      ...base,
      now: bogota("2026-12-16T11:00:00"),
      category: "marketing",
      hasMarketingConsent: false,
    });
    expect(decision).toEqual({ allowed: false, reason: "no_consent" });
  });

  it("blocks marketing after unsubscribe", () => {
    const decision = canContact({
      ...base,
      now: bogota("2026-12-16T11:00:00"),
      category: "marketing",
      isUnsubscribed: true,
    });
    expect(decision).toEqual({ allowed: false, reason: "unsubscribed" });
  });
});
