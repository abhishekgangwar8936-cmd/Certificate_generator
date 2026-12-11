const buckets = new Map();

// Periodic cleanup so memory never grows unbounded
setInterval(() => {
  const now = Date.now();
  for (const [k, entry] of buckets.entries()) {
    if (now > entry.resetAt) buckets.delete(k);
  }
}, 60_000).unref();

export function createRateLimiter({ windowMs, max, message, keyPrefix = 'rl' }) {
  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();

    let entry = buckets.get(key);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - entry.count)));

    if (entry.count > max) {
      const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(Math.max(1, retryAfter)));
      return res.status(429).json({
        error: message || 'Too many requests. Please wait a moment and try again.',
      });
    }

    next();
  };
}
