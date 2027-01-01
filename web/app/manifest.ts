import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Surn",
    short_name: "Surn",
    description: "Deploy and manage your own server.",
    start_url: "/",
    display: "standalone",
    background_color: "#f8faf9",
    theme_color: "#102f2d",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" },
    ],
  };
}
