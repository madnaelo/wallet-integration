import { env } from "@/lib/server/env";
import { createHmac } from "crypto";
import { localRedisCommand } from "./localRedis";

type Bucket = {
  count: number;
  resetAt: number;
};

type RateLimitDecision = { allowed: boolean; retryAfterMs: number; unavailable?: boolean };
type RateLimitPolicy = { maxRequests?: number; windowMs?: number };
type RateLimitReadiness = { ready: boolean; mode: "redis" | "memory" };

type RedisResponse = {
  result?: unknown;
  error?: string;
};

const RATE_LIMIT_SCRIPT = `
local max_requests = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])

for _, key in ipairs(KEYS) do
  local count = redis.call("INCR", key)
  if count == 1 then
    redis.call("PEXPIRE", key, window_ms)
  end
  if count > max_requests then
    local ttl = redis.call("PTTL", key)
    if ttl < 0 then
      ttl = window_ms
    end
    return {0, ttl}
  end
end

return {1, 0}
`;

const buckets = new Map<string, Bucket>();
const MAX_MEMORY_BUCKETS = 50_000;
const READINESS_CACHE_MS = 60_000;
let lastSweepAt = 0;
let redisReadiness: { expiresAt: number; result: Promise<boolean> } | undefined;

export async function rateLimit(key: string, policy?: RateLimitPolicy): Promise<RateLimitDecision> {
  return rateLimitMany([key], policy);
}

export async function rateLimitMany(
  keys: string[],
  policy: RateLimitPolicy = {}
): Promise<RateLimitDecision> {
  const uniqueKeys = [...new Set(keys.map((key) => key.trim()).filter(Boolean))];
  const windowMs = normalizedWindowMs(policy.windowMs);
  const maxRequests = normalizedMaxRequests(policy.maxRequests);
  if (uniqueKeys.length === 0) {
    return { allowed: false, retryAfterMs: windowMs, unavailable: true };
  }

  const redisConfigured = hasRedisConfiguration();
  if ((env.RATE_LIMIT_REDIS_REQUIRED || env.RATE_LIMIT_MIGRATION_MIRROR || env.RATE_LIMIT_REDIS_SOCKET) && !redisConfigured) {
    return { allowed: false, retryAfterMs: windowMs, unavailable: true };
  }
  if (redisConfigured) {
    try {
      return await redisRateLimitMany(uniqueKeys, maxRequests, windowMs);
    } catch (error) {
      if (env.RATE_LIMIT_REDIS_SOCKET || !env.RATE_LIMIT_REDIS_FAIL_OPEN) {
        return { allowed: false, retryAfterMs: windowMs, unavailable: true };
      }
      console.error({
        event: "rate_limit_redis_failed",
        fallback: "memory",
        errorType: error instanceof Error ? error.name : "UnknownError"
      });
    }
  }
  return memoryRateLimitMany(uniqueKeys, maxRequests, windowMs);
}

function memoryRateLimitMany(keys: string[], max: number, windowMs: number): RateLimitDecision {
  const now = Date.now();
  sweepExpiredBuckets(now);

  for (const key of keys) {
    const bucket = buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      if (!bucket && buckets.size >= MAX_MEMORY_BUCKETS) {
        return { allowed: false, retryAfterMs: windowMs };
      }
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      continue;
    }

    if (bucket.count >= max) {
      return { allowed: false, retryAfterMs: Math.max(0, bucket.resetAt - now) };
    }
    bucket.count += 1;
  }
  return { allowed: true, retryAfterMs: 0 };
}

async function redisRateLimitMany(
  keys: string[],
  max: number,
  windowMs: number
): Promise<RateLimitDecision> {
  const redisKeys = keys.map(
    (key) => `${env.RATE_LIMIT_REDIS_PREFIX}:rl:${hashKey(key)}`
  );

  const results = await sendRedisCommands([
    "EVAL", RATE_LIMIT_SCRIPT, redisKeys.length, ...redisKeys, max, windowMs
  ]);
  // During DNS overlap, old clients still hit the original limiter. Neither
  // store can grant an exception to a refusal from the other one.
  const decisions = results.map(parseRedisDecision);
  return decisions.reduce((a, b) => b.retryAfterMs > a.retryAfterMs ? b : a);
}

function parseRedisDecision(result: unknown): RateLimitDecision {
  if (!Array.isArray(result) || result.length !== 2) {
    throw new Error("Redis rate limiter returned an invalid result");
  }

  const [allowed, retryAfterMs] = result;
  if ((allowed !== 0 && allowed !== 1) || !Number.isSafeInteger(retryAfterMs) || retryAfterMs < 0) {
    throw new Error("Redis rate limiter returned an invalid decision");
  }
  return {
    allowed: allowed === 1,
    retryAfterMs: allowed === 1 ? 0 : Math.max(1, retryAfterMs)
  };
}

function sendRedisCommands(command: (string | number)[]): Promise<unknown[]> {
  const calls: Promise<unknown>[] = [];
  if (env.RATE_LIMIT_REDIS_SOCKET) calls.push(localRedisCommand(env.RATE_LIMIT_REDIS_SOCKET, command));
  if (!env.RATE_LIMIT_REDIS_SOCKET || env.RATE_LIMIT_MIGRATION_MIRROR) calls.push(restCommand(command));
  return Promise.all(calls);
}

async function restCommand(command: (string | number)[]): Promise<unknown> {
  const response = await fetch(env.UPSTASH_REDIS_REST_URL.replace(/\/+$/, ""), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.UPSTASH_REDIS_REST_TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(command),
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(2_500)
  });

  if (!response.ok) {
    throw new Error(`Redis rate limiter returned HTTP ${response.status}`);
  }

  const payload = await response.json() as RedisResponse;
  if (!payload || typeof payload !== "object" || payload.error) {
    throw new Error("Redis command returned an invalid response");
  }
  return payload.result;
}

function hashKey(key: string): string {
  return createHmac("sha256", env.RATE_LIMIT_KEY_PEPPER).update(key).digest("hex");
}

export async function getRateLimitReadiness(): Promise<RateLimitReadiness> {
  if (!hasRedisConfiguration()) {
    return { ready: !env.RATE_LIMIT_REDIS_REQUIRED && !env.RATE_LIMIT_MIGRATION_MIRROR && !env.RATE_LIMIT_REDIS_SOCKET, mode: "memory" };
  }

  const now = Date.now();
  if (!redisReadiness || now >= redisReadiness.expiresAt) {
    // Share concurrent probes and cache failures too, so health polling stays bounded.
    redisReadiness = {
      expiresAt: now + (env.RATE_LIMIT_REDIS_SOCKET ? 2_000 : READINESS_CACHE_MS),
      result: sendRedisCommands(["PING"]).then(results => results.every(result => result === "PONG"), () => false)
    };
  }
  return { ready: await redisReadiness.result, mode: "redis" };
}

function hasRedisConfiguration(): boolean {
  const rest = Boolean(env.UPSTASH_REDIS_REST_URL.trim() && env.UPSTASH_REDIS_REST_TOKEN.trim());
  if (env.RATE_LIMIT_MIGRATION_MIRROR) return Boolean(env.RATE_LIMIT_REDIS_SOCKET && rest);
  return Boolean(env.RATE_LIMIT_REDIS_SOCKET || rest);
}

function normalizedWindowMs(value = env.RATE_LIMIT_WINDOW_MS): number {
  return Math.max(1_000, Math.min(3_600_000, Math.round(value)));
}

function normalizedMaxRequests(value = env.RATE_LIMIT_MAX): number {
  return Math.max(1, Math.min(10_000, Math.round(value)));
}

function sweepExpiredBuckets(now: number) {
  if (buckets.size < 1_000 && now - lastSweepAt < 60_000) return;
  lastSweepAt = now;

  for (const [key, bucket] of buckets.entries()) {
    if (now >= bucket.resetAt) buckets.delete(key);
  }
}
