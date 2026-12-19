# Drift

A fast, private, self-hostable file and text sharing app — built as an even better version of [send.keven.fyi](https://send.keven.fyi).

**Live:** https://drift-send.vercel.app · **Source:** https://github.com/buttercode101/drift-send

![Next.js](https://img.shields.io/badge/Next.js-15-black) ![Storage](https://img.shields.io/badge/Storage-Cloudflare%20R2-orange) ![License](https://img.shields.io/badge/license-MIT-blue)

![Drift home screen](docs/screenshot.png)

## Features

| | Drift | Typical file-share site |
|---|---|---|
| **End-to-end encryption** | Optional AES-256-GCM in the browser; key lives in the URL fragment (`#k=…`) and is never sent to the server | — |
| **Password protection** | Per-share password (scrypt-hashed) | — |
| **Expiring links** | 1 hour / 24 hours / 7 days / 30 days / never, auto-deleted by cron | Basic or none |
| **Download limits** | 1–1000 downloads, enforced with atomic slot claims (no race can exceed the cap) | — |
| **Large files** | Chunked 4 MB uploads with 3-way concurrency, live progress, cancel + cleanup; streams straight to Cloudflare R2 | Single POST |
| **Text sharing** | Plain or encrypted text with instant in-browser decrypt | Basic |
| **Dark / light theme** | System-aware with instant toggle | — |
| **Privacy** | No ads, no trackers, no analytics, no account; share pages `noindex` | Analytics beacons |
| **Self-hosting** | One-click Vercel + Cloudflare R2, or local disk for dev | Closed source |

## Architecture

- **Next.js 15** (App Router, React 19, TypeScript)
- **Storage abstraction** (`lib/storage.ts`):
  - **Cloudflare R2** via S3 API in production (`R2_*` env vars)
  - Local filesystem in `.data/` for development (no config needed)
- **Shares** are small JSON metadata objects under `meta/<id>.json`, content chunks under `blobs/<id>/<index>`, and download claims under `claims/<id>/<slot>`.
- **Upload flow**: `POST /api/upload/init` → `PUT /api/upload/chunk?token=…&index=…` × N → `POST /api/upload/complete`. Cancelled uploads call `POST /api/upload/cancel` to remove partial chunks immediately.
- **Text flow**: `POST /api/share` (single request).
- **Download flow**: `POST /api/content/<id>` with optional `{ password }` — streams chunks, enforces expiry + download count, sets `Content-Disposition: attachment` and safe content types. For capped shares, a slot is claimed with a create-only object (`If-None-Match: *` on R2, `O_EXCL` on disk), so concurrent requests cannot exceed the limit.
- **Client encryption**: each 4 MB chunk is encrypted independently (`IV(12) || ciphertext+tag`), so downloads are decrypted chunk-by-chunk in the browser. The raw 256-bit key is base64url-encoded in the link fragment only.
- **Cleanup**: `/api/cron/cleanup` (Vercel Cron, protected by `CRON_SECRET`) deletes expired/exhausted shares and abandoned uploads.

## Quick start (local)

```bash
npm install
cp .env.example .env.local   # optional for local — defaults to disk storage
npm run dev
```

Open http://localhost:3000. Files are stored in `.data/`. No cloud credentials are required for local use.

```bash
npm run build && npm start   # production build
npm run typecheck            # TypeScript check
npm run lint                 # ESLint
```

## Environment variables

| Variable | Required | Description |
|---|---|---|
| `NEXT_PUBLIC_SITE_NAME` | no | Brand name (default `Drift`) |
| `NEXT_PUBLIC_SITE_URL` | prod | Canonical URL, e.g. `https://send.example.com` |
| `MAX_FILE_SIZE_BYTES` | no | Max upload size (default 512 MiB) |
| `MAX_TEXT_SIZE_BYTES` | no | Max text share size (default 1 MiB) |
| `STORAGE_DIR` | no | Local disk dir when R2 is not configured (default `.data`) |
| `R2_ACCOUNT_ID` | prod | Cloudflare account ID |
| `R2_ACCESS_KEY_ID` | prod | R2 S3 API token access key |
| `R2_SECRET_ACCESS_KEY` | prod | R2 S3 API token secret |
| `R2_BUCKET` | prod | R2 bucket name (default `drift-send`) |
| `CRON_SECRET` | prod | Bearer secret for `/api/cron/cleanup` |

## Deploying

### 1. GitHub

```bash
git remote add origin git@github.com:<you>/drift-send.git
git push -u origin main
```

Every Vercel deployment runs the Next.js typecheck/lint build, and you can run `npm run typecheck && npm run lint && npm run build` locally or in any CI provider.

### 2. Cloudflare R2

```bash
./scripts/setup-r2.sh
```

Or manually: Cloudflare Dashboard → **R2 Object Storage** → create bucket `drift-send` → **Manage R2 API Tokens** → create token with **Object Read & Write** scoped to that bucket. Note the Account ID, Access Key ID and Secret Access Key.

### 3. Vercel

Import the GitHub repo in Vercel (or `npx vercel link && npx vercel --prod`), framework preset **Next.js**, then add the environment variables above. `vercel.json` schedules the daily cleanup cron at 03:00 UTC; Vercel automatically sends `Authorization: Bearer $CRON_SECRET` to the cron endpoint.

### 4. Custom domain

Add your domain in Vercel → Settings → Domains. If DNS is on Cloudflare, create the CNAME/A record Vercel shows (proxy can stay on; set SSL/TLS to Full).

## API reference

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/share` | Create a text share (`type:"text"`, `data`, optional `encrypted`, `size`, `password`, `expiry`, `maxDownloads`, `filename`) |
| `POST` | `/api/upload/init` | Start a file upload (`size`, `filename`, `contentType`, optional `encrypted`, `password`, `expiry`, `maxDownloads`) |
| `PUT` | `/api/upload/chunk?token=…&index=…` | Upload one raw chunk (exact expected length) |
| `POST` | `/api/upload/complete` | Finalize upload (`uploadToken`) → returns public metadata |
| `POST` | `/api/upload/cancel` | Cancel a pending upload (`uploadToken`) and remove partial chunks |
| `GET` | `/api/share/<id>` | Public share metadata |
| `POST` | `/api/content/<id>` | Fetch content (optional `{ password }`); enforces expiry & download limit |
| `GET` | `/api/health` | Health check + active storage driver |
| `GET` | `/api/cron/cleanup` | Delete expired shares (requires `Authorization: Bearer $CRON_SECRET`) |

Expiry values: `1h`, `24h`, `7d`, `30d`, `never`.

## Encryption details

- Algorithm: AES-256-GCM (WebCrypto), fresh 96-bit IV per chunk.
- Stored chunk format: `IV(12 bytes) || ciphertext || tag(16 bytes)` → 28-byte overhead per chunk.
- Key: 256 random bits, base64url-encoded, appended to the share URL as `#k=<key>`.
- The fragment is never included in HTTP requests, server logs, or `Referer` headers. Losing the fragment means the data cannot be recovered — by anyone, including the operator.
- Password protection and E2E encryption are independent layers and can be combined.

## Security notes

- Share IDs are 10-character base62 (~59 bits), upload tokens 24 random bytes; neither is enumerable.
- Password hashes use `scrypt` with per-share random salt and constant-time comparison.
- Content is always served as an attachment with `X-Content-Type-Options: nosniff`; HTML/SVG/XML types are downgraded to `application/octet-stream`.
- Security headers (`X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`) are set in `next.config.ts`.
- Download limits are enforced before content is streamed; links are also checked for expiry on every request.
- For abuse-sensitive deployments, front the API with Cloudflare WAF / Turnstile and tune `MAX_FILE_SIZE_BYTES`.

## License

MIT
