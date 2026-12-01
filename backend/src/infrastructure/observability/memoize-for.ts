/**
 * Shares one in-flight or recent result between callers for `ttlMs`, so
 * several gauges built from the same query cost a single query per scrape.
 * A rejected call is not kept: the next caller tries again.
 */
export function memoizeFor<T>(
  ttlMs: number,
  read: () => Promise<T>,
): () => Promise<T> {
  let cached: { at: number; value: Promise<T> } | null = null;
  return () => {
    const now = Date.now();
    if (cached && now - cached.at < ttlMs) return cached.value;
    const value = read();
    const entry = { at: now, value };
    cached = entry;
    value.catch(() => {
      if (cached === entry) cached = null;
    });
    return value;
  };
}
