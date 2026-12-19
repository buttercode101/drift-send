import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const ALPHABET_LEN = ALPHABET.length;

export function randomId(length = 10): string {
  // Rejection sampling for an unbiased base62 string.
  let out = "";
  while (out.length < length) {
    const bytes = randomBytes(length * 2);
    for (const b of bytes) {
      if (b < 248) {
        out += ALPHABET[b % ALPHABET_LEN];
        if (out.length === length) break;
      }
    }
  }
  return out;
}

export function randomToken(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}
