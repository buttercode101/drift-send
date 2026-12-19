import { NextRequest, NextResponse } from "next/server";
import { MAX_TEXT_SIZE, parseExpiryMs, parseMaxDownloads, validatePassword } from "@/lib/config";
import { sanitizeContentType, sanitizeFilename } from "@/lib/content";
import { randomId } from "@/lib/ids";
import { hashPassword } from "@/lib/password";
import { blobKey, writeMeta } from "@/lib/shares";
import { getStorage } from "@/lib/storage";
import { ENCRYPTION_OVERHEAD, type ShareMeta } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (body.type !== "text") {
    return NextResponse.json({ error: "Unsupported share type." }, { status: 400 });
  }

  const expiry = parseExpiryMs(body.expiry);
  if (!expiry.ok) return NextResponse.json({ error: "Invalid expiry option." }, { status: 400 });

  const maxDownloads = parseMaxDownloads(body.maxDownloads);
  if (!maxDownloads.ok) {
    return NextResponse.json({ error: "Max downloads must be between 1 and 1000." }, { status: 400 });
  }

  const password = validatePassword(body.password);
  if (!password.ok) return NextResponse.json({ error: password.error }, { status: 400 });

  const encrypted = body.encrypted === true;
  let bytes: Uint8Array;
  let plainSize: number;

  if (encrypted) {
    if (typeof body.data !== "string") {
      return NextResponse.json({ error: "Encrypted text payload is required." }, { status: 400 });
    }
    const buf = Buffer.from(body.data, "base64");
    if (buf.length < ENCRYPTION_OVERHEAD) {
      return NextResponse.json({ error: "Malformed encrypted payload." }, { status: 400 });
    }
    plainSize = Number(body.size);
    if (!Number.isInteger(plainSize) || plainSize < 0 || plainSize > MAX_TEXT_SIZE) {
      return NextResponse.json({ error: "Text exceeds the size limit." }, { status: 413 });
    }
    if (buf.length !== plainSize + ENCRYPTION_OVERHEAD) {
      return NextResponse.json({ error: "Encrypted payload size mismatch." }, { status: 400 });
    }
    bytes = new Uint8Array(buf);
  } else {
    if (typeof body.data !== "string") {
      return NextResponse.json({ error: "Text content is required." }, { status: 400 });
    }
    bytes = new TextEncoder().encode(body.data);
    plainSize = bytes.byteLength;
    if (plainSize > MAX_TEXT_SIZE) {
      return NextResponse.json({ error: "Text exceeds the size limit." }, { status: 413 });
    }
  }

  const id = randomId(10);
  await getStorage().put(blobKey(id, 0), bytes);

  const now = Date.now();
  const meta: ShareMeta = {
    id,
    type: "text",
    createdAt: now,
    expiresAt: expiry.ms !== null ? now + expiry.ms : null,
    maxDownloads: maxDownloads.max,
    downloads: 0,
    passwordHash: password.value ? hashPassword(password.value) : null,
    encrypted,
    storagePrefix: `blobs/${id}`,
    chunkSize: plainSize,
    chunkCount: 1,
    size: plainSize,
    storedSize: bytes.byteLength,
    filename: sanitizeFilename(body.filename, "message.txt"),
    contentType: encrypted
      ? "application/octet-stream"
      : sanitizeContentType(body.contentType ?? "text/plain; charset=utf-8"),
  };
  if (!encrypted) meta.contentType = "text/plain; charset=utf-8";

  await writeMeta(meta);

  return NextResponse.json({ id, expiresAt: meta.expiresAt, encrypted });
}
