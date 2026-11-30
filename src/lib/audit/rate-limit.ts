export interface RateLimitRedisClient {
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<unknown>;
}

// Rate limits
export const PER_IP_LIMIT = 10; // audits per IP per window (accommodates office NAT/VPN and multi-domain tests)
export const PER_IP_WINDOW = 86400; // 24 hours in seconds
const GLOBAL_LIMIT = 50; // audits per global window (shared in Redis)
const GLOBAL_WINDOW = 3600; // 1 hour in seconds

/**
 * Conservative per-instance global cap when Redis is unavailable.
 * Keeps paid DataForSEO spend bounded even if multiple warm lambdas exist,
 * while unblocking legitimate /ai-audit submissions during a Redis outage.
 */
export const FALLBACK_GLOBAL_LIMIT = 15;
const MAX_FALLBACK_IP_ENTRIES = 1000;

const GLOBAL_LIMIT_MESSAGE = 'Service is temporarily busy. Please try again in a few minutes.';

function perIpLimitMessage(limit: number): string {
  return `Rate limit exceeded. Maximum ${limit} audits per 24 hours. Try again later.`;
}

interface CounterWindow {
  count: number;
  resetAt: number;
}

export interface MemoryRateLimiter {
  check(ip: string | null, nowMs?: number): string | null;
  size(): number;
}

export function createMemoryRateLimiter(options?: {
  perIpLimit?: number;
  perIpWindowSec?: number;
  globalLimit?: number;
  globalWindowSec?: number;
  maxIpEntries?: number;
}): MemoryRateLimiter {
  const perIpLimit = options?.perIpLimit ?? PER_IP_LIMIT;
  const perIpWindowMs = (options?.perIpWindowSec ?? PER_IP_WINDOW) * 1000;
  const globalLimit = options?.globalLimit ?? FALLBACK_GLOBAL_LIMIT;
  const globalWindowMs = (options?.globalWindowSec ?? GLOBAL_WINDOW) * 1000;
  const maxIpEntries = options?.maxIpEntries ?? MAX_FALLBACK_IP_ENTRIES;

  const ipBuckets = new Map<string, CounterWindow>();
  let globalBucket: CounterWindow | null = null;

  function pruneIpBuckets(nowMs: number) {
    for (const [key, bucket] of ipBuckets) {
      if (bucket.resetAt <= nowMs) ipBuckets.delete(key);
    }
    while (ipBuckets.size >= maxIpEntries) {
      const oldestKey = ipBuckets.keys().next().value;
      if (oldestKey === undefined) break;
      ipBuckets.delete(oldestKey);
    }
  }

  return {
    check(ip: string | null, nowMs = Date.now()): string | null {
      const normalizedIp = ip?.trim() || null;
      if (normalizedIp) {
        const existingIp = ipBuckets.get(normalizedIp);
        let ipCount: number;
        if (!existingIp || existingIp.resetAt <= nowMs) {
          if (!existingIp && ipBuckets.size >= maxIpEntries) {
            pruneIpBuckets(nowMs);
          }
          ipBuckets.set(normalizedIp, { count: 1, resetAt: nowMs + perIpWindowMs });
          ipCount = 1;
        } else {
          existingIp.count += 1;
          ipCount = existingIp.count;
        }

        if (ipCount > perIpLimit) {
          return perIpLimitMessage(perIpLimit);
        }
      }

      if (!globalBucket || globalBucket.resetAt <= nowMs) {
        globalBucket = { count: 1, resetAt: nowMs + globalWindowMs };
      } else {
        globalBucket.count += 1;
      }

      if (globalBucket.count > globalLimit) {
        return GLOBAL_LIMIT_MESSAGE;
      }

      return null;
    },
    size: () => ipBuckets.size,
  };
}

const fallbackLimiter = createMemoryRateLimiter();

/**
 * Check rate limits against Redis, falling back to a bounded per-instance
 * in-memory limiter when Redis is suspended or unreachable.
 * Skips the per-IP counter when `ip` is null so missing-IP requests are not pooled
 * into one shared bucket; the global cap still bounds total DataForSEO spend.
 * Returns null if allowed, or an error message string if rate-limited.
 */
export async function checkAuditRateLimit(
  ip: string | null,
  getRedisClient: () => Promise<RateLimitRedisClient>,
  memoryFallback: MemoryRateLimiter = fallbackLimiter,
): Promise<string | null> {
  const normalizedIp = ip?.trim() || null;
  try {
    const redis = await getRedisClient();

    // Per-IP rate limit (skipped when no client IP header is present)
    if (normalizedIp) {
      const ipKey = `ratelimit:audit:ip:${normalizedIp}`;
      const ipCount = await redis.incr(ipKey);
      if (ipCount === 1) {
        await redis.expire(ipKey, PER_IP_WINDOW);
      }
      if (ipCount > PER_IP_LIMIT) {
        return perIpLimitMessage(PER_IP_LIMIT);
      }
    }

    // Global rate limit (safety cap for DataForSEO spend)
    const globalKey = 'ratelimit:audit:global';
    const globalCount = await redis.incr(globalKey);
    if (globalCount === 1) {
      await redis.expire(globalKey, GLOBAL_WINDOW);
    }
    if (globalCount > GLOBAL_LIMIT) {
      return GLOBAL_LIMIT_MESSAGE;
    }

    return null;
  } catch (err) {
    console.error('[RateLimit] Redis error, falling back to bounded in-memory limiter:', err);
    return memoryFallback.check(normalizedIp);
  }
}
