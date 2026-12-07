import type { Pool } from 'pg';
import type { PublicRateLimiter } from '../services';

interface WindowBucket {
  count: number;
  resetAt: number;
}

/**
 * In-memory fixed-window rate limiter matching the Cloudflare Rate Limit binding
 * defaults (10 requests per 60 seconds per key). Bounded to prevent memory growth.
 */
export class MemoryRateLimiter implements PublicRateLimiter {
  private readonly buckets = new Map<string, WindowBucket>();
  private readonly windowMs: number;
  private readonly maxKeys: number;

  constructor(
    private readonly limit = 10,
    windowSeconds = 60,
    private readonly now: () => number = () => Date.now(),
    maxKeys = 10_000
  ) {
    this.windowMs = Math.max(1, windowSeconds) * 1000;
    this.maxKeys = Math.max(100, maxKeys);
  }

  async allow(key: string): Promise<boolean> {
    const current = this.now();
    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= current) {
      if (this.buckets.size >= this.maxKeys) {
        this.prune(current);
      }
      this.buckets.set(key, { count: 1, resetAt: current + this.windowMs });
      return true;
    }
    if (existing.count >= this.limit) return false;
    existing.count += 1;
    return true;
  }

  private prune(current: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= current) this.buckets.delete(key);
    }
    if (this.buckets.size >= this.maxKeys) {
      const excess = this.buckets.size - Math.floor(this.maxKeys / 2);
      let removed = 0;
      for (const key of this.buckets.keys()) {
        this.buckets.delete(key);
        removed += 1;
        if (removed >= excess) break;
      }
    }
  }
}

/**
 * Shared PostgreSQL fixed-window rate limiter for multi-replica HA deployments.
 * Uses an atomic UPSERT on `rate_limits` and fails open on transient DB outages
 * (matching `BindingRateLimiter` in Cloudflare Workers).
 */
export class PostgresRateLimiter implements PublicRateLimiter {
  private readonly windowMs: number;
  private opsSincePrune = 0;

  constructor(
    private readonly pool: Pool,
    private readonly limit = 10,
    windowSeconds = 60,
    private readonly now: () => number = () => Date.now()
  ) {
    this.windowMs = Math.max(1, windowSeconds) * 1000;
  }

  async allow(key: string): Promise<boolean> {
    const current = this.now();
    const nextReset = current + this.windowMs;
    try {
      const result = await this.pool.query<{ count: number }>(
        `INSERT INTO rate_limits (bucket_key, count, reset_at)
         VALUES ($1, 1, $2)
         ON CONFLICT (bucket_key) DO UPDATE SET
           count = CASE WHEN rate_limits.reset_at <= $3 THEN 1 ELSE rate_limits.count + 1 END,
           reset_at = CASE WHEN rate_limits.reset_at <= $3 THEN $2 ELSE rate_limits.reset_at END
         RETURNING count`,
        [key, nextReset, current]
      );
      this.opsSincePrune += 1;
      if (this.opsSincePrune >= 200) {
        this.opsSincePrune = 0;
        void this.pool.query('DELETE FROM rate_limits WHERE reset_at <= $1', [current]).catch(() => {});
      }
      return (result.rows[0]?.count ?? 0) <= this.limit;
    } catch (error) {
      console.error(JSON.stringify({ context: 'rate_limit', error: error instanceof Error ? error.name : 'UnknownError' }));
      return true;
    }
  }
}
