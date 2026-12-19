"use client";

import { ArrowUpRight } from "lucide-react";
import { Brand } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="container site-header-inner">
        <Brand />
        <div className="header-actions">
          <a
            className="header-link"
            href="https://github.com/buttercode101/drift-send"
            target="_blank"
            rel="noreferrer"
          >
            Source
            <ArrowUpRight size={14} strokeWidth={2} />
          </a>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
