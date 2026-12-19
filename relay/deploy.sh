#!/bin/sh
# Deploys with the narrow API token kept in the macOS Keychain (Workers Scripts edit and
# Account Settings read on this one account), never a login token on disk. Wrangler is pinned
# to an exact version, so a deploy never pulls whatever npm serves as the latest.
set -eu
cd "$(dirname "$0")"
npm test --prefix .. --silent
CLOUDFLARE_API_TOKEN="$(security find-generic-password -a "$USER" -s sofia-nearby-cloudflare -w)"
export CLOUDFLARE_API_TOKEN
exec npx --yes wrangler@4.176.0 deploy
