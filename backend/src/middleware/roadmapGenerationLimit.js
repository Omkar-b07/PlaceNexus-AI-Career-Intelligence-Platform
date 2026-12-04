const attemptsByUser = new Map();
const WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 4;

export function roadmapGenerationLimit(req, res, next) {
  const userId = req.user?.id;
  if (typeof userId !== 'string' || !userId) {
    return next();
  }

  const now = Date.now();
  const cutoff = now - WINDOW_MS;
  for (const [key, timestamps] of attemptsByUser) {
    const recent = timestamps.filter((timestamp) => timestamp > cutoff);
    if (recent.length) attemptsByUser.set(key, recent);
    else attemptsByUser.delete(key);
  }

  const recent = (attemptsByUser.get(userId) || []).filter((timestamp) => timestamp > cutoff);
  if (recent.length >= MAX_ATTEMPTS) {
    const retryAfter = Math.max(1, Math.ceil((recent[0] + WINDOW_MS - now) / 1_000));
    res.set('Retry-After', String(retryAfter));
    return res.status(429).json({
      success: false,
      error: { code: 'ROADMAP_RATE_LIMITED', message: 'Too many roadmap generations. Please wait before trying again.' }
    });
  }

  recent.push(now);
  attemptsByUser.set(userId, recent);
  return next();
}
