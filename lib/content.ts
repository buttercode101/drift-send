const DANGEROUS_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
  "text/xml",
  "application/xml",
  "application/javascript",
  "text/javascript",
]);

export function sanitizeContentType(input: unknown): string {
  if (typeof input !== "string") return "application/octet-stream";
  const ct = input.split(";")[0].trim().toLowerCase();
  if (!/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(ct)) return "application/octet-stream";
  if (DANGEROUS_TYPES.has(ct)) return "application/octet-stream";
  if (ct.length > 100) return "application/octet-stream";
  return ct;
}

export function sanitizeFilename(input: unknown, fallback = "file"): string {
  if (typeof input !== "string") return fallback;
  // Keep only the base name, strip control chars and path separators.
  const base = input.replace(/\\/g, "/").split("/").pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!cleaned || cleaned === "." || cleaned === "..") return fallback;
  return cleaned.slice(0, 200);
}
