"""Bounded, non-transactional same-host smoke/load check, before public DNS."""
import concurrent.futures
import http.client
import json
from pathlib import Path
import socket
import ssl
import statistics
import time

HOST = "wallet.84-12-183-214.sslip.io"
SIBLING = "arcloom.84-12-183-214.sslip.io"
CONTEXT = ssl.create_default_context()
SLOT = Path("/srv/wallet-web/active").read_text()
assert SLOT in ("18731", "18732")
CG = Path("/sys/fs/cgroup/system.slice/system-wallet\\x2dweb.slice") / f"wallet-web@{SLOT}.service"
REDIS = Path("/sys/fs/cgroup/system.slice/wallet-redis.service")


def read(path):
    return dict(line.split()[:2] for line in path.read_text().splitlines() if len(line.split()) >= 2)


def available():
    return int(read(Path("/proc/meminfo"))["MemAvailable:"]) // 1024


def req(path, host=HOST, expected=200):
    start = time.monotonic()
    conn = http.client.HTTPSConnection(host, timeout=6, context=CONTEXT)
    conn.sock = CONTEXT.wrap_socket(socket.create_connection(("127.0.0.1", 443), timeout=4), server_hostname=host)
    try:
        conn.request("GET", path, headers={"Origin": "https://getswapradar.xyz", "Accept-Encoding": "gzip"})
        response = conn.getresponse()
        size = len(response.read())
        if response.status != expected or size == 0:
            raise RuntimeError(f"{host}{path}: HTTP {response.status}, {size} bytes")
        return round(1000 * (time.monotonic() - start), 2)
    finally:
        conn.close()


def summary(sample):
    return {"count": len(sample), "medianMs": statistics.median(sample),
            "p95Ms": sorted(sample)[int((len(sample)-1)*0.95)], "maxMs": max(sample)}


def cpu():
    return int(read(CG / "cpu.stat")["usage_usec"])


def events():
    return [read(c / "memory.events") for c in (CG, REDIS)]


def main():
    paths = ["/", "/swap", "/business", "/market-radar", "/demo", "/contact", "/api/health",
             "/backend/api/health", "/backend/api/features", "/manifest.webmanifest", "/og-image.png",
             "/guides/add-swaps-to-a-wallet", "/fees", "/terms", "/api/health"]
    baseline = [req("/healthz", SIBLING) for _ in range(8)]
    before = events()
    initial = cpu()
    start = time.monotonic()
    floor = available()
    sibling = []
    samples = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for i in range(60):
            floor = min(floor, available())
            if floor < 200 or events() != before:
                raise RuntimeError("Resource guard tripped")
            burst = [pool.submit(req, paths[(3*i+j) % len(paths)]) for j in range(3)]
            if i % 5 == 0:
                burst.append(pool.submit(req, "/api/tokens?chainId=1"))
                burst.append(pool.submit(req, "/api/quote", HOST, 400))
            sibling.append(req("/healthz", SIBLING))
            samples.extend(job.result() for job in burst)
            time.sleep(max(0, start+i+1-time.monotonic()))
    elapsed = time.monotonic()-start
    print(json.dumps({"duration": round(elapsed, 2), "wallet": summary(samples),
                      "siblingBaseline": summary(baseline), "siblingDuring": summary(sibling),
                      "minimumAvailableMiB": floor, "walletCpuPctOfCore": round((cpu()-initial)/elapsed/10000, 2),
                      "peakMiB": [int((c / "memory.peak").read_text()) // 1048576 for c in (CG, REDIS)],
                      "memoryEventsBefore": before, "memoryEventsAfter": events(),
                      "swapTotalKiB": int(read(Path("/proc/meminfo"))["SwapTotal:"])}))


if __name__ == "__main__":
    main()
