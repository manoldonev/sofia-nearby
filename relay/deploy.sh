#!/bin/sh
# Deploys with the narrow API token kept in the macOS Keychain (Workers Scripts edit and
# Account Settings read on this one account), never a login token on disk. Wrangler and its
# dependencies come from the lockfile, installed without running their install scripts.
set -eu
cd "$(dirname "$0")"
npm test --prefix .. --silent
npm ci --ignore-scripts --silent
CLOUDFLARE_API_TOKEN="$(security find-generic-password -a "$USER" -s sofia-nearby-cloudflare -w)"
export CLOUDFLARE_API_TOKEN
exec npx --no-install wrangler deploy
