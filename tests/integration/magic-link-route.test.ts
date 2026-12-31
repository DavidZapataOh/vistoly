import { beforeEach, describe, expect, it, vi } from "vitest";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";

vi.mock("server-only", () => ({}));

const getClaims = vi.fn();
const updateUser = vi.fn();
const signInWithOtp = vi.fn();
const memoryRef: { current: ReturnType<typeof createMemoryAdmin> | null } = { current: null };

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getClaims, updateUser, signInWithOtp },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => asAdminClient(memoryRef.current!),
}));

vi.mock("@/lib/auth/email-lookup", () => ({
  emailBelongsToExistingUser: vi.fn(),
}));

const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

describe("POST /api/auth/magic-link", () => {
  beforeEach(() => {
    getClaims.mockReset();
    updateUser.mockReset();
    signInWithOtp.mockReset();
    memoryRef.current = createMemoryAdmin();
    getClaims.mockResolvedValue({
      data: { claims: { sub: USER, is_anonymous: true } },
      error: null,
    });
    updateUser.mockResolvedValue({ error: null });
    signInWithOtp.mockResolvedValue({ error: null });
  });

  it("links a new anonymous email without creating a second user", async () => {
    const lookup = await import("@/lib/auth/email-lookup");
    vi.mocked(lookup.emailBelongsToExistingUser).mockResolvedValue(false);
    const { POST } = await import("@/app/api/auth/magic-link/route");
    const response = await POST(
      new Request("http://localhost/api/auth/magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "nueva@correo.com",
          redirectTo: "http://localhost/auth/callback",
        }),
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "sent" });
    expect(updateUser).toHaveBeenCalledOnce();
    expect(signInWithOtp).not.toHaveBeenCalled();
  });

  it("sends a returning user an OTP without calling updateUser", async () => {
    const lookup = await import("@/lib/auth/email-lookup");
    vi.mocked(lookup.emailBelongsToExistingUser).mockResolvedValue(true);
    const { POST } = await import("@/app/api/auth/magic-link/route");
    const response = await POST(
      new Request("http://localhost/api/auth/magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "laura@correo.com",
          redirectTo: "http://localhost/auth/callback",
        }),
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ status: "sent" });
    expect(updateUser).not.toHaveBeenCalled();
    expect(signInWithOtp).toHaveBeenCalledWith({
      email: "laura@correo.com",
      options: { emailRedirectTo: "http://localhost/auth/callback", shouldCreateUser: false },
    });
  });

  it("returns the same generic body for new and returning emails", async () => {
    const lookup = await import("@/lib/auth/email-lookup");
    const { POST } = await import("@/app/api/auth/magic-link/route");
    vi.mocked(lookup.emailBelongsToExistingUser).mockResolvedValueOnce(false);
    const first = await POST(
      new Request("http://localhost/api/auth/magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "nueva@correo.com", redirectTo: "http://localhost/auth/callback" }),
      }),
    );
    vi.mocked(lookup.emailBelongsToExistingUser).mockResolvedValueOnce(true);
    const second = await POST(
      new Request("http://localhost/api/auth/magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "laura@correo.com", redirectTo: "http://localhost/auth/callback" }),
      }),
    );
    expect(await first.json()).toEqual(await second.json());
  });
});
