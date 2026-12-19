"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  File as FileIcon,
  FileText,
  Info,
  KeyRound,
  Loader2,
  Lock,
  ShieldAlert,
  TimerOff,
  Unlock,
} from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { useToast } from "@/components/ToastProvider";
import { decryptBytes, getKeyStringFromHash, importEncryptionKey } from "@/lib/crypto";
import { formatBytes, formatExpiry, formatUtc } from "@/lib/format";
import type { PublicShareMeta } from "@/lib/types";

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

function fileKind(name: string): string {
  const parts = name.split(".");
  if (parts.length < 2) return "FILE";
  return (parts.pop() || "FILE").slice(0, 4).toUpperCase();
}

export default function ShareView({ initial }: { initial: PublicShareMeta }) {
  const { toast } = useToast();
  const unavailableAtStart = !initial.available;
  const [meta, setMeta] = useState<PublicShareMeta>(initial);
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [contentText, setContentText] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keyString, setKeyString] = useState<string | null>(null);
  const [keyChecked, setKeyChecked] = useState(false);
  const [textCopied, setTextCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoStarted = useRef(false);

  const isText = meta.type === "text";
  const missingKey = meta.encrypted && keyChecked && !keyString;
  const remaining = meta.maxDownloads !== null ? Math.max(0, meta.maxDownloads - meta.downloads) : null;
  const exhaustedNow = meta.maxDownloads !== null && remaining === 0;

  useEffect(() => {
    setKeyString(getKeyStringFromHash(window.location.hash));
    setKeyChecked(true);
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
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
          if (!k) {
            throw new Error("The decryption key is missing. Open the complete link — the part after # is required.");
          }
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
          setDownloaded(true);
          if (!isAuto) toast("Download started", "success");
        }

        setUnlocked(true);
        setMeta((prev) => ({ ...prev, downloads: prev.downloads + 1 }));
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
    if (meta.type !== "text" || unavailableAtStart || meta.hasPassword) return;
    if (meta.encrypted && !keyString) return;
    if (meta.maxDownloads !== null && meta.downloads >= meta.maxDownloads) return;
    autoStarted.current = true;
    void runLoad("", true);
  }, [meta, runLoad, keyChecked, keyString, unavailableAtStart]);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    await runLoad(password);
  }

  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setTextCopied(true);
      toast("Text copied", "success");
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setTextCopied(false), 2000);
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

  return (
    <div className="page">
      <SiteHeader />

      <main id="main" className="share-main">
        <div className="container">
          <div className="share-inner">
            {unavailableAtStart ? (
              <section className="share-card" aria-labelledby="share-title">
                <div className="state-block">
                  <span className="state-icon" aria-hidden="true">
                    <TimerOff size={22} strokeWidth={1.9} />
                  </span>
                  <h1 id="share-title">Link unavailable</h1>
                  <p>This share has expired or reached its download limit. Ask the sender for a fresh link.</p>
                  <Link className="btn btn-primary" href="/">
                    Create a new link
                  </Link>
                </div>
              </section>
            ) : (
              <article className="share-card" aria-labelledby="share-title">
                <div className="share-topline">
                  <span className="file-kind">
                    {isText ? "TEXT" : `FILE · ${fileKind(meta.filename)}`}
                  </span>
                  {meta.encrypted && (
                    <span className="tag tag-accent">
                      <Lock size={12} strokeWidth={2.2} />
                      Encrypted
                    </span>
                  )}
                  {meta.hasPassword && (
                    <span className="tag">
                      <KeyRound size={12} strokeWidth={2.2} />
                      Password
                    </span>
                  )}
                </div>

                <h1 id="share-title" className="share-title">
                  {isText ? "Shared note" : meta.filename}
                </h1>
                <p className="share-sub">
                  {isText ? `${formatBytes(meta.size)} of text` : formatBytes(meta.size)} · shared{" "}
                  {formatUtc(meta.createdAt)}
                </p>

                <dl className="facts facts-3">
                  <div>
                    <dt>Size</dt>
                    <dd>{formatBytes(meta.size)}</dd>
                  </div>
                  <div>
                    <dt>Expires</dt>
                    <dd>{formatExpiry(meta.expiresAt)}</dd>
                  </div>
                  <div>
                    <dt>{isText ? "Views left" : "Downloads left"}</dt>
                    <dd>{remaining === null ? "Unlimited" : remaining}</dd>
                  </div>
                </dl>

                <div className="share-body">
                  {missingKey ? (
                    <div className="state-block state-block-inline">
                      <span className="state-icon" aria-hidden="true">
                        <ShieldAlert size={22} strokeWidth={1.9} />
                      </span>
                      <h2>Decryption key missing</h2>
                      <p>
                        This link is end-to-end encrypted, but the key is not in the URL. Open the complete link —
                        including the part after <code>#</code>. Without it, the content cannot be recovered.
                      </p>
                    </div>
                  ) : (
                    <>
                      {meta.hasPassword && !unlocked && (
                        <form className="unlock-form" onSubmit={handleUnlock}>
                          <label className="field-label" htmlFor="unlock-password">
                            Password required
                          </label>
                          <div className="unlock-row">
                            <div className="password-wrap">
                              <input
                                id="unlock-password"
                                className="input"
                                type={passwordVisible ? "text" : "password"}
                                autoComplete="current-password"
                                placeholder="Enter password"
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                disabled={loading}
                              />
                              <button
                                type="button"
                                className="input-affix"
                                aria-label={passwordVisible ? "Hide password" : "Show password"}
                                onClick={() => setPasswordVisible((v) => !v)}
                              >
                                {passwordVisible ? <EyeOff size={16} strokeWidth={2} /> : <Eye size={16} strokeWidth={2} />}
                              </button>
                            </div>
                            <button
                              className="btn btn-primary"
                              type="submit"
                              disabled={loading || !password}
                            >
                              {loading ? (
                                <Loader2 className="spinner" size={16} strokeWidth={2.2} />
                              ) : (
                                <Unlock size={16} strokeWidth={2} />
                              )}
                              {isText ? "Unlock" : "Unlock & download"}
                            </button>
                          </div>
                        </form>
                      )}

                      {error && (
                        <div className="alert alert-error" role="alert">
                          <AlertCircle size={16} strokeWidth={2} />
                          <span>{error}</span>
                        </div>
                      )}

                      {isText ? (
                        <>
                          {loading && contentText === null && (
                            <div className="loading-block" role="status">
                              <Loader2 className="spinner" size={20} strokeWidth={2} />
                              <span>Decrypting text…</span>
                            </div>
                          )}

                          {contentText !== null && (
                            <>
                              <pre className="text-content">{contentText}</pre>
                              <div className="share-actions">
                                <button
                                  className="btn btn-secondary"
                                  type="button"
                                  onClick={() => copyText(contentText)}
                                >
                                  {textCopied ? (
                                    <Check size={16} strokeWidth={2.3} />
                                  ) : (
                                    <Copy size={16} strokeWidth={2} />
                                  )}
                                  {textCopied ? "Copied" : "Copy text"}
                                </button>
                                <button className="btn btn-quiet" type="button" onClick={downloadPlainText}>
                                  <Download size={16} strokeWidth={2} />
                                  Save as {meta.filename}
                                </button>
                              </div>
                            </>
                          )}

                          {contentText === null && !loading && !meta.hasPassword && (
                            <button
                              className="btn btn-primary"
                              type="button"
                              onClick={() => runLoad("")}
                            >
                              <FileText size={16} strokeWidth={2} />
                              Load text
                            </button>
                          )}
                        </>
                      ) : (
                        <div className="share-actions">
                          {(!meta.hasPassword || unlocked) && (
                            <button
                              className="btn btn-primary"
                              type="button"
                              disabled={loading || exhaustedNow}
                              onClick={() => runLoad(password)}
                            >
                              {loading ? (
                                <Loader2 className="spinner" size={16} strokeWidth={2.2} />
                              ) : (
                                <Download size={16} strokeWidth={2} />
                              )}
                              {loading
                                ? "Preparing…"
                                : exhaustedNow
                                  ? "Download limit reached"
                                  : downloaded
                                    ? "Download again"
                                    : meta.encrypted
                                      ? "Decrypt & download"
                                      : "Download file"}
                            </button>
                          )}
                          {downloaded && !exhaustedNow && (
                            <span className="inline-status">
                              <Check size={14} strokeWidth={2.4} />
                              Download started
                            </span>
                          )}
                        </div>
                      )}

                      {meta.encrypted && !missingKey && (
                        <div className="callout">
                          <Lock size={16} strokeWidth={2} />
                          <div>
                            <strong>End-to-end encrypted.</strong>
                            <span>
                              Decryption happens on this device. The key stays in the link fragment and is never
                              uploaded.
                            </span>
                          </div>
                        </div>
                      )}

                      {exhaustedNow && (unlocked || contentText !== null || downloaded) && (
                        <div className="callout callout-quiet">
                          <Info size={16} strokeWidth={2} />
                          <div>
                            <strong>Final {isText ? "view" : "download"} used.</strong>
                            <span>This link is now inactive; keep your copy safe.</span>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </article>
            )}

            <p className="share-footer-link">
              <Link href="/">
                <FileIcon size={14} strokeWidth={2} />
                Send your own file or note
              </Link>
            </p>
          </div>
        </div>
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span>Drift — open-source, self-hostable file transfer.</span>
          <a href="https://github.com/buttercode101/drift-send" target="_blank" rel="noreferrer">
            GitHub
          </a>
        </div>
      </footer>
    </div>
  );
}
