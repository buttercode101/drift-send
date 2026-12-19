"use client";

import { useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react";
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  ExternalLink,
  File as FileIcon,
  FileText,
  Globe,
  HardDrive,
  KeyRound,
  Loader2,
  Lock,
  Send,
  ShieldCheck,
  Timer,
  UploadCloud,
  X,
} from "lucide-react";
import { Brand } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useToast } from "@/components/ToastProvider";
import {
  bytesToBase64,
  encryptBytes,
  generateEncryptionKey,
} from "@/lib/crypto";
import { formatBytes, formatUtc } from "@/lib/format";

const EXPIRY_CHOICES = [
  { value: "1h", label: "1 hour" },
  { value: "24h", label: "24 hours" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "never", label: "Never" },
];

const DOWNLOAD_CHOICES = [
  { value: "unlimited", label: "Unlimited" },
  { value: "1", label: "1 download" },
  { value: "5", label: "5 downloads" },
  { value: "10", label: "10 downloads" },
  { value: "25", label: "25 downloads" },
];

interface UploadResult {
  id: string;
  url: string;
  type: "file" | "text";
  filename: string;
  size: number;
  expiresAt: number | null;
  encrypted: boolean;
  passwordProtected: boolean;
}

interface InitResponse {
  shareId: string;
  uploadToken: string;
  chunkSize: number;
  chunkCount: number;
  encrypted: boolean;
  overhead: number;
}

async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    return data.error || fallback;
  } catch {
    return fallback;
  }
}

export default function HomeClient() {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<"file" | "text">("file");
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [text, setText] = useState("");

  const [expiry, setExpiry] = useState("24h");
  const [maxDownloads, setMaxDownloads] = useState("unlimited");
  const [passwordEnabled, setPasswordEnabled] = useState(false);
  const [password, setPassword] = useState("");
  const [encrypt, setEncrypt] = useState(false);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);

  function switchMode(next: "file" | "text") {
    if (busy) return;
    setMode(next);
    setError(null);
    setResult(null);
  }

  function pickFile(f: File | null) {
    if (!f) return;
    if (f.size === 0) {
      setError("That file is empty. Choose a non-empty file.");
      return;
    }
    setError(null);
    setResult(null);
    setFile(f);
  }

  function onFileChange(e: ChangeEvent<HTMLInputElement>) {
    pickFile(e.target.files?.[0] ?? null);
    e.target.value = "";
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (busy) return;
    pickFile(e.dataTransfer.files?.[0] ?? null);
  }

  function onDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    if (!busy) setDragging(true);
  }

  function onDragLeave(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
  }

  async function handleFileSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!file) {
      setError("Choose a file to send first.");
      return;
    }
    if (passwordEnabled && password.length < 4) {
      setError("Password must be at least 4 characters.");
      return;
    }

    setBusy(true);
    setError(null);
    setResult(null);
    setProgress({ done: 0, total: 0 });

    try {
      const initRes = await fetch("/api/upload/init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          size: file.size,
          filename: file.name,
          contentType: file.type || "application/octet-stream",
          expiry,
          maxDownloads: maxDownloads === "unlimited" ? null : Number(maxDownloads),
          password: passwordEnabled ? password : undefined,
          encrypted: encrypt,
        }),
      });
      if (!initRes.ok) throw new Error(await readError(initRes, "Could not start upload."));
      const init = (await initRes.json()) as InitResponse;

      let key: CryptoKey | null = null;
      let keyString: string | null = null;
      if (encrypt) {
        const generated = await generateEncryptionKey();
        key = generated.key;
        keyString = generated.keyString;
      }

      const total = init.chunkCount;
      setProgress({ done: 0, total });
      let nextIndex = 0;
      let completed = 0;
      let failed = false;

      const worker = async () => {
        while (!failed) {
          const i = nextIndex++;
          if (i >= total) return;
          const start = i * init.chunkSize;
          const end = Math.min(file.size, start + init.chunkSize);
          let bytes: Uint8Array = new Uint8Array(await file.slice(start, end).arrayBuffer());
          if (encrypt && key) bytes = await encryptBytes(key, bytes);

          const res = await fetch(
            `/api/upload/chunk?token=${encodeURIComponent(init.uploadToken)}&index=${i}`,
            {
              method: "PUT",
              headers: { "Content-Type": "application/octet-stream" },
              body: bytes as unknown as BodyInit,
            },
          );
          if (!res.ok) {
            failed = true;
            throw new Error(await readError(res, `Chunk ${i + 1} failed to upload.`));
          }
          completed += 1;
          setProgress({ done: completed, total });
        }
      };

      const workers = Math.min(3, total);
      await Promise.all(Array.from({ length: workers }, () => worker()));

      const completeRes = await fetch("/api/upload/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uploadToken: init.uploadToken }),
      });
      if (!completeRes.ok) throw new Error(await readError(completeRes, "Could not finalize upload."));
      const meta = (await completeRes.json()) as { id: string; expiresAt: number | null };

      const base = `${window.location.origin}/s/${meta.id}`;
      const url = keyString ? `${base}#k=${keyString}` : base;
      setResult({
        id: meta.id,
        url,
        type: "file",
        filename: file.name,
        size: file.size,
        expiresAt: meta.expiresAt,
        encrypted: encrypt,
        passwordProtected: passwordEnabled,
      });
      setFile(null);
      setPassword("");
      setPasswordEnabled(false);
      setEncrypt(false);
      toast("Upload complete — link ready", "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  async function handleTextSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!text) {
      setError("Write some text to share first.");
      return;
    }
    if (passwordEnabled && password.length < 4) {
      setError("Password must be at least 4 characters.");
      return;
    }

    setBusy(true);
    setError(null);
    setResult(null);

    try {
      const plainBytes = new TextEncoder().encode(text);
      let payload = text;
      let keyString: string | null = null;

      if (encrypt) {
        const generated = await generateEncryptionKey();
        keyString = generated.keyString;
        const cipher = await encryptBytes(generated.key, plainBytes);
        payload = bytesToBase64(cipher);
      }

      const res = await fetch("/api/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "text",
          data: payload,
          size: encrypt ? plainBytes.byteLength : undefined,
          filename: "message.txt",
          expiry,
          maxDownloads: maxDownloads === "unlimited" ? null : Number(maxDownloads),
          password: passwordEnabled ? password : undefined,
          encrypted: encrypt,
        }),
      });
      if (!res.ok) throw new Error(await readError(res, "Could not create text share."));
      const meta = (await res.json()) as { id: string; expiresAt: number | null };

      const base = `${window.location.origin}/s/${meta.id}`;
      const url = keyString ? `${base}#k=${keyString}` : base;
      setResult({
        id: meta.id,
        url,
        type: "text",
        filename: "message.txt",
        size: plainBytes.byteLength,
        expiresAt: meta.expiresAt,
        encrypted: encrypt,
        passwordProtected: passwordEnabled,
      });
      setText("");
      setPassword("");
      setPasswordEnabled(false);
      setEncrypt(false);
      toast("Text share created — link ready", "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not share text.");
    } finally {
      setBusy(false);
    }
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast("Link copied to clipboard", "success");
    } catch {
      const ta = document.createElement("textarea");
      ta.value = url;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        toast("Link copied to clipboard", "success");
      } catch {
        toast("Could not copy — select the link manually", "error");
      }
      ta.remove();
    }
  }

  const pct = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : busy && !progress?.total ? 0 : 0;

  return (
    <div className="page">
      <div className="topbar-wrap">
        <header className="topbar">
          <Brand />
          <span className="topbar-spacer" />
          <ThemeToggle />
        </header>
      </div>

      <main className="home">
        <section className="hero">
          <span className="eyebrow">
            <span className="eyebrow-dot" />
            Private by default · No account needed
          </span>
          <h1>
            Send anything.
            <br />
            <span className="gradient-text">In seconds.</span>
          </h1>
          <p>
            Share files and text with optional end-to-end encryption, automatic expiry, and download limits. Your data
            stays yours — no tracking, no sign-up.
          </p>
        </section>

        <section className="panel">
          {result ? (
            <div className="result">
              <div className="result-head">
                <div className="result-check">
                  <Check />
                </div>
                <div>
                  <div className="result-title">{result.type === "file" ? "File ready to share" : "Text ready to share"}</div>
                  <div className="result-sub">
                    {result.filename} · {formatBytes(result.size)}
                  </div>
                </div>
              </div>

              <div className="link-box">
                <input className="link-input" readOnly value={result.url} aria-label="Share link" onFocus={(e) => e.target.select()} />
                <button className="btn btn-primary btn-sm" type="button" onClick={() => copyLink(result.url)}>
                  <Copy /> Copy
                </button>
              </div>

              <div className="result-meta">
                <span className="pill">
                  <Clock /> {result.expiresAt === null ? "Never expires" : `Expires ${formatUtc(result.expiresAt)}`}
                </span>
                {result.encrypted && (
                  <span className="pill success">
                    <Lock /> End-to-end encrypted
                  </span>
                )}
                {result.passwordProtected && (
                  <span className="pill accent">
                    <KeyRound /> Password protected
                  </span>
                )}
              </div>

              {result.encrypted && (
                <div className="alert alert-info">
                  <ShieldCheck />
                  <span>
                    The decryption key lives only in the link fragment (after <code>#</code>). It never reaches our
                    servers — anyone without the full link cannot read this share.
                  </span>
                </div>
              )}

              <div className="result-actions">
                <a className="btn btn-secondary btn-sm" href={result.url} target="_blank" rel="noreferrer">
                  <ExternalLink /> Open link
                </a>
                <button
                  className="btn btn-ghost btn-sm"
                  type="button"
                  onClick={() => {
                    setResult(null);
                    setError(null);
                  }}
                >
                  Send another
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="segmented" role="tablist" aria-label="Share type">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "file"}
                  className={mode === "file" ? "active" : ""}
                  onClick={() => switchMode("file")}
                >
                  <FileIcon /> File
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "text"}
                  className={mode === "text" ? "active" : ""}
                  onClick={() => switchMode("text")}
                >
                  <FileText /> Text
                </button>
              </div>

              {mode === "file" ? (
                <form onSubmit={handleFileSubmit}>
                  <div
                    className={`dropzone ${dragging ? "dragging" : ""} ${file ? "has-file" : ""}`}
                    onClick={() => {
                      if (!file && !busy) inputRef.current?.click();
                    }}
                    onDragOver={onDragOver}
                    onDragLeave={onDragLeave}
                    onDrop={onDrop}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (!file && !busy && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault();
                        inputRef.current?.click();
                      }
                    }}
                  >
                    <input ref={inputRef} type="file" onChange={onFileChange} disabled={busy} />
                    {file ? (
                      <div className="file-chip">
                        <span className="file-chip-icon">
                          <FileIcon />
                        </span>
                        <span className="file-chip-body">
                          <span className="file-chip-name">{file.name}</span>
                          <span className="file-chip-meta">
                            {formatBytes(file.size)}
                            {file.type ? ` · ${file.type}` : ""}
                          </span>
                        </span>
                        <button
                          className="icon-btn"
                          type="button"
                          aria-label="Remove file"
                          disabled={busy}
                          onClick={(e) => {
                            e.stopPropagation();
                            setFile(null);
                            setError(null);
                          }}
                        >
                          <X />
                        </button>
                      </div>
                    ) : (
                      <>
                        <span className="dropzone-icon">
                          <UploadCloud />
                        </span>
                        <span className="dropzone-title">Drop a file here, or click to browse</span>
                        <span className="dropzone-hint">Chunked upload · any file type · no account</span>
                      </>
                    )}
                  </div>

                  <OptionsBlock
                    expiry={expiry}
                    setExpiry={setExpiry}
                    maxDownloads={maxDownloads}
                    setMaxDownloads={setMaxDownloads}
                    passwordEnabled={passwordEnabled}
                    setPasswordEnabled={setPasswordEnabled}
                    password={password}
                    setPassword={setPassword}
                    encrypt={encrypt}
                    setEncrypt={setEncrypt}
                    busy={busy}
                  />

                  {progress && (
                    <div className="progress-wrap" aria-live="polite">
                      <div className="progress-head">
                        <span>{progress.total > 0 ? "Uploading" : "Starting upload…"}</span>
                        <span>
                          {progress.total > 0 ? `${progress.done} / ${progress.total} chunks · ${pct}%` : ""}
                        </span>
                      </div>
                      <div className="progress-track">
                        <div className="progress-bar" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  )}

                  {error && (
                    <div className="alert alert-error">
                      <AlertCircle />
                      <span>{error}</span>
                    </div>
                  )}

                  <div className="submit-row">
                    <button className="btn btn-primary" type="submit" disabled={busy || !file}>
                      {busy ? <Loader2 className="spinner" /> : <Send />}
                      {busy ? "Uploading…" : encrypt ? "Encrypt & send" : "Send file"}
                    </button>
                    <span className="submit-note">No account. Link ready instantly.</span>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleTextSubmit}>
                  <textarea
                    className="textarea"
                    placeholder="Paste or type the text you want to share…"
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value);
                      setError(null);
                    }}
                    disabled={busy}
                    maxLength={1024 * 1024}
                    aria-label="Text to share"
                  />
                  <div className="textarea-foot">
                    <span>Plain text, code, logs, notes — anything</span>
                    <span>{text.length.toLocaleString()} characters</span>
                  </div>

                  <OptionsBlock
                    expiry={expiry}
                    setExpiry={setExpiry}
                    maxDownloads={maxDownloads}
                    setMaxDownloads={setMaxDownloads}
                    passwordEnabled={passwordEnabled}
                    setPasswordEnabled={setPasswordEnabled}
                    password={password}
                    setPassword={setPassword}
                    encrypt={encrypt}
                    setEncrypt={setEncrypt}
                    busy={busy}
                  />

                  {error && (
                    <div className="alert alert-error">
                      <AlertCircle />
                      <span>{error}</span>
                    </div>
                  )}

                  <div className="submit-row">
                    <button className="btn btn-primary" type="submit" disabled={busy || !text.trim()}>
                      {busy ? <Loader2 className="spinner" /> : <Send />}
                      {busy ? "Creating…" : encrypt ? "Encrypt & send" : "Send text"}
                    </button>
                    <span className="submit-note">No account. Link ready instantly.</span>
                  </div>
                </form>
              )}
            </>
          )}
        </section>

        <section className="features">
          <div className="feature">
            <div className="feature-icon">
              <ShieldCheck />
            </div>
            <h3>End-to-end encrypted</h3>
            <p>Optional AES-256-GCM in your browser. The key never reaches the server.</p>
          </div>
          <div className="feature">
            <div className="feature-icon">
              <Timer />
            </div>
            <h3>Expiring links</h3>
            <p>Set a lifetime from one hour to thirty days, plus an optional download cap.</p>
          </div>
          <div className="feature">
            <div className="feature-icon">
              <HardDrive />
            </div>
            <h3>Big files, small chunks</h3>
            <p>Uploads stream in 4 MB chunks straight to Cloudflare R2 with live progress.</p>
          </div>
          <div className="feature">
            <div className="feature-icon">
              <Globe />
            </div>
            <h3>Yours to self-host</h3>
            <p>One-command deploy to Vercel with Cloudflare R2 storage. Open source.</p>
          </div>
        </section>
      </main>

      <footer className="footer">
        Built with Next.js · Stored on Cloudflare R2 · Encrypted in your browser
      </footer>
    </div>
  );
}

interface OptionsBlockProps {
  expiry: string;
  setExpiry: (v: string) => void;
  maxDownloads: string;
  setMaxDownloads: (v: string) => void;
  passwordEnabled: boolean;
  setPasswordEnabled: (v: boolean) => void;
  password: string;
  setPassword: (v: string) => void;
  encrypt: boolean;
  setEncrypt: (v: boolean) => void;
  busy: boolean;
}

function OptionsBlock(props: OptionsBlockProps) {
  const {
    expiry,
    setExpiry,
    maxDownloads,
    setMaxDownloads,
    passwordEnabled,
    setPasswordEnabled,
    password,
    setPassword,
    encrypt,
    setEncrypt,
    busy,
  } = props;

  return (
    <>
      <div className="options">
        <div>
          <label className="field-label" htmlFor="expiry">
            Expires
          </label>
          <select id="expiry" className="select" value={expiry} onChange={(e) => setExpiry(e.target.value)} disabled={busy}>
            {EXPIRY_CHOICES.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="downloads">
            Download limit
          </label>
          <select
            id="downloads"
            className="select"
            value={maxDownloads}
            onChange={(e) => setMaxDownloads(e.target.value)}
            disabled={busy}
          >
            {DOWNLOAD_CHOICES.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="mode-note">
            Retention
          </label>
          <div id="mode-note" className="input" style={{ display: "flex", alignItems: "center", color: "var(--muted)", fontSize: 13 }}>
            Auto-deleted after expiry
          </div>
        </div>
      </div>

      <div className="toggles">
        <label className={`switch-card ${passwordEnabled ? "on" : ""}`}>
          <input
            type="checkbox"
            checked={passwordEnabled}
            onChange={(e) => setPasswordEnabled(e.target.checked)}
            disabled={busy}
          />
          <span className="switch" />
          <span>
            <span className="switch-title">
              <KeyRound /> Password protect
            </span>
            <span className="switch-desc">Visitors must enter a password to open this link.</span>
          </span>
        </label>
        <label className={`switch-card ${encrypt ? "on" : ""}`}>
          <input type="checkbox" checked={encrypt} onChange={(e) => setEncrypt(e.target.checked)} disabled={busy} />
          <span className="switch" />
          <span>
            <span className="switch-title">
              <Lock /> End-to-end encrypt
            </span>
            <span className="switch-desc">Encrypted in your browser. Key stays in the link fragment, never sent.</span>
          </span>
        </label>
      </div>

      {passwordEnabled && (
        <div className="password-row">
          <label className="field-label" htmlFor="share-password">
            Password
          </label>
          <input
            id="share-password"
            className="input"
            type="password"
            autoComplete="new-password"
            placeholder="At least 4 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={busy}
          />
        </div>
      )}
    </>
  );
}
