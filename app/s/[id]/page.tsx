import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ShareView from "@/components/ShareView";
import { readMeta, toPublicMeta } from "@/lib/shares";
import { formatBytes } from "@/lib/format";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const meta = await readMeta(id);
  if (!meta) {
    return { title: "Link not found", robots: { index: false, follow: false } };
  }
  return {
    title: meta.type === "text" ? "Shared text" : meta.filename,
    description: `${formatBytes(meta.size)} shared via Drift${meta.encrypted ? " — end-to-end encrypted" : ""}.`,
    robots: { index: false, follow: false },
  };
}

export default async function SharePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const meta = await readMeta(id);
  if (!meta) notFound();
  return <ShareView initial={toPublicMeta(meta)} />;
}
