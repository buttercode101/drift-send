import { NextRequest, NextResponse } from "next/server";
import { blobKey, pendingKey } from "@/lib/shares";
import { getStorage } from "@/lib/storage";
import { ENCRYPTION_OVERHEAD, type PendingUpload } from "@/lib/types";

export const runtime = "nodejs";

const decoder = new TextDecoder();

export async function PUT(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") ?? "";
  const indexRaw = req.nextUrl.searchParams.get("index") ?? "";
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
    return NextResponse.json({ error: "Invalid upload token." }, { status: 400 });
  }
  const index = Number(indexRaw);
  if (!Number.isInteger(index) || index < 0) {
    return NextResponse.json({ error: "Invalid chunk index." }, { status: 400 });
  }

  const storage = getStorage();
  const rawPending = await storage.get(pendingKey(token));
  if (!rawPending) {
    return NextResponse.json({ error: "Upload session not found." }, { status: 404 });
  }

  let pending: PendingUpload;
  try {
    pending = JSON.parse(decoder.decode(rawPending)) as PendingUpload;
  } catch {
    return NextResponse.json({ error: "Corrupt upload session." }, { status: 500 });
  }

  if (index >= pending.chunkCount) {
    return NextResponse.json({ error: "Chunk index out of range." }, { status: 400 });
  }

  const expectedPlain = index < pending.chunkCount - 1 ? pending.chunkSize : pending.size - index * pending.chunkSize;
  const expectedStored = pending.encrypted ? expectedPlain + ENCRYPTION_OVERHEAD : expectedPlain;

  const declaredLen = Number(req.headers.get("content-length") ?? "0");
  if (declaredLen > 0 && declaredLen !== expectedStored) {
    return NextResponse.json({ error: "Chunk length does not match upload manifest." }, { status: 400 });
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await req.arrayBuffer());
  } catch {
    return NextResponse.json({ error: "Could not read chunk." }, { status: 400 });
  }

  if (bytes.byteLength !== expectedStored) {
    return NextResponse.json({ error: "Chunk length does not match upload manifest." }, { status: 400 });
  }

  await storage.put(blobKey(pending.shareId, index), bytes);
  return NextResponse.json({ ok: true, index });
}
