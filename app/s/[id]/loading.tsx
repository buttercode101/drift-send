import { SiteHeader } from "@/components/SiteHeader";

export default function Loading() {
  return (
    <div className="page">
      <SiteHeader />
      <main id="main" className="share-main">
        <div className="container">
          <div className="share-inner">
            <section className="share-card" aria-busy="true" aria-label="Loading share">
              <div className="skeleton skeleton-line skeleton-short" />
              <div className="skeleton skeleton-title" />
              <div className="skeleton skeleton-line skeleton-medium" />
              <div className="skeleton-facts">
                <div className="skeleton skeleton-fact" />
                <div className="skeleton skeleton-fact" />
                <div className="skeleton skeleton-fact" />
              </div>
              <div className="skeleton skeleton-block" />
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
