#!/usr/bin/env bash
# Runs on an isolated GitHub runner. The target key only accepts a framed Wallet release.
set -euo pipefail
umask 077
[[ "$RELEASE_SHA" =~ ^[0-9a-f]{40}$ && "$BUNDLE_DIGEST" =~ ^[0-9a-f]{64}$ ]]
[[ "$OCI_SSH_USER" =~ ^[a-z_][a-z0-9_-]*$ && "$OCI_SSH_HOST" == 84.235.254.97 && "$OCI_SSH_PORT" == 22 ]]
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
printf '%s\n' "$OCI_SSH_PRIVATE_KEY" | tr -d '\r' > "$tmp/jump"
printf '%s\n' "$WALLET_WEB_SSH_KEY" | tr -d '\r' > "$tmp/target"
printf '%s\n' "$OCI_SSH_KNOWN_HOSTS" > "$tmp/known"
printf '%s\n' '84.12.183.214 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHCpzZe2fW6Vp0Yn3EZVZ9kE+nAVAo8eUCcXa7Khrm4B' >> "$tmp/known"
unset OCI_SSH_PRIVATE_KEY WALLET_WEB_SSH_KEY
cat > "$tmp/config" <<EOF
Host *
  BatchMode yes
  IdentitiesOnly yes
  StrictHostKeyChecking yes
  UserKnownHostsFile $tmp/known
  GlobalKnownHostsFile /dev/null
  ConnectTimeout 20
  ServerAliveInterval 15
  ForwardAgent no
Host wallet-jump
  HostName $OCI_SSH_HOST
  User $OCI_SSH_USER
  IdentityFile $tmp/jump
Host wallet-target
  HostName 84.12.183.214
  User wallet-publish
  IdentityFile $tmp/target
  ProxyJump wallet-jump
EOF

case "$1" in
  stage)
    [[ "$BUNDLE_NAME" =~ ^wallet-web-${RELEASE_SHA}-[0-9]+$ ]]
    gh run download "$GITHUB_RUN_ID" --name "$BUNDLE_NAME" -D "$tmp/package"
    bundle="$tmp/package/wallet-web.tar.gz"
    printf '%s  %s\n' "$BUNDLE_DIGEST" "$bundle" | sha256sum --check --strict -
    { printf 'stage %s %s\n' "$RELEASE_SHA" "$BUNDLE_DIGEST"; cat "$bundle"; } | ssh -F "$tmp/config" -T wallet-target
    ;;
  promote)
    printf 'promote %s %s\n' "$RELEASE_SHA" "$BUNDLE_DIGEST" | ssh -F "$tmp/config" -T wallet-target
    printf 'check %s\n' "$RELEASE_SHA" | ssh -F "$tmp/config" -T wallet-target
    ;;
  *) exit 2 ;;
esac
