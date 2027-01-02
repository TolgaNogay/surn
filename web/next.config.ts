import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";
import { version } from "./package.json";

export default function config(phase: string): NextConfig {
  const shared: NextConfig = {
    env: { NEXT_PUBLIC_VERSION: version },
    // Without this all 2,000+ icons would end up in the page.
    experimental: { optimizePackageImports: ["@dokedu/icons/react"] },
    turbopack: {
      rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
    },
  };
  // A static export cannot proxy, so only the dev server forwards the API.
  if (phase === PHASE_DEVELOPMENT_SERVER) {
    const server = process.env.SURN_ADDR || "127.0.0.1:8000";
    return {
      ...shared,
      env: { ...shared.env, NEXT_PUBLIC_DEV_API_ORIGIN: `http://${server}` },
      headers: async () => [{
        source: "/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      }],
      rewrites: async () => [
        { source: "/settings/update/:release([a-f0-9]{18,256})", destination: "/settings/update/view" },
        { source: "/api/:path*", destination: `http://${server}/api/:path*` },
        { source: "/auth/:path*", destination: `http://${server}/auth/:path*` },
        { source: "/mcp", destination: `http://${server}/mcp` },
      ],
    };
  }
  return { ...shared, output: "export" };
}
