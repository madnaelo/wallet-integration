# Wallet production on OCI

The public origin stays https://getswapradar.xyz. Only Wallet web and its
private rate limiter run on 84.12.183.214. The Java API, PostgreSQL volume,
private Radar, backup timer and Object Storage remain on 84.235.254.97.
Do not remove the old shared Caddy or either ingress network.

## Provisioning (host operator, not CI)

- Use Ubuntu 24.04 amd64. Extract signed Ubuntu redis-server, redis-tools,
  libatomic1, libjemalloc2 and liblzf1 packages beneath /opt/wallet-redis.
  Refresh these packages as part of OS patching. Do not enable a public Redis.
- Review and install this directory with sudo bash install.sh. For first
  enrolment only, include wallet-publish.pub (the Ed25519 public half of
  the production environment secret WALLET_WEB_SSH_KEY). The account accepts
  only framed release commands via the old OCI host. Keep the host keys pinned.
- Provision /etc/wallet-web/runtime.env as root:root 0600, without a checkout
  or deploy credentials. Match preflight.mjs and next.config.mjs; require
  RATE_LIMIT_REDIS_SOCKET=/run/wallet-redis/redis.sock, the existing HMAC
  pepper, fail-open false, and the same canonical site, 0x policy and public
  build variables. The release does not upload or overwrite secrets.
- Set repository variables WALLET_PUBLIC_REOWN_ID and WALLET_PUBLIC_VAPID to
  the existing public values. The worker uses two alternating loopback ports,
  one active except for a short verified promotion overlap. Redis is shared by
  both slots, persists counters to AOF, and rejects writes on exhaustion.
- The release is built on a GitHub runner, not on either Micro. CI stages by
  digest before backend rollout. Promotion requires the same digest, healthy
  limiter, matching SHA, healthy Arcloom and validated Caddy reload under
  /run/lock/oci-shared-deploy.lock. The API deployment separately uses the
  old host application-platform lock. OCI_UK_HEALTH_MODE defaults to checking
  the UK API; only set it to retired under an agreed UK maintenance hold.
  It never removes ingress checks or changes Caddy network membership.

## Switching traffic and rollback

1. Keep /srv/wallet-web/production-enabled absent for private staging.
   Only /api/health on wallet.84-12-183-214.sslip.io should be public.
   During the cutover point PRODUCTION_FRONTEND_HEALTH_URL to that endpoint
   while checking the previous public origin independently. Normal value:
   https://getswapradar.xyz/api/health.
2. Check capacity and rollback before switching traffic. Bootstrap valid TLS
   for both names. Set the production marker only on the reviewed host,
   then promote the tested bundle with apex/www certificate checks. Verify
   both via curl --resolve before switching only the two website records.
3. During DNS overlap use a root-only /etc/wallet-web/mirror.env with
   RATE_LIMIT_MIGRATION_MIRROR=true and the previous REST credentials.
   Either limit or outage denies a request. Wait for the previous DNS TTL
   and full limiter window, verify old traffic drained, remove mirror.env,
   then perform a guarded slot handoff. Verify local-only readiness, restore
   the canonical monitor URL, and verify the public build again.
4. The local operator can pipe a single line to sudo /opt/wallet-control/manage:
   check SHA, rollback PRIOR_SHA, or promote SHA SHA256. For stage, send
   stage SHA SHA256 followed by a newline and the exact tar.gz on stdin.
   Rollback targets the other verified slot. Check the active port in
   /srv/wallet-web/active and readlink -f /srv/wallet-web/{18731,18732}.
   Retain prior artifacts: a subsequent stage reuses the inactive slot.
   Never restore a previous hosting origin without aligning limiter state,
   CORS, security and provider policy. Do not remove old resources at cutover.

## Measured envelope, not a production throughput guarantee

2026-12-12, two OCI AMD Micros, web candidate 59341ee. Mixed loopback
HTTPS (scripts/ops/wallet-web-load.py): 204 responses in 60 seconds,
p95 381 ms, 500 MiB minimum available, 6.65% of a core for Wallet, 97/6 MiB
web/Redis peaks, no swap or OOM. Synchronized bursts inflated sibling p95
from 51 to 176 ms. With reduced web CPU weight/priority, a second 180-request
off-host exercise through the SSH tunnel produced p95 453 ms; external
Arcloom health p95 203 ms before and during, 156 ms after. Web peak 144 MiB.
Recheck headroom, health, swap and restart counters before each cutover.
Stop at less than 200 MiB available or significant sibling degradation.
