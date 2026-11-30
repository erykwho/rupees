import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["unpdf"],
  experimental: {
    staleTimes: {
      dynamic: 30,
    },
    // Prevent stale CSS output when Vercel restores .next/cache across deploys
    // (upstream race between Turbopack persistent build cache and CSS loaders: vercel/next.js#100326).
    turbopackFileSystemCacheForBuild: false,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
      },
    },
  },
};

export default nextConfig;
