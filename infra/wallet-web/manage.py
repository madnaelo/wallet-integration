#!/usr/bin/python3 -I
"""Wallet-only forced command. Never execute release content as root."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import pwd
import re
import resource
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import time

BASE = Path("/srv/wallet-web")
CONTROL = Path("/opt/wallet-control")
RELEASES = BASE / "releases"
SITE = Path("/etc/caddy/sites-enabled/wallet.caddy")
HOST = "wallet.84-12-183-214.sslip.io"
SLOTS = ("18731", "18732")


def run(*args, **kwargs):
    return subprocess.run(args, check=True, timeout=60, **kwargs)


def http(url, *options):
    return run("curl", "--fail", "--silent", "--show-error", "--max-time", "8",
               *options, url, stdout=subprocess.PIPE).stdout


def sibling():
    name = "arcloom.84-12-183-214.sslip.io"
    result = json.loads(http(f"https://{name}/healthz", "--resolve", f"{name}:443:127.0.0.1"))
    if result["service"] != "arcloom" or not result["revision"]:
        raise RuntimeError("Sibling health failed")


def healthy(origin, sha, *options):
    for _ in range(20):
        try:
            b = json.loads(http(origin + "/api/health", *options))
            if (b["status"] == "ok" and b["build"]["commit"] == sha
                    and b["dependencies"]["rateLimit"] == {"mode": "redis", "ready": True}):
                return
        except (subprocess.CalledProcessError, ValueError, KeyError):
            pass
        time.sleep(1)
    raise RuntimeError("Wallet health or release identity failed")


def slot_sha(port):
    target = (BASE / port).resolve(strict=True)
    if target.parent != RELEASES or not re.fullmatch("[a-f0-9]{40}(?:-[a-f0-9]{64})?", target.name):
        raise RuntimeError("Invalid release path")
    return target.name[:40]


def receive(sha, digest):
    with tempfile.TemporaryFile(dir=BASE) as archive:
        count = 0
        h = hashlib.sha256()
        while chunk := sys.stdin.buffer.read(1024 * 1024):
            count += len(chunk)
            if count > 128 * 1024 * 1024:
                raise RuntimeError("Bundle too large")
            h.update(chunk)
            archive.write(chunk)
        if h.hexdigest() != digest:
            raise RuntimeError("Bundle digest mismatch")
        target = RELEASES / f"{sha}-{digest}"
        if target.exists():
            if (target / ".digest").read_text() != digest:
                raise RuntimeError("Refusing to replace immutable release")
            return target
        if shutil.disk_usage(BASE).free < 2 * 1024**3:
            raise RuntimeError("Insufficient disk space")
        unpack = Path(tempfile.mkdtemp(dir=RELEASES))
        try:
            account = pwd.getpwnam("wallet-unpack")
            os.chown(unpack, account.pw_uid, account.pw_gid)
            archive.seek(0)
            pid = os.fork()
            if pid == 0:
                try:
                    os.setgroups([])
                    os.setgid(account.pw_gid)
                    os.setuid(account.pw_uid)
                    resource.setrlimit(resource.RLIMIT_AS, (160 * 1024**2, 160 * 1024**2))
                    resource.setrlimit(resource.RLIMIT_CPU, (90, 90))
                    total = 0
                    with tarfile.open(fileobj=archive, mode="r|gz") as tf:
                        for index, entry in enumerate(tf):
                            total += entry.size
                            if index > 50000 or total > 550 * 1024**2 or not (entry.isfile() or entry.isdir()):
                                raise ValueError("Unsupported bundle entry")
                            tf.extract(entry, path=unpack, filter="data")
                    os._exit(0)
                except Exception as exc:
                    print("Unpack failed:", type(exc).__name__, file=sys.stderr)
                    os._exit(1)
            if os.waitpid(pid, 0)[1] != 0:
                raise RuntimeError("Unpack rejected")
            if (unpack / "build.json").stat().st_size > 16384 or json.loads(
                    (unpack / "build.json").read_text())["NEXT_PUBLIC_APP_VERSION"] != sha:
                raise RuntimeError("Wrong build revision")
            (unpack / ".digest").write_text(digest)
            run("chown", "-Rh", "root:wallet-web", unpack)
            run("chmod", "-R", "u=rwX,g=rX,o=", unpack)
            unpack.rename(target)
            return target
        finally:
            if unpack.exists():
                shutil.rmtree(unpack)


def unit(port):
    return f"wallet-web@{port}.service"


def stage(port, sha, digest):
    target = receive(sha, digest)
    sibling()
    if int(Path("/proc/meminfo").read_text().split("MemAvailable:")[1].split()[0]) < 310 * 1024:
        raise RuntimeError("Insufficient memory to start candidate")
    run("systemctl", "stop", unit(port))
    link = BASE / port
    prior = link.resolve(strict=True) if link.is_symlink() else None
    link.unlink(missing_ok=True)
    link.symlink_to(target)
    try:
        run("systemctl", "start", unit(port))
        origin = "http://127.0.0.1:" + port
        healthy(origin, sha)
        for path in ["/", "/swap", "/business", "/demo", "/backend/api/health"]:
            http(origin + path)
        sibling()
        if int(Path("/proc/meminfo").read_text().split("MemAvailable:")[1].split()[0]) < 200 * 1024:
            raise RuntimeError("Candidate headroom too low")
    except Exception:
        link.unlink()
        if prior:
            link.symlink_to(prior)
        raise
    finally:
        run("systemctl", "stop", unit(port))
    print("Staged", sha, port)


def reload_site(content):
    if content is None:
        SITE.unlink(missing_ok=True)
    else:
        with tempfile.NamedTemporaryFile(dir=SITE.parent, delete=False) as f:
            f.write(content)
            os.fchmod(f.fileno(), 0o644)
        os.replace(f.name, SITE)
    run("caddy", "validate", "--config", "/etc/caddy/Caddyfile")
    run("systemctl", "reload", "caddy")


def switch(port, old, sha):
    sibling()
    if slot_sha(port) != sha:
        raise RuntimeError("Wrong staged revision")
    if old != port and int(Path("/proc/meminfo").read_text().split("MemAvailable:")[1].split()[0]) < 310 * 1024:
        raise RuntimeError("Insufficient headroom for overlap")
    previous = SITE.read_bytes() if SITE.exists() else None
    content = (CONTROL / "wallet.caddy").read_text()
    if (BASE / "production-enabled").is_file():
        content += "\n" + (CONTROL / "production.caddy").read_text()
    content = content.replace("WALLET_PORT", port).encode()
    if not previous and old:
        raise RuntimeError("Missing active site")
    changed = False
    try:
        run("systemctl", "start", unit(port))
        healthy("http://127.0.0.1:" + port, sha)
        with open("/run/lock/oci-shared-deploy.lock", "a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            if (SITE.read_bytes() if SITE.exists() else None) != previous:
                raise RuntimeError("Site was modified concurrently")
            try:
                changed = True
                reload_site(content)
                healthy("https://" + HOST, sha, "--resolve", f"{HOST}:443:127.0.0.1")
                if (BASE / "production-enabled").is_file():
                    healthy("https://getswapradar.xyz", sha, "--resolve", "getswapradar.xyz:443:127.0.0.1")
                    redirect = http("https://www.getswapradar.xyz/demo", "--resolve",
                                    "www.getswapradar.xyz:443:127.0.0.1", "-o", "/dev/null",
                                    "-w", "%{response_code} %{redirect_url}")
                    if redirect != b"308 https://getswapradar.xyz/demo":
                        raise RuntimeError("Unexpected www redirect")
                sibling()
                run("systemctl", "enable", unit(port))
                (BASE / "active.next").write_text(port)
                (BASE / "active.next").replace(BASE / "active")
            except Exception:
                if changed:
                    reload_site(previous)
                raise
    except Exception:
        if old != port:
            run("systemctl", "disable", "--now", unit(port))
        raise
    if old and old != port:
        time.sleep(3)
        run("systemctl", "disable", "--now", unit(old))
    keep = {(BASE / s).resolve().name for s in SLOTS if (BASE / s).is_symlink()}
    for folder in RELEASES.iterdir():
        if re.fullmatch("[a-f0-9]{40}(?:-[a-f0-9]{64})?", folder.name) and folder.name not in keep and not folder.is_symlink():
            shutil.rmtree(folder)
    print("Serving", sha, port)


def main():
    signal.alarm(360)
    line = sys.stdin.buffer.readline(160).decode("ascii")
    match = re.fullmatch(r"(stage|promote|rollback|check) ([0-9a-f]{40})(?: ([0-9a-f]{64}))?\n", line)
    if not match:
        raise ValueError("Invalid release command")
    action, sha, digest = match.groups()
    with open("/run/lock/wallet-web-release.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        old = (BASE / "active").read_text() if (BASE / "active").exists() else None
        if old and old not in SLOTS:
            raise RuntimeError("Unknown active slot")
        port = SLOTS[1] if old == SLOTS[0] else SLOTS[0]
        if action == "check":
            sibling()
            healthy("http://127.0.0.1:" + old, sha)
        elif action == "stage" and digest:
            stage(port, sha, digest)
        elif action == "promote" and digest:
            target = RELEASES / f"{sha}-{digest}"
            if old and (BASE / old).resolve() == target:
                healthy("http://127.0.0.1:" + old, sha)
                sibling()
                return
            if (BASE / port).resolve() != target:
                raise RuntimeError("Digest does not match staged bundle")
            switch(port, old, sha)
        elif action == "rollback" and not digest:
            switch(port, old, sha)
        else:
            raise ValueError("Invalid command arguments")


if __name__ == "__main__":
    main()
