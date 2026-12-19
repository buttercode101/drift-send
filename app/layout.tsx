import type { Metadata, Viewport } from "next";
import "@fontsource-variable/instrument-sans";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource/instrument-serif/400-italic.css";
import "./globals.css";
import { ToastProvider } from "@/components/ToastProvider";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Drift — encrypted file & text sharing",
    template: "%s · Drift",
  },
  description:
    "Send files and text with end-to-end encryption, passwords, download limits, and automatic expiry. No account, no tracking, no permanent copy.",
  applicationName: "Drift",
  openGraph: {
    title: "Drift — encrypted file & text sharing",
    description:
      "End-to-end encrypted file and text sharing with automatic expiry. Self-hostable, open source, no account required.",
    type: "website",
    url: siteUrl,
    siteName: "Drift",
  },
  twitter: {
    card: "summary",
    title: "Drift — encrypted file & text sharing",
    description:
      "End-to-end encrypted file and text sharing with automatic expiry. Self-hostable, open source, no account required.",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f4ef" },
    { media: "(prefers-color-scheme: dark)", color: "#0d0d0e" },
  ],
  width: "device-width",
  initialScale: 1,
};

const themeScript = `try{var t=localStorage.getItem("drift-theme");if(!t){t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"}document.documentElement.dataset.theme=t}catch(e){document.documentElement.dataset.theme="light"}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <div className="backdrop" aria-hidden="true" />
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
