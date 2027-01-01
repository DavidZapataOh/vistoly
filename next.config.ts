import type { NextConfig } from "next";
import { POSTHOG_REWRITES } from "./lib/analytics/rewrites";

const nextConfig: NextConfig = {
  images: { unoptimized: true },
  poweredByHeader: false,
  allowedDevOrigins: ["127.0.0.1"],
  skipTrailingSlashRedirect: true,
  serverExternalPackages: ["undici"],
  async headers() {
    // The passport reader weighs 3 MB. A phone keeps it for a day, and checks for a new one while it uses the saved one.
    return [{ source: "/ocr/:path*", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=2592000" }] }];
  },
  async rewrites() {
    return [...POSTHOG_REWRITES];
  },
};

export default nextConfig;
