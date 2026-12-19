import { NextRequest, NextResponse } from "next/server";
import { readMeta, toPublicMeta } from "@/lib/shares";

export const runtime = "nodejs";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const meta = await readMeta(id);
  if (!meta) return NextResponse.json({ error: "Share not found." }, { status: 404 });
  return NextResponse.json(toPublicMeta(meta), {
    headers: { "Cache-Control": "no-store" },
  });
}
