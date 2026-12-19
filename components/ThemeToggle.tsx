"use client";

import { Moon, Sun } from "lucide-react";

export function ThemeToggle() {
  function toggle() {
    const current = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("drift-theme", next);
    } catch {
      // Ignore storage failures.
    }
  }

  return (
    <button
      className="theme-toggle"
      onClick={toggle}
      aria-label="Toggle color theme"
      title="Toggle color theme"
      type="button"
    >
      <Sun className="icon-sun" size={16} strokeWidth={1.9} />
      <Moon className="icon-moon" size={16} strokeWidth={1.9} />
    </button>
  );
}
