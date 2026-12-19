"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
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
import { bytesToBase64, encryptBytes, generateEncryptionKey } from "@/lib/crypto";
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
  maxDownloads: number | null;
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

function readError(res: Response, fallback: string): Promise<string> {
  return res
    .json()
    .then((data: { error?: string }) => data.error || fallback)
    .catch(() => fallback);
}

function isAbortError(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { name?: string }).name === "AbortError";
}

export default function HomeClient({ maxFileSize, maxTextSize }: { maxFileSize: number; maxTextSize: number }) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const fileTabRef = useRef<HTMLButtonElement>(null);
  const textTabRef = useRef<HTMLButtonElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const uploadTokenRef = useRef<string | null>(null);
  const dragDepth = useRef(0);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [mode, setMode] = useState<"file" | "text">("file");
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [text, setText] = useState("");

  const [expiry, setExpiry] = useState("24h");
  const [maxDownloads, setMaxDownloads] = useState("unlimited");
  const [passwordEnabled, setPasswordEnabled] = useState(false);
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [encrypt, setEncrypt] = useState(false);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [copied, setCopied] = useState(false);

  const textBytes = useMemo(() => new TextEncoder().encode(text).byteLength, [text]);
  const textTooLarge = textBytes > maxTextSize;

  useEffect(() => {
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  function switchMode(next: "file" | "text") {
    if (busy || next === mode) return;
    setMode(next);
    setError(null);
    setPasswordVisible(false);
  }

  function onTabKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next = mode === "file" ? "text" : "file";
    switchMode(next);
    (next === "file" ? fileTabRef : textTabRef).current?.focus();
  }

  function pickFile(f: File | null) {
    if (!f) return;
    if (f.size === 0) {
      setError("That file is empty. Choose a non-empty file.");
      return;
    }
    if (f.size > maxFileSize) {
      setError(`That file is ${formatBytes(f.size)}. The limit is ${formatBytes(maxFileSize)}.`);
      return;
    }
    setError(null);
    setFile(f);
  }

  function onFileChange(e: ChangeEvent<HTMLInputElement>) {
    pickFile(e.target.files?.[0] ?? null);
    e.target.value = "";
  }

  function onDragEnter(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    if (busy) return;
    dragDepth.current += 1;
    setDragging(true);
  }

  function onDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
  }

  function onDragLeave(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    if (busy) return;
    pickFile(e.dataTransfer.files?.[0] ?? null);
  }

  function cancelUpload() {
    abortRef.current?.abort();
  }

  async function handleFileSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!file) {
      setError("Choose a file to send first.");
      return;
    }
    if (file.size > maxFileSize) {
      setError(`That file is ${formatBytes(file.size)}. The limit is ${formatBytes(maxFileSize)}.`);
      return;
    }
    if (passwordEnabled && password.length < 4) {
      setError("Password must be at least 4 characters.");
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    const signal = controller.signal;

    setBusy(true);
    setError(null);
    setResult(null);
    setCopied(false);
    setProgress({ done: 0, total: 0 });

    try {
      const initRes = await fetch("/api/upload/init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal,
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
      uploadTokenRef.current = init.uploadToken;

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
        while (!failed && !signal.aborted) {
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
              signal,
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
        signal,
        body: JSON.stringify({ uploadToken: init.uploadToken }),
      });
      if (!completeRes.ok) throw new Error(await readError(completeRes, "Could not finalize upload."));
      const meta = (await completeRes.json()) as { id: string; expiresAt: number | null };
      uploadTokenRef.current = null;

      const base = `${window.location.origin}/s/${meta.id}`;
      const url = keyString ? `${base}#k=${keyString}` : base;
      setResult({
        id: meta.id,
        url,
        type: "file",
        filename: file.name,
        size: file.size,
        expiresAt: meta.expiresAt,
        maxDownloads: maxDownloads === "unlimited" ? null : Number(maxDownloads),
        encrypted: encrypt,
        passwordProtected: passwordEnabled,
      });
      setFile(null);
      setPassword("");
      setPasswordEnabled(false);
      setPasswordVisible(false);
      setEncrypt(false);
      toast("Upload complete — link ready", "success");
    } catch (err) {
      if (isAbortError(err)) {
        const token = uploadTokenRef.current;
        uploadTokenRef.current = null;
        if (token) {
          void fetch("/api/upload/cancel", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ uploadToken: token }),
            keepalive: true,
          }).catch(() => {});
        }
        setError(null);
        toast("Upload cancelled", "info");
      } else {
        uploadTokenRef.current = null;
        setError(err instanceof Error ? err.message : "Upload failed.");
      }
    } finally {
      abortRef.current = null;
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
    if (textTooLarge) {
      setError(`Text is ${formatBytes(textBytes)}. The limit is ${formatBytes(maxTextSize)}.`);
      return;
    }
    if (passwordEnabled && password.length < 4) {
      setError("Password must be at least 4 characters.");
      return;
    }

    setBusy(true);
    setError(null);
    setResult(null);
    setCopied(false);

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
        maxDownloads: maxDownloads === "unlimited" ? null : Number(maxDownloads),
        encrypted: encrypt,
        passwordProtected: passwordEnabled,
      });
      setText("");
      setPassword("");
      setPasswordEnabled(false);
      setPasswordVisible(false);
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
    } catch {
      const ta = document.createElement("textarea");
      ta.value = url;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      ta.remove();
      if (!ok) {
        toast("Could not copy — select the link manually", "error");
        return;
      }
    }
    setCopied(true);
    toast("Link copied to clipboard", "success");
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(false), 2000);
  }

  const pct = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div className="page">
      <div className="topbar-wrap">
        <header className="topbar">
          <Brand />
          <span className="topbar-spacer" />
          <ThemeToggle />
        </header>
      </div>

      <main id="main" className="home">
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

        <section className="panel" aria-label="Create a share link">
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
                <input
                  className="link-input"
                  readOnly
                  value={result.url}
                  aria-label="Share link"
                  onFocus={(e) => e.target.select()}
                />
                <button className="btn btn-primary btn-sm" type="button" onClick={() => copyLink(result.url)}>
                  {copied ? <Check /> : <Copy />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>

              <div className="result-meta">
                <span className="pill">
                  <Clock /> {result.expiresAt === null ? "Never expires" : `Expires ${formatUtc(result.expiresAt)}`}
                </span>
                {result.maxDownloads !== null && (
                  <span className="pill">
                    <Download /> {result.maxDownloads === 1 ? "1 download" : `${result.maxDownloads} downloads`}
                  </span>
                )}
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
                    setCopied(false);
                  }}
                >
                  Send another
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="segmented" role="tablist" aria-label="Share type" onKeyDown={onTabKeyDown}>
                <button
                  ref={fileTabRef}
                  id="tab-file"
                  type="button"
                  role="tab"
                  aria-selected={mode === "file"}
                  aria-controls="panel-file"
                  tabIndex={mode === "file" ? 0 : -1}
                  className={mode === "file" ? "active" : ""}
                  disabled={busy}
                  onClick={() => switchMode("file")}
                >
                  <FileIcon /> File
                </button>
                <button
                  ref={textTabRef}
                  id="tab-text"
                  type="button"
                  role="tab"
                  aria-selected={mode === "text"}
                  aria-controls="panel-text"
                  tabIndex={mode === "text" ? 0 : -1}
                  className={mode === "text" ? "active" : ""}
                  disabled={busy}
                  onClick={() => switchMode("text")}
                >
                  <FileText /> Text
                </button>
              </div>

              {mode === "file" ? (
                <div id="panel-file" role="tabpanel" aria-labelledby="tab-file">
                <form onSubmit={handleFileSubmit} noValidate>
                  <input
                    ref={inputRef}
                    id="file-input"
                    className="visually-hidden-input"
                    type="file"
                    onChange={onFileChange}
                    disabled={busy}
                  />

                  <div
                    className={`file-input-area ${dragging ? "dragging" : ""}`}
                    onDragEnter={onDragEnter}
                    onDragOver={onDragOver}
                    onDragLeave={onDragLeave}
                    onDrop={onDrop}
                  >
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
                          className="btn btn-ghost btn-sm file-replace"
                          type="button"
                          disabled={busy}
                          onClick={() => inputRef.current?.click()}
                        >
                          Replace
                        </button>
                        <button
                          className="icon-btn"
                          type="button"
                          aria-label="Remove file"
                          disabled={busy}
                          onClick={() => {
                            setFile(null);
                            setError(null);
                          }}
                        >
                          <X />
                        </button>
                      </div>
                    ) : (
                      <label htmlFor="file-input" className="dropzone">
                        <span className="dropzone-icon">
                          <UploadCloud />
                        </span>
                        <span className="dropzone-title">Drop a file here, or click to browse</span>
                        <span className="dropzone-hint">
                          Up to {formatBytes(maxFileSize)} · chunked upload · any file type
                        </span>
                      </label>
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
                    passwordVisible={passwordVisible}
                    setPasswordVisible={setPasswordVisible}
                    encrypt={encrypt}
                    setEncrypt={setEncrypt}
                    busy={busy}
                  />

                  {progress && (
                    <div
                      className="progress-wrap"
                      role="progressbar"
                      aria-label="Upload progress"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={pct}
                    >
                      <div className="progress-head">
                        <span>
                          {progress.total === 0
                            ? "Starting upload…"
                            : progress.done >= progress.total
                              ? "Finalizing link…"
                              : `Uploading ${progress.done + 1} of ${progress.total} chunks`}
                        </span>
                        <span className="progress-right">
                          <span>{pct}%</span>
                          <button type="button" className="text-btn" onClick={cancelUpload}>
                            Cancel
                          </button>
                        </span>
                      </div>
                      <div className="progress-track">
                        <div className="progress-bar" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  )}

                  {error && (
                    <div className="alert alert-error" role="alert">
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
                </div>
              ) : (
                <div id="panel-text" role="tabpanel" aria-labelledby="tab-text">
                <form onSubmit={handleTextSubmit} noValidate>
                  <label htmlFor="share-text" className="visually-hidden-label">
                    Text to share
                  </label>
                  <textarea
                    id="share-text"
                    className={`textarea ${textTooLarge ? "invalid" : ""}`}
                    placeholder="Paste or type the text you want to share…"
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value);
                      setError(null);
                    }}
                    disabled={busy}
                    aria-invalid={textTooLarge}
                    aria-describedby="text-foot"
                  />
                  <div className="textarea-foot" id="text-foot">
                    <span>Plain text, code, logs, notes — anything</span>
                    <span className={textTooLarge ? "over" : ""}>
                      {textTooLarge
                        ? `${textBytes.toLocaleString()} / ${maxTextSize.toLocaleString()} bytes`
                        : `${text.length.toLocaleString()} characters`}
                    </span>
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
                    passwordVisible={passwordVisible}
                    setPasswordVisible={setPasswordVisible}
                    encrypt={encrypt}
                    setEncrypt={setEncrypt}
                    busy={busy}
                  />

                  {error && (
                    <div className="alert alert-error" role="alert">
                      <AlertCircle />
                      <span>{error}</span>
                    </div>
                  )}

                  <div className="submit-row">
                    <button className="btn btn-primary" type="submit" disabled={busy || !text.trim() || textTooLarge}>
                      {busy ? <Loader2 className="spinner" /> : <Send />}
                      {busy ? "Creating…" : encrypt ? "Encrypt & send" : "Send text"}
                    </button>
                    <span className="submit-note">No account. Link ready instantly.</span>
                  </div>
                </form>
                </div>
              )}
            </>
          )}
        </section>

        <section className="features" aria-label="Features">
          <div className="feature">
            <div className="feature-icon">
              <ShieldCheck />
            </div>
            <h2>End-to-end encrypted</h2>
            <p>Optional AES-256-GCM in your browser. The key never reaches the server.</p>
          </div>
          <div className="feature">
            <div className="feature-icon">
              <Timer />
            </div>
            <h2>Expiring links</h2>
            <p>Set a lifetime from one hour to thirty days, plus an optional download cap.</p>
          </div>
          <div className="feature">
            <div className="feature-icon">
              <HardDrive />
            </div>
            <h2>Big files, small chunks</h2>
            <p>Uploads stream in 4 MB chunks straight to Cloudflare R2 with live progress and cancel.</p>
          </div>
          <div className="feature">
            <div className="feature-icon">
              <Globe />
            </div>
            <h2>Yours to self-host</h2>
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
  passwordVisible: boolean;
  setPasswordVisible: (v: boolean) => void;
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
    passwordVisible,
    setPasswordVisible,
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
          <select
            id="expiry"
            className="select"
            value={expiry}
            onChange={(e) => setExpiry(e.target.value)}
            disabled={busy}
          >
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
          <div className="field-label">Retention</div>
          <div className="input input-static">Auto-deleted after expiry</div>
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
          <span className="switch" aria-hidden="true" />
          <span>
            <span className="switch-title">
              <KeyRound /> Password protect
            </span>
            <span className="switch-desc">Visitors must enter a password to open this link.</span>
          </span>
        </label>
        <label className={`switch-card ${encrypt ? "on" : ""}`}>
          <input type="checkbox" checked={encrypt} onChange={(e) => setEncrypt(e.target.checked)} disabled={busy} />
          <span className="switch" aria-hidden="true" />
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
          <div className="password-wrap">
            <input
              id="share-password"
              className="input"
              type={passwordVisible ? "text" : "password"}
              autoComplete="new-password"
              placeholder="At least 4 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
              aria-describedby="share-password-hint"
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
          <p className="field-hint" id="share-password-hint">
            At least 4 characters. Visitors need it before they can open the link.
          </p>
        </div>
      )}
    </>
  );
}
