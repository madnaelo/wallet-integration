#!/usr/bin/env bash
set -euo pipefail
tmp="$(mktemp -d)"
trap 'kill "${first:-}" "${second:-}" 2>/dev/null || true; docker rm -f wallet-redis-test >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
mkdir "$tmp/app"
tar -xzf wallet-web.tar.gz -C "$tmp/app"
cd "$tmp/app"
export RATE_LIMIT_REDIS_SOCKET="$tmp/store.sock" RATE_LIMIT_REDIS_REQUIRED=true RATE_LIMIT_REDIS_FAIL_OPEN=false
export RATE_LIMIT_MAX=2 RATE_LIMIT_WINDOW_MS=3000 RATE_LIMIT_KEY_PEPPER=synthetic-integration-tests-only
export HOSTNAME=127.0.0.1 REQUIRE_ALLOWED_ORIGIN=true CORS_ALLOW_ORIGINS=https://getswapradar.xyz
# Isolated runner only; no Redis port is bound on any network interface.
docker run -d --name wallet-redis-test --network none --user "$(id -u):$(id -g)" -v "$tmp:/sock" \
  redis:7-alpine@sha256:7f7d30b7fdd09467bac58198a1f166dd69789d348d4fe859cccb20e0cf287fbe \
  redis-server --port 0 --unixsocket /sock/store.sock --save '' --maxmemory-policy noeviction >/dev/null
PORT=18731 ./node server.js &
first=$!
PORT=18732 ./node server.js &
second=$!
for port in 18731 18732; do
  curl --fail --retry-connrefused --retry 6 --max-time 10 "http://127.0.0.1:$port/api/health" | grep -q '"mode":"redis"'
done
request() {
  curl -sS --max-time 5 -o /dev/null -w '%{http_code}' -H 'Origin: https://getswapradar.xyz' \
    "http://127.0.0.1:$1/api/quote?takerAddress=fixture"
}
[[ "$(request 18731)" == 400 && "$(request 18732)" == 400 && "$(request 18731)" == 429 ]]
sleep 4
[[ "$(request 18732)" == 400 ]]
docker stop -t 2 wallet-redis-test >/dev/null
[[ "$(request 18731)" == 503 ]]
sleep 3
[[ "$(curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:18731/api/health)" == 503 ]]
