import { headers } from "next/headers";
import { flagsFromHeader, serializeFlagsForScript } from "@/lib/analytics/flags";

export async function AnalyticsBoot() {
  const headerStore = await headers();
  const flags = flagsFromHeader(headerStore.get("x-vistoly-flags"));

  return (
    <script
      id="vistoly-flags"
      dangerouslySetInnerHTML={{
        __html: serializeFlagsForScript(flags),
      }}
    />
  );
}
