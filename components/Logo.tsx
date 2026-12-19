import Link from "next/link";
import { Send } from "lucide-react";

export function Logo() {
  return (
    <span
      aria-hidden="true"
      style={{
        width: 34,
        height: 34,
        borderRadius: 11,
        background: "linear-gradient(135deg, var(--accent), var(--accent-2))",
        display: "grid",
        placeItems: "center",
        color: "#fff",
        boxShadow: "0 6px 16px color-mix(in srgb, var(--accent) 35%, transparent)",
        flex: "none",
      }}
    >
      <Send size={17} strokeWidth={2.4} />
    </span>
  );
}

export function Brand() {
  return (
    <Link className="brand" href="/" aria-label="Drift home">
      <Logo />
      <span>Drift</span>
      <span className="brand-badge">open source</span>
    </Link>
  );
}
