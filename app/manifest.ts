import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Drift — encrypted file & text sharing",
    short_name: "Drift",
    description: "Send files and text with end-to-end encryption, passwords, download limits, and automatic expiry.",
    start_url: "/",
    display: "standalone",
    background_color: "#0d0d0e",
    theme_color: "#c2410c",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
