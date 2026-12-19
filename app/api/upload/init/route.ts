import { NextRequest, NextResponse } from "next/server";
import { CHUNK_SIZE, MAX_CHUNKS, MAX_FILE_SIZE, parseExpiryMs, parseMaxDownloads, validatePassword } from "@/lib/config";
import { sanitizeContentType, sanitizeFilename } from "@/lib/content";
import { randomId, randomToken } from "@/lib/ids";
import { hashPassword } from "@/lib/password";
import { pendingKey } from "@/lib/shares";
import { getStorage } from "@/lib/storage";
import { ENCRYPTION_OVERHEAD, type PendingUpload } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const size = Number(body.size);
  if (!Number.isInteger(size) || size <= 0) {
    return NextResponse.json({ error: "A non-empty file is required." }, { status: 400 });
  }
  if (size > MAX_FILE_SIZE) {
    return NextResponse.json(
      { error: `File exceeds the ${Math.round(MAX_FILE_SIZE / 1024 / 1024)} MB limit.` },
      { status: 413 },
    );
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
  const chunkCount = Math.ceil(size / CHUNK_SIZE);
  if (chunkCount > MAX_CHUNKS) {
    return NextResponse.json({ error: "File has too many chunks." }, { status: 413 });
  }

  const shareId = randomId(10);
  const uploadToken = randomToken(24);
  const storedSize = size + (encrypted ? chunkCount * ENCRYPTION_OVERHEAD : 0);

  const pending: PendingUpload & { createdAt: number } = {
    shareId,
    type: "file",
    createdAt: Date.now(),
    expiresInMs: expiry.ms,
    maxDownloads: maxDownloads.max,
    passwordHash: password.value ? hashPassword(password.value) : null,
    encrypted,
    chunkSize: CHUNK_SIZE,
    chunkCount,
    size,
    storedSize,
    filename: sanitizeFilename(body.filename, "file"),
    contentType: sanitizeContentType(body.contentType),
  };

  await getStorage().put(pendingKey(uploadToken), new TextEncoder().encode(JSON.stringify(pending)));

  return NextResponse.json({
    shareId,
    uploadToken,
    chunkSize: CHUNK_SIZE,
    chunkCount,
    encrypted,
    overhead: encrypted ? ENCRYPTION_OVERHEAD : 0,
  });
}
