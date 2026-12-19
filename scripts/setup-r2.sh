#!/usr/bin/env bash
# Create the Cloudflare R2 bucket used by Drift.
# Requires: npx wrangler login (or CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID set).
set -euo pipefail

BUCKET="${R2_BUCKET:-drift-send}"

echo "==> Using bucket name: $BUCKET"
echo "==> Checking wrangler auth..."
if ! npx wrangler whoami >/dev/null 2>&1; then
  echo "Not logged in. Running 'npx wrangler login'..."
  npx wrangler login
fi

echo "==> Ensuring R2 is enabled / bucket exists..."
npx wrangler r2 bucket create "$BUCKET" 2>&1 || echo "(Bucket may already exist — continuing.)"

npx wrangler r2 bucket list

cat <<EOF

Bucket "$BUCKET" is ready.

Next: create an R2 S3 API token in the Cloudflare dashboard:
  Cloudflare Dashboard -> R2 Object Storage -> Manage R2 API Tokens -> Create API Token
  Permissions: "Object Read & Write", scoped to bucket "$BUCKET".

Then set these on Vercel (and in .env.local for local dev against R2):
  R2_ACCOUNT_ID=<your Cloudflare account ID>
  R2_ACCESS_KEY_ID=<token Access Key ID>
  R2_SECRET_ACCESS_KEY=<token Secret Access Key>
  R2_BUCKET=$BUCKET
EOF
