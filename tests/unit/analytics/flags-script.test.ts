import { describe, expect, it } from "vitest";
import { sanitizeFlags, serializeFlagsForScript } from "@/lib/analytics/flags";

describe("flag script serialization", () => {
  it("does not let a flag value break out of the script tag", () => {
    const html = serializeFlagsForScript(
      sanitizeFlags({
        checkout_sandbox: true,
        note: "</script><script>alert(1)</script>",
        break: "line\u2028&\u2029>",
      }),
    );
    expect(html).not.toContain("</script>");
    expect(html).not.toContain("<script");
    expect(html).toContain("\\u003c/script\\u003e\\u003cscript\\u003ealert(1)\\u003c/script\\u003e");
    expect(html).toContain("\\u0026");
    expect(html).toContain("\\u2028");
    expect(html).toContain("\\u2029");
  });

  it("keeps only flat string and boolean flags", () => {
    expect(
      sanitizeFlags({
        checkout_sandbox: false,
        label: "sandbox",
        nested: { steal: true },
        count: 2,
      }),
    ).toEqual({
      checkout_sandbox: false,
      label: "sandbox",
    });
  });
});
