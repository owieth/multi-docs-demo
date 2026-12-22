interface Bucket {
  creditMs: number; // A request costs one refill interval
  updatedAt: number;
}

interface RateLimiterOptions {
  capacity: number;
  refillIntervalMs: number;
  maxKeys?: number;
}

// Token bucket per key, kept in the memory of this process.
export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(private readonly options: RateLimiterOptions) {}

  // Returns 0 when the request is allowed, otherwise the seconds to wait.
  take(key: string): number {
    const { capacity, refillIntervalMs, maxKeys = 10_000 } = this.options;
    const now = Date.now();
    const full = capacity * refillIntervalMs;
    const bucket = this.buckets.get(key) ?? { creditMs: full, updatedAt: now };
    const available = Math.min(full, bucket.creditMs + now - bucket.updatedAt);
    const allowed = available >= refillIntervalMs;

    // Re-inserting keeps the map ordered by last use, so the first is oldest
    this.buckets.delete(key);
    this.buckets.set(key, {
      creditMs: allowed ? available - refillIntervalMs : available,
      updatedAt: now,
    });
    if (this.buckets.size > maxKeys) {
      this.buckets.delete(this.buckets.keys().next().value!);
    }

    return allowed ? 0 : Math.ceil((refillIntervalMs - available) / 1000);
  }
}

// Proxies append the address they received the request from, so only the last
// entry is not controlled by the client. Next.js sets the header if it is
// missing.
export function getClientAddress(headers: Headers): string | undefined {
  return headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || undefined;
}
