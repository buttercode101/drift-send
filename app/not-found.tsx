import Link from "next/link";
import { FileQuestion } from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";

export default function NotFound() {
  return (
    <div className="page">
      <SiteHeader />
      <main id="main" className="share-main">
        <div className="container">
          <div className="share-inner">
            <section className="share-card">
              <div className="state-block">
                <span className="state-icon" aria-hidden="true">
                  <FileQuestion size={22} strokeWidth={1.9} />
                </span>
                <h1>Page not found</h1>
                <p>This link doesn’t exist, or it has already expired and been deleted.</p>
                <Link className="btn btn-primary" href="/">
                  Go to Drift
                </Link>
              </div>
            </section>
          </div>
        </div>
      </main>
      <footer className="site-footer">
        <div className="container footer-inner">
          <span>Drift — open-source, self-hostable file transfer.</span>
          <a href="https://github.com/buttercode101/drift-send" target="_blank" rel="noreferrer">
            GitHub
          </a>
        </div>
      </footer>
    </div>
  );
}
