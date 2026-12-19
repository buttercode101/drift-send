import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Drift — send anything, in seconds",
    short_name: "Drift",
    description: "End-to-end encrypted file and text sharing with automatic expiry.",
    start_url: "/",
    display: "standalone",
    background_color: "#080a12",
    theme_color: "#5b4bff",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
