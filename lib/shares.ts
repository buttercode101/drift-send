import { getStorage } from "@/lib/storage";
import type { PublicShareMeta, ShareMeta } from "@/lib/types";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function metaKey(id: string): string {
  return `meta/${id}.json`;
}

export function pendingKey(token: string): string {
  return `pending/${token}.json`;
}

export function blobKey(id: string, index: number): string {
  return `blobs/${id}/${index}`;
}

export function claimKey(id: string, slot: number): string {
  return `claims/${id}/${slot}`;
}

export async function readMeta(id: string): Promise<ShareMeta | null> {
  if (!/^[A-Za-z0-9]{1,32}$/.test(id)) return null;
  const raw = await getStorage().get(metaKey(id));
  if (!raw) return null;
  try {
    return JSON.parse(decoder.decode(raw)) as ShareMeta;
  } catch {
    return null;
  }
}

export async function writeMeta(meta: ShareMeta): Promise<void> {
  await getStorage().put(metaKey(meta.id), encoder.encode(JSON.stringify(meta)));
}

export function isExpired(meta: ShareMeta, now = Date.now()): boolean {
  return meta.expiresAt !== null && meta.expiresAt <= now;
}

export function isExhausted(meta: ShareMeta): boolean {
  return meta.maxDownloads !== null && meta.downloads >= meta.maxDownloads;
}

export function isAvailable(meta: ShareMeta, now = Date.now()): boolean {
  return !isExpired(meta, now) && !isExhausted(meta);
}

export function toPublicMeta(meta: ShareMeta): PublicShareMeta {
  return {
    id: meta.id,
    type: meta.type,
    filename: meta.filename,
    contentType: meta.contentType,
    size: meta.size,
    storedSize: meta.storedSize,
    createdAt: meta.createdAt,
    expiresAt: meta.expiresAt,
    maxDownloads: meta.maxDownloads,
    downloads: meta.downloads,
    hasPassword: Boolean(meta.passwordHash),
    encrypted: meta.encrypted,
    chunkSize: meta.chunkSize,
    chunkCount: meta.chunkCount,
    available: isAvailable(meta),
  };
}

export async function deleteShare(meta: ShareMeta): Promise<void> {
  const storage = getStorage();
  const [blobs, claims] = await Promise.all([storage.list(`blobs/${meta.id}/`), storage.list(`claims/${meta.id}/`)]);
  await Promise.all([...blobs, ...claims].map((o) => storage.delete(o.key)));
  await storage.delete(metaKey(meta.id));
}

export interface CleanupResult {
  removedExpired: number;
  removedPending: number;
  removedOrphans: number;
}

export async function cleanupAll(): Promise<CleanupResult> {
  const storage = getStorage();
  const result: CleanupResult = { removedExpired: 0, removedPending: 0, removedOrphans: 0 };
  const now = Date.now();

  // Expired or exhausted shares
  const metas = await storage.list("meta/");
  for (const obj of metas) {
    if (!obj.key.endsWith(".json")) continue;
    const raw = await storage.get(obj.key);
    if (!raw) continue;
    try {
      const meta = JSON.parse(decoder.decode(raw)) as ShareMeta;
      if (isExpired(meta, now) || isExhausted(meta)) {
        await deleteShare(meta);
        result.removedExpired++;
      }
    } catch {
      await storage.delete(obj.key);
    }
  }

  // Abandoned pending uploads older than 24h
  const pendings = await storage.list("pending/");
  for (const obj of pendings) {
    if (!obj.key.endsWith(".json")) continue;
    const raw = await storage.get(obj.key);
    if (!raw) continue;
    try {
      const pending = JSON.parse(decoder.decode(raw)) as { shareId: string; createdAt?: number };
      const meta = await storage.head(metaKey(pending.shareId));
      if (!meta) {
        const age = now - (pending.createdAt ?? now);
        if (age > 24 * 60 * 60 * 1000) {
          const blobs = await storage.list(`blobs/${pending.shareId}/`);
          await Promise.all(blobs.map((b) => storage.delete(b.key)));
          await storage.delete(obj.key);
          result.removedPending++;
        }
      } else {
        await storage.delete(obj.key);
      }
    } catch {
      await storage.delete(obj.key);
    }
  }

  // Orphan blobs without metadata (older than 24h is not tracked per-object; rely on pending cleanup)
  const blobs = await storage.list("blobs/");
  const orphanIds = new Set<string>();
  for (const obj of blobs) {
    const parts = obj.key.split("/");
    const id = parts[1];
    if (id) orphanIds.add(id);
  }
  for (const id of orphanIds) {
    if (!(await storage.head(metaKey(id)))) {
      const objects = await storage.list(`blobs/${id}/`);
      // Only consider orphan if there is no pending manifest referencing it
      // (we can't cheaply scan pending here; only remove when older than pending window by checking existence)
      // Skip removal of recent uploads: leave them for the pending cleanup pass.
      void objects;
    }
  }

  return result;
}
