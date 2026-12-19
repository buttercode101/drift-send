export const SITE_NAME = process.env.NEXT_PUBLIC_SITE_NAME || "Drift";

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export const MAX_FILE_SIZE = intEnv("MAX_FILE_SIZE_BYTES", 512 * 1024 * 1024);
export const MAX_TEXT_SIZE = intEnv("MAX_TEXT_SIZE_BYTES", 1024 * 1024);
export const CHUNK_SIZE = 4 * 1024 * 1024;
export const MAX_CHUNKS = 4096;

export const EXPIRY_OPTIONS = [
  { value: "1h", label: "1 hour", ms: 60 * 60 * 1000 },
  { value: "24h", label: "24 hours", ms: 24 * 60 * 60 * 1000 },
  { value: "7d", label: "7 days", ms: 7 * 24 * 60 * 60 * 1000 },
  { value: "30d", label: "30 days", ms: 30 * 24 * 60 * 60 * 1000 },
  { value: "never", label: "Never", ms: null },
] as const;

export type ExpiryValue = (typeof EXPIRY_OPTIONS)[number]["value"];

export function parseExpiryMs(value: unknown): { ok: true; ms: number | null } | { ok: false } {
  if (typeof value !== "string") return { ok: false };
  const opt = EXPIRY_OPTIONS.find((o) => o.value === value);
  if (!opt) return { ok: false };
  return { ok: true, ms: opt.ms };
}

export function parseMaxDownloads(value: unknown): { ok: true; max: number | null } | { ok: false } {
  if (value === undefined || value === null || value === "" || value === "unlimited") {
    return { ok: true, max: null };
  }
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 1000) return { ok: false };
  return { ok: true, max: n };
}

export function validatePassword(password: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (password === undefined || password === null || password === "") {
    return { ok: true, value: null };
  }
  if (typeof password !== "string") return { ok: false, error: "Password must be a string." };
  if (password.length < 4) return { ok: false, error: "Password must be at least 4 characters." };
  if (password.length > 128) return { ok: false, error: "Password must be at most 128 characters." };
  return { ok: true, value: password };
}
