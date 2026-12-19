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
  ChevronDown,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  File as FileIcon,
  FileText,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  UploadCloud,
  X,
} from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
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

const HOW_STEPS = [
  {
    num: "01",
    title: "Encrypt in the browser",
    body: "With encryption on, 4 MB chunks are sealed with AES-256-GCM before they leave this tab. The 256-bit key is appended to the link as a URL fragment and is never sent to the server.",
  },
  {
    num: "02",
    title: "Store once, briefly",
    body: "Ciphertext — or plain bytes when encryption is off — goes straight to a private Cloudflare R2 bucket. Password checks are hashed with scrypt and enforced server-side on every request.",
  },
  {
    num: "03",
    title: "Stop, then delete",
    body: "Each link enforces its expiry time and download cap. A daily cron job removes expired shares and abandoned uploads, including every stored object and claim.",
  },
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

function fileExtension(name: string): string {
  const parts = name.split(".");
  if (parts.length < 2) return "FILE";
  const ext = parts.pop() || "";
  return ext.length > 4 ? ext.slice(0, 4).toUpperCase() : ext.toUpperCase() || "FILE";
}

function downloadLabel(max: number | null): string {
  if (max === null) return "Unlimited";
  return max === 1 ? "1 download" : `${max} downloads`;
}

function protectionLabel(encrypted: boolean, password: boolean): string {
  const parts: string[] = [];
  if (encrypted) parts.push("End-to-end encrypted");
  if (password) parts.push("Password");
  return parts.length ? parts.join(" + ") : "Link only";
}

export default function HomeClient({ maxFileSize, maxTextSize }: { maxFileSize: number; maxTextSize: number }) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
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
    requestAnimationFrame(() => document.getElementById(`tab-${next}`)?.focus());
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
      setEncrypt(false);
      setPasswordVisible(false);
      toast("Link ready", "success");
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
      setError("Write or paste some text first.");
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
      if (!res.ok) throw new Error(await readError(res, "Could not create the link."));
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
      setEncrypt(false);
      setPasswordVisible(false);
      toast("Link ready", "success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the link.");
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
        toast("Could not copy — select the link and copy it manually", "error");
        return;
      }
    }
    setCopied(true);
    toast("Link copied", "success");
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(false), 2000);
  }

  function resetResult() {
    setResult(null);
    setError(null);
    setCopied(false);
  }

  const pct = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
  const fileDisabled = busy;

  return (
    <div className="page">
      <SiteHeader />

      <main id="main" className="main">
        <div className="container">
          <div className="hero-grid">
            <section className="hero-copy" aria-labelledby="hero-title">
              <h1 id="hero-title" className="hero-title">
                Send it.
                <br />
                <em>Forget it.</em>
              </h1>
              <p className="hero-lede">
                Share a file or a note with optional end-to-end encryption, a password, and an expiry date. No
                account, no tracking, no permanent copy.
              </p>

              <dl className="spec-list">
                <div className="spec-row">
                  <dt>Encryption</dt>
                  <dd>Optional AES-256-GCM, applied in this browser</dd>
                </div>
                <div className="spec-row">
                  <dt>Storage</dt>
                  <dd>Private Cloudflare R2 bucket, deleted on expiry</dd>
                </div>
                <div className="spec-row">
                  <dt>Limits</dt>
                  <dd>
                    {formatBytes(maxFileSize)} per file · {formatBytes(maxTextSize)} of text
                  </dd>
                </div>
              </dl>
            </section>

            <section className="transfer-card" aria-label="Create a share link">
              {result ? (
                <div className="result">
                  <div className="result-kicker">
                    <span className="status-dot" aria-hidden="true" />
                    Link ready
                  </div>
                  <h2 className="result-name">{result.type === "text" ? "Shared text" : result.filename}</h2>

                  <div className="link-row">
                    <input
                      className="link-input"
                      readOnly
                      value={result.url}
                      aria-label="Share link"
                      onFocus={(e) => e.target.select()}
                    />
                    <button className="btn btn-primary" type="button" onClick={() => copyLink(result.url)}>
                      {copied ? <Check size={16} strokeWidth={2.4} /> : <Copy size={16} strokeWidth={2} />}
                      {copied ? "Copied" : "Copy link"}
                    </button>
                  </div>

                  {result.encrypted && (
                    <div className="callout">
                      <ShieldCheck size={17} strokeWidth={2} />
                      <div>
                        <strong>Decryption key is in the link.</strong>
                        <span>
                          The part after <code>#</code> never touches the server. Without the full link, this share
                          cannot be read — not even by us.
                        </span>
                      </div>
                    </div>
                  )}

                  <dl className="facts">
                    <div>
                      <dt>Expires</dt>
                      <dd>{result.expiresAt === null ? "Never" : formatUtc(result.expiresAt)}</dd>
                    </div>
                    <div>
                      <dt>Download limit</dt>
                      <dd>{downloadLabel(result.maxDownloads)}</dd>
                    </div>
                    <div>
                      <dt>Protection</dt>
                      <dd>{protectionLabel(result.encrypted, result.passwordProtected)}</dd>
                    </div>
                  </dl>

                  <div className="result-actions">
                    <a className="btn btn-secondary" href={result.url} target="_blank" rel="noreferrer">
                      <ExternalLink size={16} strokeWidth={2} />
                      Open link
                    </a>
                    <button className="btn btn-quiet" type="button" onClick={resetResult}>
                      Send another
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="tabs" role="tablist" aria-label="Share type" onKeyDown={onTabKeyDown}>
                    <button
                      id="tab-file"
                      className={`tab ${mode === "file" ? "active" : ""}`}
                      type="button"
                      role="tab"
                      aria-selected={mode === "file"}
                      aria-controls="panel-file"
                      tabIndex={mode === "file" ? 0 : -1}
                      disabled={busy}
                      onClick={() => switchMode("file")}
                    >
                      <FileIcon size={15} strokeWidth={2} />
                      File
                    </button>
                    <button
                      id="tab-text"
                      className={`tab ${mode === "text" ? "active" : ""}`}
                      type="button"
                      role="tab"
                      aria-selected={mode === "text"}
                      aria-controls="panel-text"
                      tabIndex={mode === "text" ? 0 : -1}
                      disabled={busy}
                      onClick={() => switchMode("text")}
                    >
                      <FileText size={15} strokeWidth={2} />
                      Text
                    </button>
                  </div>

                  <form onSubmit={mode === "file" ? handleFileSubmit : handleTextSubmit} noValidate>
                    {mode === "file" ? (
                      <div id="panel-file" role="tabpanel" aria-labelledby="tab-file">
                        <input
                          ref={inputRef}
                          id="file-input"
                          className="visually-hidden-input"
                          type="file"
                          onChange={onFileChange}
                          disabled={fileDisabled}
                        />

                        <div
                          className={`file-input-area ${dragging ? "dragging" : ""}`}
                          onDragEnter={onDragEnter}
                          onDragOver={onDragOver}
                          onDragLeave={onDragLeave}
                          onDrop={onDrop}
                        >
                          {file ? (
                            <div className="file-row">
                              <span className="file-tile" aria-hidden="true">
                                {fileExtension(file.name)}
                              </span>
                              <span className="file-info">
                                <span className="file-name">{file.name}</span>
                                <span className="file-meta">
                                  {formatBytes(file.size)}
                                  {file.type ? ` · ${file.type}` : ""}
                                </span>
                              </span>
                              <button
                                className="btn btn-quiet btn-sm"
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
                                <X size={16} strokeWidth={2} />
                              </button>
                            </div>
                          ) : (
                            <label htmlFor="file-input" className="dropzone">
                              <span className="dropzone-icon" aria-hidden="true">
                                <UploadCloud size={20} strokeWidth={1.9} />
                              </span>
                              <span className="dropzone-title">
                                Drop a file here, or <span className="dropzone-browse">browse</span>
                              </span>
                              <span className="dropzone-hint">
                                Up to {formatBytes(maxFileSize)} · any file type
                              </span>
                            </label>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div id="panel-text" role="tabpanel" aria-labelledby="tab-text">
                        <label htmlFor="text-input" className="visually-hidden-label">
                          Text to share
                        </label>
                        <textarea
                          id="text-input"
                          className={`textarea ${textTooLarge ? "invalid" : ""}`}
                          placeholder="Paste or write the text you want to share…"
                          value={text}
                          onChange={(e) => {
                            setText(e.target.value);
                            setError(null);
                          }}
                          disabled={busy}
                          aria-invalid={textTooLarge}
                          aria-describedby="text-size"
                        />
                        <div className="field-foot" id="text-size">
                          <span>Plain text, code, logs, or notes</span>
                          <span className={textTooLarge ? "char-count over" : "char-count"}>
                            {textTooLarge
                              ? `${textBytes.toLocaleString()} / ${maxTextSize.toLocaleString()} bytes`
                              : `${text.length.toLocaleString()} chars · ${formatBytes(textBytes)} / ${formatBytes(maxTextSize)}`}
                          </span>
                        </div>
                      </div>
                    )}

                  <div className="options-grid">
                    <div className="field">
                      <label htmlFor="expiry" className="field-label">
                        Link expires
                      </label>
                      <div className="select-wrap">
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
                        <ChevronDown size={15} strokeWidth={2} aria-hidden="true" />
                      </div>
                    </div>
                    <div className="field">
                      <label htmlFor="downloads" className="field-label">
                        Download limit
                      </label>
                      <div className="select-wrap">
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
                        <ChevronDown size={15} strokeWidth={2} aria-hidden="true" />
                      </div>
                    </div>
                  </div>

                  <div className="toggle-stack">
                    <label className={`toggle-row ${passwordEnabled ? "on" : ""}`}>
                      <input
                        type="checkbox"
                        checked={passwordEnabled}
                        onChange={(e) => setPasswordEnabled(e.target.checked)}
                        disabled={busy}
                      />
                      <span className="toggle-copy">
                        <span className="toggle-title">
                          <KeyRound size={15} strokeWidth={2} aria-hidden="true" />
                          Password protect
                        </span>
                        <span className="toggle-desc">Visitors must enter a password before they can open the link.</span>
                      </span>
                      <span className="switch" aria-hidden="true" />
                    </label>

                    <label className={`toggle-row ${encrypt ? "on" : ""}`}>
                      <input
                        type="checkbox"
                        checked={encrypt}
                        onChange={(e) => setEncrypt(e.target.checked)}
                        disabled={busy}
                      />
                      <span className="toggle-copy">
                        <span className="toggle-title">
                          <Lock size={15} strokeWidth={2} aria-hidden="true" />
                          End-to-end encrypt
                        </span>
                        <span className="toggle-desc">
                          Encrypted here with AES-256-GCM. The key stays in the link fragment and is never uploaded.
                        </span>
                      </span>
                      <span className="switch" aria-hidden="true" />
                    </label>
                  </div>

                  {passwordEnabled && (
                    <div className="field password-field">
                      <label htmlFor="share-password" className="field-label">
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
                          onClick={() => setPasswordVisible((v) => !v)}
                        >
                          {passwordVisible ? <EyeOff size={16} strokeWidth={2} /> : <Eye size={16} strokeWidth={2} />}
                        </button>
                      </div>
                      <p className="field-hint" id="share-password-hint">
                        At least 4 characters. Visitors need it before they can open the link.
                      </p>
                    </div>
                  )}

                  {busy && mode === "file" && (
                    <div
                      className="progress"
                      role="progressbar"
                      aria-label="Upload progress"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={pct}
                    >
                      <div className="progress-head">
                        <span>
                          {!progress || progress.total === 0
                            ? "Starting upload…"
                            : progress.done >= progress.total
                              ? "Finalizing link…"
                              : `Uploading chunk ${progress.done + 1} of ${progress.total}`}
                        </span>
                        <span className="progress-head-right">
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
                      <AlertCircle size={16} strokeWidth={2} />
                      <span>{error}</span>
                    </div>
                  )}

                  <div className="form-submit">
                    <button
                      className="btn btn-primary btn-block"
                      type="submit"
                      disabled={busy || (mode === "file" ? !file : !text || textTooLarge)}
                    >
                      {busy ? (
                        <Loader2 className="spinner" size={17} strokeWidth={2.2} />
                      ) : encrypt ? (
                        <Lock size={16} strokeWidth={2.1} />
                      ) : mode === "file" ? (
                        <UploadCloud size={17} strokeWidth={2} />
                      ) : (
                        <FileText size={16} strokeWidth={2} />
                      )}
                      {busy
                        ? mode === "file"
                          ? "Uploading…"
                          : "Creating link…"
                        : mode === "file"
                          ? encrypt
                            ? "Encrypt & upload"
                            : "Upload & create link"
                          : encrypt
                            ? "Encrypt & create link"
                            : "Create text link"}
                    </button>
                    <p className="form-note">
                      {encrypt
                        ? "Encrypted before upload. Keep the complete link to keep access."
                        : "No account, no email. The link is the only thing you need to keep."}
                    </p>
                  </div>
                  </form>
                </>
              )}
            </section>
          </div>

          <section className="how" id="how" aria-labelledby="how-title">
            <div className="how-head">
              <h2 id="how-title" className="section-kicker">
                How it works
              </h2>
              <span className="how-note">Password gate and encryption are independent; use either or both.</span>
            </div>
            <ol className="steps">
              {HOW_STEPS.map((step) => (
                <li className="step" key={step.num}>
                  <span className="step-num">{step.num}</span>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </li>
              ))}
            </ol>
          </section>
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
