"use client";

import { useEffect } from "react";
import Link from "next/link";
import { RotateCcw, TriangleAlert } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="page">
      <SiteHeader />
      <main id="main" className="share-main">
        <div className="container">
          <div className="share-inner">
            <section className="share-card">
              <div className="state-block">
                <span className="state-icon" aria-hidden="true">
                  <TriangleAlert size={22} strokeWidth={1.9} />
                </span>
                <h1>Something went wrong</h1>
                <p>We couldn’t load this page. Your files are untouched — try again, or head back to the start.</p>
                <div className="state-actions">
                  <button className="btn btn-primary" type="button" onClick={reset}>
                    <RotateCcw size={16} strokeWidth={2} />
                    Try again
                  </button>
                  <Link className="btn btn-secondary" href="/">
                    Go to Drift
                  </Link>
                </div>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
