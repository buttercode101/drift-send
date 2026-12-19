import Link from "next/link";
import { FileQuestion } from "lucide-react";
import { Brand } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";

export default function NotFound() {
  return (
    <div className="page">
      <div className="topbar-wrap">
        <header className="topbar">
          <Brand />
          <span className="topbar-spacer" />
          <ThemeToggle />
        </header>
      </div>
      <main className="share-wrap">
        <section className="share-card">
          <div className="state-center">
            <div className="dropzone-icon">
              <FileQuestion />
            </div>
            <h2>Link not found</h2>
            <p>This share doesn’t exist, or it has already been deleted.</p>
            <Link className="btn btn-primary btn-sm" href="/">
              Send something
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
