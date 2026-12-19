"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Check,
  Clock,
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
  RefreshCw,
  ShieldAlert,
  TimerOff,
  Unlock,
} from "lucide-react";
import { Brand } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useToast } from "@/components/ToastProvider";
import { decryptBytes, getKeyStringFromHash, importEncryptionKey } from "@/lib/crypto";
import { formatBytes, formatExpiry } from "@/lib/format";
import type { PublicShareMeta } from "@/lib/types";

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await runLoad(password);
  }

  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setTextCopied(true);
      toast("Text copied to clipboard", "success");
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

  const missingKey = meta.encrypted && keyChecked && !keyString;
  const isText = meta.type === "text";
  const remaining = meta.maxDownloads !== null ? Math.max(0, meta.maxDownloads - meta.downloads) : null;
  const exhaustedNow = meta.maxDownloads !== null && remaining === 0;

  return (
    <div className="page">
      <div className="topbar-wrap">
        <header className="topbar">
          <Brand />
          <span className="topbar-spacer" />
          <ThemeToggle />
        </header>
      </div>

      <main id="main" className="share-wrap">
        {unavailableAtStart ? (
          <section className="share-card">
            <div className="state-center">
              <div className="dropzone-icon">
                <TimerOff />
              </div>
              <h1>This link is no longer available</h1>
              <p>It may have expired or reached its download limit. Ask the sender to create a new share.</p>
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
                <div className="meta-label">{isText ? "Views left" : "Downloads left"}</div>
                <div className="meta-value">
                  {remaining === null ? "Unlimited" : `${remaining} of ${meta.maxDownloads}`}
                </div>
              </div>
              <div className="meta-box">
                <div className="meta-label">Share ID</div>
                <div className="meta-value" style={{ fontFamily: "var(--font-mono)", fontSize: 12.5 }}>
                  {meta.id}
                </div>
              </div>
            </div>

            <div className="share-body">
              {missingKey && (
                <div className="alert alert-error share-alert-first" role="alert">
                  <ShieldAlert />
                  <span>
                    This share is end-to-end encrypted, but the decryption key is missing from the URL. Make sure you
                    copied the full link, including the part after <code>#</code>. Without it, the content cannot be
                    recovered.
                  </span>
                </div>
              )}

              {!missingKey && meta.hasPassword && !unlocked && (
                <form onSubmit={handleSubmit} className="unlock-form">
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
                        onClick={() => setPasswordVisible(!passwordVisible)}
                      >
                        {passwordVisible ? <EyeOff /> : <Eye />}
                      </button>
                    </div>
                    <button
                      className="btn btn-primary btn-sm unlock-btn"
                      type="submit"
                      disabled={loading || !password}
                    >
                      {loading ? <Loader2 className="spinner" /> : <Unlock />}
                      {isText ? "Unlock" : "Unlock & download"}
                    </button>
                  </div>
                </form>
              )}

              {error && (
                <div className="alert alert-error share-alert-first" role="alert">
                  <AlertCircle />
                  <span>{error}</span>
                </div>
              )}

              {!missingKey && isText && (
                <>
                  {loading && contentText === null && (
                    <div className="state-center share-loading">
                      <Loader2 className="spinner share-spinner" />
                      <p>Decrypting text…</p>
                    </div>
                  )}

                  {contentText !== null && (
                    <>
                      <pre className="text-content">{contentText}</pre>
                      <div className="share-actions">
                        <button
                          className="btn btn-secondary btn-sm"
                          type="button"
                          onClick={() => copyText(contentText)}
                        >
                          {textCopied ? <Check /> : <Copy />}
                          {textCopied ? "Copied" : "Copy text"}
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
                      <button className="btn btn-primary" type="button" disabled={loading} onClick={() => runLoad("")}>
                        <RefreshCw /> Load text
                      </button>
                    </div>
                  )}
                </>
              )}

              {!missingKey && !isText && (
                <div className="share-actions">
                  {(!meta.hasPassword || unlocked) && (
                    <button
                      className="btn btn-primary"
                      type="button"
                      disabled={loading || exhaustedNow}
                      onClick={() => runLoad(password)}
                    >
                      {loading ? <Loader2 className="spinner" /> : <Download />}
                      {loading
                        ? "Preparing…"
                        : exhaustedNow
                          ? isText
                            ? "View limit reached"
                            : "Download limit reached"
                          : downloaded
                            ? "Download again"
                            : meta.encrypted
                              ? "Decrypt & download"
                              : "Download file"}
                    </button>
                  )}
                  {meta.encrypted && (
                    <span className="pill success share-action-pill">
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

              {exhaustedNow && (unlocked || contentText !== null || downloaded) && (
                <div className="alert alert-info">
                  <Info />
                  <span>
                    <strong>Final {isText ? "view" : "download"} used.</strong> This link is now inactive; keep your copy
                    safe.
                  </span>
                </div>
              )}
            </div>
          </section>
        )}

        <p className="footer share-footer">
          Want to send something yourself? <Link href="/">Open Drift</Link>
        </p>
      </main>
    </div>
  );
}
