import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { ToastProvider } from "@/components/ToastProvider";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Drift — send anything, in seconds",
    template: "%s · Drift",
  },
  description:
    "Share files and text with optional end-to-end encryption, automatic expiry, and download limits. No account needed, no tracking.",
  applicationName: "Drift",
  openGraph: {
    title: "Drift — send anything, in seconds",
    description:
      "End-to-end encrypted file and text sharing with automatic expiry. Self-hostable, open source, no sign-up.",
    type: "website",
    url: siteUrl,
  },
  twitter: {
    card: "summary",
    title: "Drift — send anything, in seconds",
    description:
      "End-to-end encrypted file and text sharing with automatic expiry. Self-hostable, open source, no sign-up.",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f5fb" },
    { media: "(prefers-color-scheme: dark)", color: "#080a12" },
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
        <div className="backdrop" aria-hidden="true">
          <div className="backdrop-grid" />
        </div>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
