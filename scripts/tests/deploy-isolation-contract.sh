#!/usr/bin/env bash
# Literal fragments below are assertions against deployment source files.
# shellcheck disable=SC2016
set -euo pipefail

deploy_script="scripts/deploy/deploy-oci-backend.sh"
release_workflow=".github/workflows/release-production.yml"

bash -n "$deploy_script"

# Exercise the actual route predicate without running any deployment actions.
eval "$(sed -n '/^site_block_has_backend_route() {$/,/^}$/p' "$deploy_script")"
site_block_has_backend_route $'example.test {\n  reverse_proxy wallet-backend:8080\n}'
site_block_has_backend_route $'example.test {\n  reverse_proxy 10.0.0.4:8080 {\n  }\n}'
for invalid in '' 'reverse_proxy wallet-backend:8081' 'reverse_proxy wallet-backend:80800' 'respond 200'; do
  if site_block_has_backend_route "$invalid"; then
    echo "Invalid backend route was accepted: $invalid" >&2
    exit 1
  fi
done
large_site_block="$(printf 'reverse_proxy wallet-backend:8080\n'; printf '# trailing comment %0100000d\n' 0)"
for ((attempt = 0; attempt < 100; attempt++)); do
  site_block_has_backend_route "$large_site_block"
done

grep -Fq 'backend_memory="${BACKEND_MEMORY:-448m}"' "$deploy_script"
grep -Fq 'backend_memory_swap="${BACKEND_MEMORY_SWAP:-768m}"' "$deploy_script"
grep -Fq 'postgres_memory="${POSTGRES_MEMORY:-224m}"' "$deploy_script"
grep -Fq 'postgres_memory_swap="${POSTGRES_MEMORY_SWAP:-384m}"' "$deploy_script"
grep -Fq 'Caddy-sites' "$deploy_script"
grep -Fq 'edge_redirect_healthy' "$deploy_script"
grep -Fq 'caddy_upstream_for_hostname' "$deploy_script"
grep -Fq -- '--header "Host: ${hostname}"' "$deploy_script"
grep -Fq '"http://${upstream}${path}"' "$deploy_script"
grep -Fq '"http://${backend_container}:8080/api/health"' "$deploy_script"
grep -Fq 'fetch_backend_health' "$deploy_script"
grep -Fq 'cp "$caddy_site_backup" "$caddy_site_path"' "$deploy_script"
grep -Fq 'deploy_lock_file="$deploy_lock_dir/deploy.lock"' "$deploy_script"
grep -Fq 'flock -w "$deploy_lock_timeout" 9' "$deploy_script"
grep -Fq 'assert_single_caddy_ingress_network' "$deploy_script"
grep -Fq 'reload_shared_caddy_config' "$deploy_script"
grep -Fq 'normalize_owned_caddy_site' "$deploy_script"
grep -Fq 'run_container ps -a --filter "network=$network_name"' "$deploy_script"
grep -Fq 'run_privileged chcon --reference="$reference_site" "$caddy_site_path"' "$deploy_script"
grep -Fq 'mktemp "$caddy_sites_dir/.wallet-caddy-next.XXXXXX"' "$deploy_script"
grep -Fq 'Wallet deployment will not change ingress networks' "$deploy_script"
grep -Fq 'Using production data volume verified through the owned PostgreSQL container' "$deploy_script"
grep -Fq 'if [ -z "$active_postgres_volume" ]; then' "$deploy_script"
grep -Fq 'database_network_recreated=true' "$deploy_script"
grep -Fq 'Using PostgreSQL'\''s verified private address for the Podman release.' "$deploy_script"
grep -Fq 'Restarting the existing backend after the one-time database-network migration.' "$deploy_script"
grep -Fq 'COHOSTED_HEALTH_URLS=' "$release_workflow"
grep -Fq 'COHOSTED_HEALTH_URL:' "$release_workflow"
grep -Fq 'OCI_UK_HEALTH_MODE' "$release_workflow"
grep -Fq 'trusted_proxies 84.12.183.214/32' "$deploy_script"
grep -Fq 'publish-wallet-web.sh stage' "$release_workflow"
grep -Fq 'publish-wallet-web.sh promote' "$release_workflow"
if grep -Eq 'VERCEL_|deploy-vercel-frontend|vercel[.]app' "$release_workflow"; then
  echo "Wallet production must not depend on the previous hosting provider." >&2
  exit 1
fi
grep -Fq 'Confirm release is still current before deployment' "$release_workflow"
grep -Fq "if: steps.current-release.outputs.proceed == 'true'" "$release_workflow"
grep -Fq "if: needs.deploy.outputs.proceed == 'true'" "$release_workflow"
if [ "$(grep -cF 'OCI_PROXY_NETWORK: reverse-proxy-edge' "$release_workflow")" -lt 2 ]; then
  echo "Wallet production must pin the shared ingress network in every deploy job." >&2
  exit 1
fi
if grep -Eq 'OCI_PROXY_NETWORK:.*(secrets|vars)[.]' "$release_workflow"; then
  echo "A stale repository variable must never select the shared ingress network." >&2
  exit 1
fi

if grep -Eq 'run_container[[:space:]]+(stop|rm)[^#\n]*"\$caddy_container"' "$deploy_script"; then
  echo "Wallet deployment must reload, never stop or replace, shared Caddy." >&2
  exit 1
fi
if grep -Eq '(attach_container_network|detach_container_network)[^#\n]*"\$caddy_container"' "$deploy_script"; then
  echo "Wallet deployment must never change shared Caddy network membership." >&2
  exit 1
fi
if grep -Eq -- '--resolve .*:443:127[.]0[.]0[.]1|--insecure' "$deploy_script"; then
  echo "Shared-edge health must not depend on unsupported local TLS hairpinning." >&2
  exit 1
fi
if grep -Fq 'mktemp "$deploy_path/.wallet-caddy' "$deploy_script"; then
  echo "Atomic Wallet Caddy fragments must be created inside the relabeled sites directory." >&2
  exit 1
fi
if grep -Eq '(docker|podman)[[:space:]]+(system|image|builder|volume|network)[[:space:]]+prune' "$deploy_script"; then
  echo "Wallet deployment must not prune host-wide resources." >&2
  exit 1
fi
postgres_stop_count="$(grep -cF 'run_container stop --time 30 "$postgres_container"' "$deploy_script" || true)"
postgres_hardening_guard_line="$(grep -nF 'if [ "$postgres_needs_recreate" = "true" ]; then' "$deploy_script" | head -n 1 | cut -d: -f1)"
postgres_stop_line="$(grep -nF 'run_container stop --time 30 "$postgres_container"' "$deploy_script" | head -n 1 | cut -d: -f1)"
if [ "$postgres_stop_count" -ne 1 ] || (( postgres_stop_line <= postgres_hardening_guard_line )); then
  echo "PostgreSQL may stop only inside the guarded one-time hardening migration." >&2
  exit 1
fi

site_restore_line="$(grep -nF 'cp "$caddy_site_backup" "$caddy_site_path"' "$deploy_script" | head -n 1 | cut -d: -f1)"
rollback_reload_line="$(grep -nF 'run_container exec "$caddy_container" caddy reload' "$deploy_script" | tail -n 1 | cut -d: -f1)"
if (( site_restore_line >= rollback_reload_line )); then
  echo "Rollback must restore the Wallet site fragment before reloading Caddy." >&2
  exit 1
fi

network_assert_line="$(grep -nF 'assert_single_caddy_ingress_network' "$deploy_script" | tail -n 1 | cut -d: -f1)"
network_reload_line="$(grep -nF 'reload_shared_caddy_config' "$deploy_script" | tail -n 1 | cut -d: -f1)"
cohosted_preflight_line="$(grep -nF 'A cohosted application was unhealthy before Wallet deployment' "$deploy_script" | head -n 1 | cut -d: -f1)"
if (( network_assert_line >= network_reload_line || network_reload_line >= cohosted_preflight_line )); then
  echo "Shared Caddy topology must be asserted and reloaded before the cohosted health preflight." >&2
  exit 1
fi

echo "Wallet cohosted deployment contract passed."

radar_script="scripts/deploy/deploy-oci-radar.sh"
for contract in 'assert_project_container "$name" market-radar' \
  'assert_project_network "$egress" market-radar-egress' \
  '"RADAR_MODE": "research", "RADAR_VENUES": "binance"' \
  '"MARKET_RADAR_LIVE_ENABLED": "false"' \
  '--memory 384m --memory-swap 384m --cpus 0.5' \
  'rollback_radar' 'check_cohosted_health'; do
  grep -Fq -- "$contract" "$radar_script" || { echo "Missing private Radar guard: $contract" >&2; exit 1; }
done
if grep -Eq -- '(--publish|--network host|--privileged|system prune|volume prune|\$proxy_network)' "$radar_script"; then
  echo "Private Radar must not expose ports or mutate shared ingress/resources." >&2
  exit 1
fi
echo "Private Radar deployment isolation contract passed."
