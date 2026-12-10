// Best-effort, in-memory rate limiting for the small public API routes.
// Per-instance only (serverless instances do not share it), which is fine for
// keeping a portfolio's paid upstream calls from being hammered.

export interface Window {
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  ok: boolean;
  /** Seconds until a slot frees up (when !ok). */
  retryAfter: number;
}

export interface RateLimiter {
  check(key: string, now?: number): RateLimitResult;
  reset(): void;
}

const MAX_KEYS = 5000;

/** Sliding-window limiter: a per-key window plus one global window. */
export function createRateLimiter(opts: {
  perKey: Window;
  global: Window;
}): RateLimiter {
  const hits = new Map<string, number[]>();
  let globalHits: number[] = [];

  const prune = (list: number[], now: number, windowMs: number) =>
    list.filter((t) => now - t < windowMs);

  return {
    check(key, now = Date.now()) {
      globalHits = prune(globalHits, now, opts.global.windowMs);
      const mine = prune(hits.get(key) ?? [], now, opts.perKey.windowMs);

      const wait = (list: number[], w: Window) =>
        Math.max(1, Math.ceil(((list[0] ?? now) + w.windowMs - now) / 1000));

      if (mine.length >= opts.perKey.limit) {
        hits.set(key, mine);
        return { ok: false, retryAfter: wait(mine, opts.perKey) };
      }
      if (globalHits.length >= opts.global.limit) {
        return { ok: false, retryAfter: wait(globalHits, opts.global) };
      }

      mine.push(now);
      globalHits.push(now);
      hits.delete(key); // re-insert so the Map stays in recency order
      hits.set(key, mine);
      if (hits.size > MAX_KEYS) {
        const oldest = hits.keys().next().value;
        if (oldest !== undefined) hits.delete(oldest);
      }
      return { ok: true, retryAfter: 0 };
    },
    reset() {
      hits.clear();
      globalHits = [];
    },
  };
}

/** The caller's IP as reported by the platform proxy, or a shared bucket. */
export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return first || request.headers.get("x-real-ip")?.trim() || "anonymous";
}
