import { NextRequest, NextResponse } from "next/server";
import { sanitizeContentType } from "@/lib/content";
import { verifyPassword } from "@/lib/password";
import { blobKey, claimKey, isAvailable, readMeta, writeMeta } from "@/lib/shares";
import { getStorage } from "@/lib/storage";
import type { ShareMeta } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const meta = await readMeta(id);
  if (!meta) return NextResponse.json({ error: "Share not found." }, { status: 404 });

  if (!isAvailable(meta)) {
    return NextResponse.json({ error: "This link has expired or reached its download limit." }, { status: 410 });
  }

  let body: { password?: unknown } = {};
  try {
    body = (await req.json()) as { password?: unknown };
  } catch {
    // Empty body is fine when no password is set.
  }

  if (meta.passwordHash) {
    const password = typeof body.password === "string" ? body.password : "";
    if (!verifyPassword(password, meta.passwordHash)) {
      return NextResponse.json({ error: "Incorrect password." }, { status: 403 });
    }
  }

  const storage = getStorage();

  // Claim a download slot before streaming. For capped shares, each slot is a
  // create-only object, so concurrent requests can never exceed the limit.
  let updated: ShareMeta;
  if (meta.maxDownloads !== null) {
    let claimedSlot = -1;
    for (let slot = 0; slot < meta.maxDownloads; slot++) {
      const claimed = await storage.putIfAbsent(claimKey(meta.id, slot), new Uint8Array([1]));
      if (claimed) {
        claimedSlot = slot;
        break;
      }
    }
    if (claimedSlot === -1) {
      return NextResponse.json({ error: "This link has reached its download limit." }, { status: 410 });
    }
    updated = { ...meta, downloads: Math.max(meta.downloads, claimedSlot + 1) };
  } else {
    updated = { ...meta, downloads: meta.downloads + 1 };
  }
  await writeMeta(updated);
  let index = 0;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        if (index >= meta.chunkCount) {
          controller.close();
          return;
        }
        const bytes = await storage.get(blobKey(meta.id, index));
        index++;
        if (!bytes) {
          controller.error(new Error("Stored chunk is missing."));
          return;
        }
        controller.enqueue(bytes);
      } catch (err) {
        controller.error(err);
      }
    },
  });

  const safeType = sanitizeContentType(meta.contentType);
  const asciiName = meta.filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": safeType,
      "Content-Length": String(meta.storedSize),
      "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(meta.filename)}`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
