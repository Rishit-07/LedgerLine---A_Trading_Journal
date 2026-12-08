/**
 * Small process-local cache for public reference data only.
 * Equal keys share an in-flight load, but failed results are not retained.
 * Never put account, entitlement, session, or authorization data in this cache.
 */
export function createPublicDataCache({ ttl, limit = 64, now = Date.now }) {
  const entries = new Map();
  return function get(key, load, lifetime = ttl) {
    const previous = entries.get(key);
    if (previous && (previous.pending || previous.expires > now())) {
      entries.delete(key);
      entries.set(key, previous);
      return previous.value;
    }
    if (previous) entries.delete(key);
    if (entries.size >= limit) {
      // Prefer evicting settled results. If every slot is loading, don't retain
      // another key (or evict in-flight promises that other requests can share).
      for (const [id, entry] of entries) {
        if (!entry.pending) { entries.delete(id); break; }
      }
    }
    const result = Promise.resolve().then(load);
    if (entries.size >= limit) return result;
    const entry = { pending: true, expires: 0, value: result };
    entries.set(key, entry);
    void result.then(value => {
      const lifetimeMs = typeof lifetime === 'function' ? lifetime(value) : lifetime;
      if (!(lifetimeMs > 0)) { entries.delete(key); return; }
      entry.expires = now() + lifetimeMs;
      entry.pending = false;
    }, () => { entries.delete(key); });
    return result;
  };
}
