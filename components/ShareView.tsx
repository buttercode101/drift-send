"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  Download,
  File as FileIcon,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  TimerOff,
  Unlock,
} from "lucide-react";
import { Brand } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useToast } from "@/components/ToastProvider";
import {
  decryptBytes,
  getKeyStringFromHash,
  importEncryptionKey,
} from "@/lib/crypto";
import { formatBytes, formatExpiry } from "@/lib/format";
import type { PublicShareMeta } from "@/lib/types";

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

export default function ShareView({ initial }: { initial: PublicShareMeta }) {
  const { toast } = useToast();
  const [meta, setMeta] = useState<PublicShareMeta>(initial);
  const [password, setPassword] = useState("");
  const [contentText, setContentText] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keyString, setKeyString] = useState<string | null>(null);
  const [keyChecked, setKeyChecked] = useState(false);
  const autoStarted = useRef(false);

  useEffect(() => {
    setKeyString(getKeyStringFromHash(window.location.hash));
    setKeyChecked(true);
  }, []);

  const runLoad = useCallback(
    async (pw: string, isAuto = false) => {
      if (loading) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/content/${meta.id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: meta.hasPassword ? pw : undefined }),
        });
        if (!res.ok) {
          let message = "Could not load this share.";
          try {
            const data = (await res.json()) as { error?: string };
            if (data.error) message = data.error;
          } catch {
            // Ignore parse errors.
          }
          throw new Error(message);
        }

        const stored: Uint8Array = new Uint8Array(await res.arrayBuffer());
        let plain: Uint8Array = stored;

        if (meta.encrypted) {
          const k = getKeyStringFromHash(window.location.hash);
          if (!k) throw new Error("The decryption key is missing. Open the complete link — the part after # is required.");
          let key: CryptoKey;
          try {
            key = await importEncryptionKey(k);
          } catch {
            throw new Error("The decryption key in this link is invalid.");
          }

          if (meta.type === "text") {
            plain = await decryptBytes(key, stored);
          } else {
            const storedChunkSize = meta.chunkSize + 28;
            const out = new Uint8Array(meta.size);
            let offset = 0;
            for (let i = 0; i < meta.chunkCount; i++) {
              const start = i * storedChunkSize;
              const end = i === meta.chunkCount - 1 ? stored.byteLength : start + storedChunkSize;
              const piece = await decryptBytes(key, stored.slice(start, end));
              if (offset + piece.byteLength > out.byteLength) throw new Error("Decrypted data is malformed.");
              out.set(piece, offset);
              offset += piece.byteLength;
            }
            if (offset !== out.byteLength) throw new Error("Decrypted data is incomplete.");
            plain = out;
          }
        }

        if (meta.type === "text") {
          setContentText(new TextDecoder().decode(plain));
        } else {
          const blob = new Blob([toArrayBuffer(plain)], { type: meta.contentType });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = meta.filename;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 30000);
          if (!isAuto) toast("Download started", "success");
        }

        setMeta((prev) => {
          const downloads = prev.downloads + 1;
          const exhausted = prev.maxDownloads !== null && downloads >= prev.maxDownloads;
          const expired = prev.expiresAt !== null && prev.expiresAt <= Date.now();
          return { ...prev, downloads, available: !exhausted && !expired };
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load this share.");
      } finally {
        setLoading(false);
      }
    },
    [loading, meta, toast],
  );

  useEffect(() => {
    if (autoStarted.current) return;
    if (!keyChecked) return;
    if (meta.type !== "text" || !meta.available || meta.hasPassword) return;
    if (meta.encrypted && !keyString) return;
    autoStarted.current = true;
    void runLoad("", true);
  }, [meta, runLoad, keyChecked, keyString]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await runLoad(password);
  }

  async function copyText(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast(label, "success");
    } catch {
      toast("Could not copy to clipboard", "error");
    }
  }

  function downloadPlainText() {
    if (contentText === null) return;
    const blob = new Blob([contentText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = meta.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  const missingKey = meta.encrypted && keyChecked && !keyString;
  const isText = meta.type === "text";
  const remaining = meta.maxDownloads !== null ? Math.max(0, meta.maxDownloads - meta.downloads) : null;

  return (
    <div className="page">
      <div className="topbar-wrap">
        <header className="topbar">
          <Brand />
          <span className="topbar-spacer" />
          <ThemeToggle />
        </header>
      </div>

      <main className="share-wrap">
        {!meta.available ? (
          <section className="share-card">
            <div className="state-center">
              <div className="dropzone-icon">
                <TimerOff />
              </div>
              <h2>This link is no longer available</h2>
              <p>
                It may have expired or reached its download limit. Ask the sender to create a new share.
              </p>
              <Link className="btn btn-primary btn-sm" href="/">
                <FileIcon /> Send a file
              </Link>
            </div>
          </section>
        ) : (
          <section className="share-card">
            <div className="share-head">
              <div className="share-icon">{isText ? <FileText /> : <FileIcon />}</div>
              <div style={{ minWidth: 0 }}>
                <h1 className="share-name">{isText ? "Shared text" : meta.filename}</h1>
                <div className="share-type">
                  {isText ? `${formatBytes(meta.size)} of text` : formatBytes(meta.size)} ·{" "}
                  {meta.encrypted ? "End-to-end encrypted" : "Stored securely"}
                </div>
              </div>
            </div>

            <div className="result-meta" style={{ marginTop: 0 }}>
              {meta.encrypted && (
                <span className="pill success">
                  <Lock /> End-to-end encrypted
                </span>
              )}
              {meta.hasPassword && (
                <span className="pill accent">
                  <KeyRound /> Password protected
                </span>
              )}
              <span className="pill">
                <Clock /> Expires {formatExpiry(meta.expiresAt)}
              </span>
            </div>

            <div className="share-meta">
              <div className="meta-box">
                <div className="meta-label">Size</div>
                <div className="meta-value">{formatBytes(meta.size)}</div>
              </div>
              <div className="meta-box">
                <div className="meta-label">Downloads left</div>
                <div className="meta-value">{remaining === null ? "Unlimited" : `${remaining} of ${meta.maxDownloads}`}</div>
              </div>
              <div className="meta-box">
                <div className="meta-label">Share ID</div>
                <div className="meta-value" style={{ fontFamily: "ui-monospace, monospace", fontSize: 12.5 }}>
                  {meta.id}
                </div>
              </div>
            </div>

            <div className="share-body">
              {missingKey && (
                <div className="alert alert-error" style={{ marginTop: 0 }}>
                  <ShieldAlert />
                  <span>
                    This share is end-to-end encrypted, but the decryption key is missing from the URL. Make sure you
                    copied the full link, including the part after <code>#</code>.
                  </span>
                </div>
              )}

              {meta.hasPassword && (
                <form onSubmit={handleSubmit} style={{ marginBottom: 14 }}>
                  <label className="field-label" htmlFor="unlock-password">
                    Password required
                  </label>
                  <div className="unlock-row">
                    <input
                      id="unlock-password"
                      className="input"
                      type="password"
                      autoComplete="current-password"
                      placeholder="Enter password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={loading}
                    />
                    <button
                      className="btn btn-primary btn-sm"
                      type="submit"
                      disabled={loading || !password || missingKey}
                      style={{ flex: "none", height: 42 }}
                    >
                      {loading ? <Loader2 className="spinner" /> : <Unlock />}
                      {isText ? "Unlock" : "Unlock & download"}
                    </button>
                  </div>
                </form>
              )}

              {error && (
                <div className="alert alert-error" style={{ marginTop: 0 }}>
                  <AlertCircle />
                  <span>{error}</span>
                </div>
              )}

              {isText ? (
                <>
                  {loading && contentText === null && (
                    <div className="state-center">
                      <Loader2 className="spinner" style={{ width: 26, height: 26, color: "var(--accent)" }} />
                      <p style={{ marginTop: 10 }}>Decrypting text…</p>
                    </div>
                  )}

                  {contentText !== null && (
                    <>
                      <pre className="text-content">{contentText}</pre>
                      <div className="share-actions">
                        <button
                          className="btn btn-secondary btn-sm"
                          type="button"
                          onClick={() => copyText(contentText, "Text copied to clipboard")}
                        >
                          <Copy /> Copy text
                        </button>
                        <button className="btn btn-ghost btn-sm" type="button" onClick={downloadPlainText}>
                          <Download /> Save as {meta.filename}
                        </button>
                        {meta.encrypted && (
                          <span className="pill success">
                            <Check /> Decrypted locally
                          </span>
                        )}
                      </div>
                    </>
                  )}

                  {contentText === null && !loading && !meta.hasPassword && (
                    <div className="share-actions">
                      <button
                        className="btn btn-primary"
                        type="button"
                        disabled={loading || missingKey}
                        onClick={() => runLoad("")}
                      >
                        {loading ? <Loader2 className="spinner" /> : <RefreshCw />}
                        Load text
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="share-actions">
                  {meta.hasPassword ? (
                    <span className="submit-note">Enter the password above to download this file.</span>
                  ) : (
                    <button
                      className="btn btn-primary"
                      type="button"
                      disabled={loading || missingKey}
                      onClick={() => runLoad("")}
                    >
                      {loading ? <Loader2 className="spinner" /> : <Download />}
                      {loading ? "Preparing…" : meta.encrypted ? "Decrypt & download" : "Download file"}
                    </button>
                  )}
                  {meta.encrypted && !missingKey && (
                    <span className="pill success" style={{ alignSelf: "center" }}>
                      <Lock /> Decrypted in your browser
                    </span>
                  )}
                </div>
              )}

              {meta.encrypted && !missingKey && (
                <div className="alert alert-info">
                  <Lock />
                  <span>
                    The decryption key stays in this browser and is never uploaded. Decryption happens on this device.
                  </span>
                </div>
              )}
            </div>
          </section>
        )}

        <p className="footer" style={{ paddingBottom: 0 }}>
          Want to send something yourself? <Link href="/">Open Drift</Link>
        </p>
      </main>
    </div>
  );
}
