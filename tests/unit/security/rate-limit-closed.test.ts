import { describe, expect, it, vi } from "vitest";
import { consumeRateLimit } from "@/lib/security/rate-limit";

describe("rate limiter fail-closed", () => {
  it("denies the request when the limiter RPC is missing", async () => {
    const admin = {
      rpc: vi.fn().mockResolvedValue({
        data: null,
        error: { message: "Could not find the function consume_rate_limit" },
      }),
    };
    await expect(consumeRateLimit(admin as never, "checkout:user", 8, 60)).resolves.toBe(false);
  });

  it("denies the request when the limiter RPC errors", async () => {
    const admin = {
      rpc: vi.fn().mockResolvedValue({ data: null, error: { message: "timeout" } }),
    };
    await expect(consumeRateLimit(admin as never, "checkout:user", 8, 60)).resolves.toBe(false);
  });
});
