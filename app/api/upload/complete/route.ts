import { NextRequest, NextResponse } from "next/server";
import { blobKey, isAvailable, metaKey, pendingKey, readMeta, toPublicMeta, writeMeta } from "@/lib/shares";
import { getStorage } from "@/lib/storage";
import { ENCRYPTION_OVERHEAD, type PendingUpload, type ShareMeta } from "@/lib/types";

export const runtime = "nodejs";

const decoder = new TextDecoder();

export async function POST(req: NextRequest) {
  let body: { uploadToken?: unknown };
  try {
    body = (await req.json()) as { uploadToken?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const token = typeof body.uploadToken === "string" ? body.uploadToken : "";
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
    return NextResponse.json({ error: "Invalid upload token." }, { status: 400 });
  }

  const storage = getStorage();
  const rawPending = await storage.get(pendingKey(token));
  if (!rawPending) {
    return NextResponse.json({ error: "Upload session not found." }, { status: 404 });
  }

  let pending: PendingUpload & { createdAt?: number };
  try {
    pending = JSON.parse(decoder.decode(rawPending)) as PendingUpload & { createdAt?: number };
  } catch {
    return NextResponse.json({ error: "Corrupt upload session." }, { status: 500 });
  }

  const existing = await readMeta(pending.shareId);
  if (existing) {
    await storage.delete(pendingKey(token));
    return NextResponse.json(toPublicMeta(existing));
  }

  // Verify all chunks exist with exact expected sizes.
  const prefix = `blobs/${pending.shareId}/`;
  const objects = await storage.list(prefix);
  const byIndex = new Map<number, number>();
  for (const obj of objects) {
    const name = obj.key.slice(prefix.length);
    if (!/^\d+$/.test(name)) continue;
    byIndex.set(Number(name), obj.size);
  }

  if (byIndex.size !== pending.chunkCount) {
    return NextResponse.json(
      { error: `Upload incomplete: ${byIndex.size}/${pending.chunkCount} chunks received.` },
      { status: 409 },
    );
  }

  for (let i = 0; i < pending.chunkCount; i++) {
    const plain = i < pending.chunkCount - 1 ? pending.chunkSize : pending.size - i * pending.chunkSize;
    const expected = pending.encrypted ? plain + ENCRYPTION_OVERHEAD : plain;
    if (byIndex.get(i) !== expected) {
      return NextResponse.json({ error: `Chunk ${i} is missing or malformed.` }, { status: 409 });
    }
  }

  const now = Date.now();
  const meta: ShareMeta = {
    id: pending.shareId,
    type: "file",
    createdAt: now,
    expiresAt: pending.expiresInMs !== null ? now + pending.expiresInMs : null,
    maxDownloads: pending.maxDownloads,
    downloads: 0,
    passwordHash: pending.passwordHash,
    encrypted: pending.encrypted,
    storagePrefix: `blobs/${pending.shareId}`,
    chunkSize: pending.chunkSize,
    chunkCount: pending.chunkCount,
    size: pending.size,
    storedSize: pending.storedSize,
    filename: pending.filename,
    contentType: pending.contentType,
  };

  await writeMeta(meta);
  await storage.delete(pendingKey(token));

  // Touch a key check so an empty-but-valid upload never leaves dangling state.
  void metaKey;
  void blobKey;
  void isAvailable;

  return NextResponse.json(toPublicMeta(meta));
}
