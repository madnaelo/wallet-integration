import { afterEach, describe, expect, it, vi } from "vitest";
import { localRedisCommand } from "./localRedis";

vi.mock("./localRedis", () => ({ localRedisCommand: vi.fn() }));
const local = vi.mocked(localRedisCommand);

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function setup(mirror = false) {
  vi.stubEnv("RATE_LIMIT_REDIS_SOCKET", "/run/wallet-redis/redis.sock");
  vi.stubEnv("RATE_LIMIT_REDIS_FAIL_OPEN", "true");
  vi.stubEnv("RATE_LIMIT_REDIS_REQUIRED", "true");
  vi.stubEnv("RATE_LIMIT_MIGRATION_MIRROR", String(mirror));
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "test-only");
  vi.stubGlobal("fetch", vi.fn());
  return import("./rateLimit");
}

describe("private OCI rate limiting", () => {
  it("uses the private socket exclusively and fails closed even when fallback was requested", async () => {
    const limiter = await setup();
    local.mockResolvedValueOnce("PONG").mockResolvedValueOnce([1, 0]).mockRejectedValueOnce(new Error("closed"));
    expect(await limiter.getRateLimitReadiness()).toEqual({ ready: true, mode: "redis" });
    expect((await limiter.rateLimit("a")).allowed).toBe(true);
    expect((await limiter.rateLimit("a")).unavailable).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([[1, 0, 0, 520], [0, 520, 1, 0], [0, 520, 0, 310]])(
    "enforces both stores while DNS drains", async (a, ttlA, b, ttlB) => {
      const limiter = await setup(true);
      local.mockResolvedValueOnce([a, ttlA]);
      vi.mocked(fetch).mockResolvedValueOnce(Response.json({ result: [b, ttlB] }));
      expect(await limiter.rateLimitMany(["test-ip", "test-wallet"])).toEqual({ allowed: false, retryAfterMs: 520 });
      expect(local.mock.calls[0]![1]).toEqual(JSON.parse(String(vi.mocked(fetch).mock.calls[0]![1]!.body)));
    });

  it("never accepts a degraded migration store", async () => {
    const limiter = await setup(true);
    local.mockResolvedValueOnce("PONG").mockResolvedValueOnce([1, 0]);
    vi.mocked(fetch).mockRejectedValue(new Error("not connected"));
    expect((await limiter.getRateLimitReadiness()).ready).toBe(false);
    expect((await limiter.rateLimit("a")).unavailable).toBe(true);
  });
});
