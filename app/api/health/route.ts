import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET() {
  const configured =
    Boolean(process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET);
  return NextResponse.json({ ok: true, storage: configured ? "r2" : "local", time: Date.now() });
}
