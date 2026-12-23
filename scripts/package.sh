#!/usr/bin/env bash
set -euo pipefail

# Only runtime processes should have credentials. Build from a clean checkout.
export OPENAI_API_KEY="" POSTGRES_URL="" NEXT_TELEMETRY_DISABLED=1
export FM_HOSTED="" FM_HOSTED_KEY="" FM_DAILY_LIMIT="" FM_WEEKLY_LIMIT=""
unset FM_APPROVED_LIMITS
FM_STANDALONE=1 npm run build

# Next's server trace omits browser assets. Include them in the archive.
test -f .next/standalone/server.js
cp -R public .next/standalone/
cp -R .next/static .next/standalone/.next/
mkdir -p build
tar --exclude='.env*' -czf build/openai-fm.tar.gz -C .next/standalone .
(
  cd build
  sha256sum openai-fm.tar.gz > openai-fm.tar.gz.sha256
)

# An isolated directory prevents the app from importing the checkout's
# node_modules or silently reading its public files.
unpacked=$(mktemp -d)
trap 'rm -rf -- "$unpacked"' EXIT
tar -xzf build/openai-fm.tar.gz -C "$unpacked"
FM_TEST_HOSTED=0 FM_BUNDLE_DIR="$unpacked" npm run test:e2e
FM_TEST_HOSTED=1 FM_BUNDLE_DIR="$unpacked" npm run test:e2e
