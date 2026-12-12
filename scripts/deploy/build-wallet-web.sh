#!/usr/bin/env bash
set -euo pipefail
[[ "$NEXT_PUBLIC_APP_VERSION" =~ ^[0-9a-f]{40}$ && "$(git rev-parse HEAD)" == "$NEXT_PUBLIC_APP_VERSION" ]]
[[ "$NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID" =~ ^[0-9a-f]{32}$ && "${#NEXT_PUBLIC_VAPID_PUBLIC_KEY}" == 87 ]]
[[ "$(uname -m)" == x86_64 && "$(uname -s)" == Linux ]]
export NEXT_PUBLIC_COMMIT_TIMESTAMP
NEXT_PUBLIC_COMMIT_TIMESTAMP=$(git show -s --format=%cI HEAD)
npm ci --ignore-scripts
node scripts/check-npm-audit.mjs
npm run preflight:demo
npm run build
bundle=.next/standalone
test -s "$bundle/server.js"
cp -a public "$bundle/"
cp -a .next/static "$bundle/.next/"
cp next.config.mjs "$bundle/"
install -Dm644 config/provider-commercial-policy.json "$bundle/config/provider-commercial-policy.json"
install -m755 "$(command -v node)" "$bundle/node"
node --input-type=module <<'NODE'
import {writeFileSync} from "node:fs";
const names = ["NEXT_PUBLIC_APP_VERSION","NEXT_PUBLIC_COMMIT_TIMESTAMP","NEXT_PUBLIC_SITE_URL",
 "NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID","NEXT_PUBLIC_VAPID_PUBLIC_KEY","NEXT_PUBLIC_ALLOWED_CHAIN_IDS",
 "NEXT_PUBLIC_BACKEND_BASE_URL","NEXT_PUBLIC_DISALLOW_MAINNET","BACKEND_PROXY_TARGET"];
writeFileSync(".next/standalone/build.json",JSON.stringify(Object.fromEntries(names.map(k=>[k,process.env[k]]))));
NODE
if find "$bundle" -name '.env*' -print -quit | grep -q .; then
  echo "Refusing environment file in standalone package" >&2
  exit 1
fi
tar -C "$bundle" -czf wallet-web.tar.gz .
sha256sum wallet-web.tar.gz
printf 'digest=%s\n' "$(sha256sum wallet-web.tar.gz | cut -d' ' -f1)" >> "$GITHUB_OUTPUT"
