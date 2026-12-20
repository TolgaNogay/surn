import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

export default function config(phase: string): NextConfig {
  const shared: NextConfig = {
    // Without this all 2,000+ icons would end up in the page.
    experimental: { optimizePackageImports: ["@dokedu/icons/react"] },
    turbopack: {
      rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
    },
  };
  // A static export cannot proxy, so only the dev server forwards the API.
  if (phase === PHASE_DEVELOPMENT_SERVER) {
    return {
      ...shared,
      rewrites: async () => [{ source: "/api/:path*", destination: "http://127.0.0.1:8000/api/:path*" }],
    };
  }
  return { ...shared, output: "export" };
}
