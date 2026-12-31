import { afterEach, describe, expect, it, vi } from "vitest";
import { emailBelongsToExistingUser } from "@/lib/auth/email-lookup";
import { clampDurationDays, durationContext, durationLabel, durationRangeId } from "@/lib/visa-engine/duration";
import { claimJobs, completeJob, enqueueJob } from "@/lib/jobs/queue";
import { hasSupabaseBrowserEnv } from "@/lib/supabase/env";
import { fetchPersonalConsentGranted, redirectIfPersonalConsentRequired } from "@/lib/scan/server-consent";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("duration helpers", () => {
  it("clamps invalid and out-of-range trip lengths", () => {
    expect(clampDurationDays("nope")).toBe(12);
    expect(clampDurationDays(0)).toBe(3);
    expect(clampDurationDays(400)).toBe(90);
    expect(clampDurationDays(10.4)).toBe(10);
  });

  it("labels ranges, warnings, and singular days", () => {
    expect(durationRangeId(6)).toBe("short");
    expect(durationRangeId(15)).toBe("standard");
    expect(durationRangeId(30)).toBe("medium");
    expect(durationRangeId(31)).toBe("long");
    expect(durationContext(7).warn).toBe(false);
    expect(durationContext(20).warn).toBe(true);
    expect(durationContext(40).text).toContain("arraigo");
    expect(durationLabel(1)).toBe("1 día");
    expect(durationLabel(2)).toBe("2 días");
  });
});

describe("email lookup", () => {
  it("returns false for a blank email and true when a profile already exists", async () => {
    const admin = {
      from: () => ({
        select: () => ({
          eq: () => ({
            limit: () => ({
              maybeSingle: async () => ({ data: { id: "user-1" } }),
            }),
          }),
        }),
      }),
    };
    await expect(emailBelongsToExistingUser(admin as never, "  ")).resolves.toBe(false);
    await expect(emailBelongsToExistingUser(admin as never, " Ana@Example.com ")).resolves.toBe(true);
  });

  it("falls back to the auth admin API and treats a failed lookup as unknown", async () => {
    const admin = {
      from: () => ({
        select: () => ({
          eq: () => ({
            limit: () => ({
              maybeSingle: async () => ({ data: null }),
            }),
          }),
        }),
      }),
    };
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ users: [{ email: "ana@example.com" }] }),
      }),
    );
    await expect(emailBelongsToExistingUser(admin as never, "ana@example.com")).resolves.toBe(true);

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await expect(emailBelongsToExistingUser(admin as never, "ana@example.com")).resolves.toBe(false);
  });
});

describe("background job queue", () => {
  it("returns null when insert fails and the job id when insert succeeds", async () => {
    const failed = {
      from: () => ({
        insert: () => ({
          select: () => ({
            single: async () => ({ data: null, error: { message: "nope" } }),
          }),
        }),
      }),
    };
    await expect(enqueueJob(failed as never, "sequences")).resolves.toBeNull();

    const ok = {
      from: () => ({
        insert: () => ({
          select: () => ({
            single: async () => ({ data: { id: "job-1" }, error: null }),
          }),
        }),
      }),
    };
    await expect(enqueueJob(ok as never, "sequences", { groupId: "g1" })).resolves.toBe("job-1");
  });

  it("throws when claim fails and marks a job dead after the last attempt", async () => {
    const claimAdmin = {
      rpc: vi.fn().mockResolvedValue({ data: null, error: { message: "claim failed" } }),
    };
    await expect(claimJobs(claimAdmin as never, "worker")).rejects.toThrow("claim failed");

    const updates: Array<Record<string, unknown>> = [];
    const completeAdmin = {
      from: () => ({
        update: (patch: Record<string, unknown>) => {
          updates.push(patch);
          return { eq: async () => ({ error: null }) };
        },
      }),
    };
    await completeJob(completeAdmin as never, "job-1", { ok: true });
    await completeJob(completeAdmin as never, "job-2", {
      ok: false,
      error: "boom",
      attempts: 3,
      maxAttempts: 3,
    });
    expect(updates[0]?.status).toBe("succeeded");
    expect(updates[1]?.status).toBe("dead");
  });
});

describe("browser env and scan consent helpers", () => {
  it("reports missing public Supabase env", () => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    expect(hasSupabaseBrowserEnv()).toBe(false);
    process.env.NEXT_PUBLIC_SUPABASE_URL = url;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = key;
  });

  it("reads personal consent and redirects only on consent_required", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ datos_personales: true }),
      }),
    );
    await expect(fetchPersonalConsentGranted()).resolves.toBe(true);

    const location = { href: "" };
    vi.stubGlobal("window", { location });
    const denied = new Response(JSON.stringify({ error: "consent_required" }), { status: 403 });
    await expect(redirectIfPersonalConsentRequired(denied, "/expediente")).resolves.toBe(true);
    expect(location.href).toContain("/cuenta?next=");

    const other = new Response(JSON.stringify({ error: "nope" }), { status: 403 });
    await expect(redirectIfPersonalConsentRequired(other, "/expediente")).resolves.toBe(false);
  });
});
