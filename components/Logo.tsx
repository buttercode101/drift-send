import Link from "next/link";

export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      style={{ flex: "none", display: "block" }}
    >
      <rect width="32" height="32" rx="9" fill="var(--accent)" />
      <path
        d="M10.5 21.5 21.5 10.5M13 10.5h8.5V19"
        stroke="var(--accent-ink)"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Brand() {
  return (
    <Link className="brand" href="/" aria-label="Drift home">
      <LogoMark />
      <span className="brand-name">Drift</span>
    </Link>
  );
}
