import { cookies } from "next/headers";
import { FLAGS_COOKIE } from "@/lib/analytics/flags";

export async function AnalyticsBoot() {
  const store = await cookies();
  const raw = store.get(FLAGS_COOKIE)?.value;
  let flags = { checkout_sandbox: true } as Record<string, string | boolean>;
  if (raw) {
    try {
      flags = JSON.parse(decodeURIComponent(raw)) as Record<string, string | boolean>;
    } catch {
      flags = { checkout_sandbox: true };
    }
  }

  return (
    <script
      id="vistoly-flags"
      dangerouslySetInnerHTML={{
        __html: `window.__VISTOLY_FLAGS__=${JSON.stringify(flags)};`,
      }}
    />
  );
}
