"use client";

import { useEffect } from "react";
import Link from "next/link";
import { RotateCcw, TriangleAlert } from "lucide-react";
import { Brand } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="page">
      <div className="topbar-wrap">
        <header className="topbar">
          <Brand />
          <span className="topbar-spacer" />
          <ThemeToggle />
        </header>
      </div>
      <main id="main" className="share-wrap">
        <section className="share-card">
          <div className="state-center">
            <div className="dropzone-icon">
              <TriangleAlert />
            </div>
            <h1>Something went wrong</h1>
            <p>We couldn’t load this page. Your files are untouched — try again, or head back to the start.</p>
            <div className="state-actions">
              <button className="btn btn-primary btn-sm" type="button" onClick={reset}>
                <RotateCcw /> Try again
              </button>
              <Link className="btn btn-secondary btn-sm" href="/">
                Go to Drift
              </Link>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
