export type ShareType = "file" | "text";

export interface ShareMeta {
  id: string;
  type: ShareType;
  createdAt: number;
  expiresAt: number | null;
  maxDownloads: number | null;
  downloads: number;
  passwordHash: string | null;
  encrypted: boolean;
  storagePrefix: string;
  chunkSize: number;
  chunkCount: number;
  /** Plaintext size in bytes */
  size: number;
  /** Bytes stored on the backend (includes per-chunk AES-GCM overhead) */
  storedSize: number;
  filename: string;
  contentType: string;
}

export interface PendingUpload {
  shareId: string;
  type: "file";
  expiresInMs: number | null;
  maxDownloads: number | null;
  passwordHash: string | null;
  encrypted: boolean;
  chunkSize: number;
  chunkCount: number;
  size: number;
  storedSize: number;
  filename: string;
  contentType: string;
}

export interface PublicShareMeta {
  id: string;
  type: ShareType;
  filename: string;
  contentType: string;
  size: number;
  storedSize: number;
  createdAt: number;
  expiresAt: number | null;
  maxDownloads: number | null;
  downloads: number;
  hasPassword: boolean;
  encrypted: boolean;
  chunkSize: number;
  chunkCount: number;
  available: boolean;
}

export const ENCRYPTION_OVERHEAD = 28; // 12-byte IV + 16-byte GCM tag per chunk
