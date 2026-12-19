import { NextRequest, NextResponse } from "next/server";
import { sanitizeContentType } from "@/lib/content";
import { verifyPassword } from "@/lib/password";
import { blobKey, isAvailable, readMeta, writeMeta } from "@/lib/shares";
import { getStorage } from "@/lib/storage";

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

  // Count the download before streaming.
  const updated = { ...meta, downloads: meta.downloads + 1 };
  await writeMeta(updated);

  const storage = getStorage();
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
