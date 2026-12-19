import { NextRequest, NextResponse } from "next/server";
import { pendingKey, readMeta } from "@/lib/shares";
import { getStorage } from "@/lib/storage";
import type { PendingUpload } from "@/lib/types";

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
  if (!rawPending) return NextResponse.json({ ok: true });

  let pending: PendingUpload;
  try {
    pending = JSON.parse(decoder.decode(rawPending)) as PendingUpload;
  } catch {
    await storage.delete(pendingKey(token));
    return NextResponse.json({ ok: true });
  }

  // Never cancel a share that already finished completing.
  if (!(await readMeta(pending.shareId))) {
    const blobs = await storage.list(`blobs/${pending.shareId}/`);
    await Promise.all(blobs.map((o) => storage.delete(o.key)));
  }
  await storage.delete(pendingKey(token));
  return NextResponse.json({ ok: true });
}
