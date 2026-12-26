/**
 * Pluggable sliding-window rate limiter (AMA-13).
 *
 * - Uses a bounded in-memory Map by default (safe for single-instance preview and
 *   single-container deployments).
 * - When `RATE_LIMIT_STORE_URL` and `RATE_LIMIT_STORE_TOKEN` are configured, uses
 *   `UpstashRedisRateLimitStore` (Upstash/Redis REST pipeline) for shared multi-instance
 *   enforcement with graceful fallback to memory if Redis is temporarily unreachable.
 */

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  limit: number;
}

export interface RateLimitStore {
  increment(key: string, windowMs: number, maxRequests: number): RateLimitDecision;
  incrementAsync?(key: string, windowMs: number, maxRequests: number): Promise<RateLimitDecision>;
  reset?(): void;
}

export function parseTrustProxyHops(raw: string | undefined, defaultHops = 1): number {
  if (raw === undefined || raw.trim() === '') return defaultHops;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 5) return defaultHops;
  return parsed;
}

export class MemoryRateLimitStore implements RateLimitStore {
  private buckets = new Map<string, { count: number; resetAt: number }>();
  private readonly maxBuckets: number;

  constructor(maxBuckets = 10_000) {
    this.maxBuckets = maxBuckets;
  }

  increment(key: string, windowMs: number, maxRequests: number): RateLimitDecision {
    const now = Date.now();

    if (this.buckets.size > this.maxBuckets) {
      for (const [k, v] of this.buckets) {
        if (now > v.resetAt) this.buckets.delete(k);
      }
      if (this.buckets.size > this.maxBuckets) {
        const oldest = this.buckets.keys().next().value;
        if (oldest) this.buckets.delete(oldest);
      }
    }

    const entry = this.buckets.get(key);
    if (!entry || now > entry.resetAt) {
      const resetAt = now + windowMs;
      this.buckets.set(key, { count: 1, resetAt });
      return {
        allowed: 1 <= maxRequests,
        remaining: Math.max(0, maxRequests - 1),
        resetAt,
        limit: maxRequests,
      };
    }

    entry.count += 1;
    return {
      allowed: entry.count <= maxRequests,
      remaining: Math.max(0, maxRequests - entry.count),
      resetAt: entry.resetAt,
      limit: maxRequests,
    };
  }

  async incrementAsync(
    key: string,
    windowMs: number,
    maxRequests: number
  ): Promise<RateLimitDecision> {
    return this.increment(key, windowMs, maxRequests);
  }

  reset(): void {
    this.buckets.clear();
  }
}

export class UpstashRedisRateLimitStore implements RateLimitStore {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchImpl: typeof fetch;
  private readonly fallback = new MemoryRateLimitStore();

  constructor(baseUrl: string, token: string, fetchImpl: typeof fetch = fetch) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.token = token;
    this.fetchImpl = fetchImpl;
  }

  increment(key: string, windowMs: number, maxRequests: number): RateLimitDecision {
    return this.fallback.increment(key, windowMs, maxRequests);
  }

  async incrementAsync(
    key: string,
    windowMs: number,
    maxRequests: number
  ): Promise<RateLimitDecision> {
    const bucket = Math.floor(Date.now() / windowMs);
    const redisKey = `amaanat:rl:${key}:${bucket}`;
    const resetAt = (bucket + 1) * windowMs;

    try {
      const resp = await this.fetchImpl(`${this.baseUrl}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          ['INCR', redisKey],
          ['PEXPIRE', redisKey, String(windowMs), 'NX'],
        ]),
        signal: AbortSignal.timeout(2_000),
      });

      if (!resp.ok) {
        return this.fallback.increment(key, windowMs, maxRequests);
      }

      const data = (await resp.json()) as Array<{ result?: unknown }>;
      const count = Number(data?.[0]?.result);
      if (!Number.isFinite(count) || count <= 0) {
        return this.fallback.increment(key, windowMs, maxRequests);
      }

      return {
        allowed: count <= maxRequests,
        remaining: Math.max(0, maxRequests - count),
        resetAt,
        limit: maxRequests,
      };
    } catch {
      return this.fallback.increment(key, windowMs, maxRequests);
    }
  }
}

export function createConfiguredRateLimitStore(
  env: NodeJS.ProcessEnv = process.env
): RateLimitStore {
  const url = env['RATE_LIMIT_STORE_URL']?.trim();
  const token = env['RATE_LIMIT_STORE_TOKEN']?.trim();
  if (url && token && url.startsWith('https://')) {
    return new UpstashRedisRateLimitStore(url, token);
  }
  return new MemoryRateLimitStore();
}

export const defaultRateLimitStore: RateLimitStore = createConfiguredRateLimitStore();

export async function incrementRateLimit(
  store: RateLimitStore,
  key: string,
  windowMs: number,
  maxRequests: number
): Promise<RateLimitDecision> {
  if (store.incrementAsync) {
    return store.incrementAsync(key, windowMs, maxRequests);
  }
  return store.increment(key, windowMs, maxRequests);
}

export const RATE_POLICIES = {
  global: { name: 'global', max: 180, windowMs: 60_000 },
  auth: { name: 'auth', max: 15, windowMs: 60_000 },
  write: { name: 'write', max: 60, windowMs: 60_000 },
  userWrite: { name: 'user-write', max: 45, windowMs: 60_000 },
  userInvite: { name: 'user-invite', max: 20, windowMs: 60_000 },
  verify: { name: 'verify', max: 60, windowMs: 60_000 },
  upload: { name: 'upload', max: 30, windowMs: 60_000 },
  admin: { name: 'admin', max: 30, windowMs: 60_000 },
} as const;

