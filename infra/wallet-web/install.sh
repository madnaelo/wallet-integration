#!/bin/bash
# Run from the reviewed bootstrap directory as root, never from a CI archive.
set -euo pipefail
cd "$(dirname "$0")"
[[ "$(hostname)" == shared-apps-micro-babe8488-600f-446d-aed0-c25f56fc152c ]]
[[ -x /opt/wallet-redis/usr/bin/redis-server ]]
for account in wallet-web wallet-redis wallet-publish wallet-unpack; do
  if ! id "$account" >/dev/null 2>&1; then
    useradd --system --user-group --home-dir "/var/lib/$account" --shell /usr/sbin/nologin "$account"
  fi
done
install -d -m 0755 /opt/wallet-control /srv/wallet-web /srv/wallet-web/releases
install -d -m 0700 /etc/wallet-web
install -m 0644 redis.conf preflight.mjs wallet.caddy production.caddy /opt/wallet-control/
install -m 0755 manage.py /opt/wallet-control/manage
install -m 0644 wallet-web@.service wallet-redis.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now wallet-redis.service
systemctl is-active wallet-redis.service
for attempt in {1..10}; do
  if test -S /run/wallet-redis/redis.sock; then break; fi
  sleep 1
done
test -S /run/wallet-redis/redis.sock

# Optional first enrolment or explicit rotation. CI never installs its own key.
if [[ -f wallet-publish.pub ]]; then
  read -r kind key _ <wallet-publish.pub
  [[ "$kind" == ssh-ed25519 && "$key" =~ ^[a-zA-Z0-9+/]{68}$ ]]
  ssh-keygen -lf wallet-publish.pub >/dev/null
  home=/var/lib/wallet-publish
  install -d -o root -g root -m 0755 "$home" "$home/.ssh"
  tmp=$(mktemp -d)
  trap 'rm -rf -- "$tmp"' EXIT
  printf 'from="84.235.254.97",restrict,command="/usr/bin/sudo -n /opt/wallet-control/manage" %s %s\n' "$kind" "$key" >"$tmp/keys"
  printf 'wallet-publish ALL=(root) NOPASSWD: /opt/wallet-control/manage ""\n' >"$tmp/rule"
  chmod 0440 "$tmp/rule"
  visudo -cf "$tmp/rule"
  install -o root -g root -m 0644 "$tmp/keys" "$home/.ssh/authorized_keys"
  install -o root -g root -m 0440 "$tmp/rule" /etc/sudoers.d/wallet-publish
  usermod -s /bin/sh wallet-publish
fi
