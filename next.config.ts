import type { NextConfig } from "next";
import { POSTHOG_REWRITES } from "./lib/analytics/rewrites";

const nextConfig: NextConfig = {
  images: { unoptimized: true },
  poweredByHeader: false,
  allowedDevOrigins: ["127.0.0.1"],
  skipTrailingSlashRedirect: true,
  serverExternalPackages: ["undici"],
  async rewrites() {
    return [...POSTHOG_REWRITES];
  },
};

export default nextConfig;
