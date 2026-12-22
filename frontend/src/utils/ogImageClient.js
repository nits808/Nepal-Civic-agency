// ═══════════════════════════════════════════════════════════════
// Client Original Article Photo Resolver (with localStorage cache)
// Calls GET /api/rss?mode=og&url=<articleUrl> to find the real
// publisher photo (og:image / twitter:image / JSON-LD) before
// ever falling back to a solid category SVG banner.
// ═══════════════════════════════════════════════════════════════

import { API_BASE_URL } from '../config.js';

const OG_CACHE_KEY = 'ncig_og_img_cache_v1';
const OG_TTL_HIT_MS = 24 * 60 * 60 * 1000;  // 24h cache for found photos
const OG_TTL_MISS_MS = 2 * 60 * 60 * 1000;  // 2h retry window for misses
const OG_MAX_ENTRIES = 400;

const memCache = new Map();
const inFlight = new Map();
let storageLoaded = false;

function loadStorageCache() {
  if (storageLoaded || typeof localStorage === 'undefined') return;
  storageLoaded = true;
  try {
    const raw = localStorage.getItem(OG_CACHE_KEY);
    if (!raw) return;
    const obj = JSON.parse(raw);
    const now = Date.now();
    for (const [k, entry] of Object.entries(obj || {})) {
      if (!entry || typeof entry !== 'object') continue;
      const ttl = entry.url ? OG_TTL_HIT_MS : OG_TTL_MISS_MS;
      if (now - (entry.ts || 0) < ttl) memCache.set(k, entry);
    }
  } catch {
    // ignore corrupted cache
  }
}

function persistStorageCache() {
  if (typeof localStorage === 'undefined') return;
  try {
    if (memCache.size > OG_MAX_ENTRIES) {
      const keys = [...memCache.keys()].slice(0, memCache.size - OG_MAX_ENTRIES);
      for (const k of keys) memCache.delete(k);
    }
    const obj = {};
    for (const [k, v] of memCache.entries()) obj[k] = v;
    localStorage.setItem(OG_CACHE_KEY, JSON.stringify(obj));
  } catch {
    // ignore quota errors
  }
}

let persistTimer = null;
function schedulePersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistStorageCache();
  }, 600);
}

export function getCachedOgImage(articleUrl) {
  if (!articleUrl || typeof articleUrl !== 'string') return undefined;
  loadStorageCache();
  const entry = memCache.get(articleUrl);
  if (!entry) return undefined;
  const ttl = entry.url ? OG_TTL_HIT_MS : OG_TTL_MISS_MS;
  if (Date.now() - (entry.ts || 0) >= ttl) {
    memCache.delete(articleUrl);
    return undefined;
  }
  return entry.url || null;
}

export function canLookupOgImage(articleUrl) {
  if (!articleUrl || typeof articleUrl !== 'string') return false;
  if (!/^https?:\/\//i.test(articleUrl)) return false;
  if (articleUrl.includes('news.google.com')) return false;
  return true;
}

export async function fetchOriginalArticleImage(articleUrl) {
  if (!canLookupOgImage(articleUrl)) return null;
  const cached = getCachedOgImage(articleUrl);
  if (cached !== undefined) return cached;

  if (inFlight.has(articleUrl)) return inFlight.get(articleUrl);

  const promise = (async () => {
    try {
      const r = await fetch(
        `${API_BASE_URL}/api/rss?mode=og&url=${encodeURIComponent(articleUrl)}`,
        { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(7000) }
      );
      const ct = r.headers.get('content-type') || '';
      if (!r.ok || !ct.includes('application/json')) {
        return null;
      }
      const data = await r.json();
      const imageUrl = data?.imageUrl && /^https?:\/\//i.test(data.imageUrl) ? data.imageUrl : null;
      memCache.set(articleUrl, { url: imageUrl, ts: Date.now() });
      schedulePersist();
      return imageUrl;
    } catch {
      return null;
    } finally {
      inFlight.delete(articleUrl);
    }
  })();

  inFlight.set(articleUrl, promise);
  return promise;
}
