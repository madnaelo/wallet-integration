#!/usr/bin/env bash
# The first OCI frontend release may keep the verified API, and only for
# the direct child of an explicitly pinned parent with identical service code.
set -euo pipefail
sha=$1
base=${WALLET_WEB_ONLY_PARENT:-}
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
git cat-file -e "$sha^{commit}"
if [[ -n "$base" ]]; then
  [[ "$base" =~ ^[0-9a-f]{40}$ ]]
  if [[ "$(git rev-parse "$sha^1")" == "$base" ]]; then
    git diff --exit-code --quiet "$base" "$sha" -- backend services src/market-radar tsconfig.radar.json
    sha=$base
  fi
fi
printf '%s\n' "$sha"
