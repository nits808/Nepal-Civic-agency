// ═══════════════════════════════════════════════════════════════
// Client helper for AI-synthesized story summaries & key points
// Calls existing POST /api/ai { action: 'summarize' } with caching
// ═══════════════════════════════════════════════════════════════

const CACHE_KEY = 'ncig_ai_summary_v1';
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_CACHE_ENTRIES = 60;

const memCache = new Map();
const inFlight = new Map();

function readStore() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStore(store) {
  try {
    const entries = Object.entries(store)
      .filter(([, v]) => v && typeof v.ts === 'number' && Date.now() - v.ts < CACHE_TTL_MS)
      .sort((a, b) => b[1].ts - a[1].ts)
      .slice(0, MAX_CACHE_ENTRIES);
    localStorage.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore storage quota errors
  }
}

function getCached(key) {
  const mem = memCache.get(key);
  if (mem && Date.now() - mem.ts < CACHE_TTL_MS) return mem.data;

  const store = readStore();
  const hit = store[key];
  if (hit && Date.now() - hit.ts < CACHE_TTL_MS) {
    memCache.set(key, hit);
    return hit.data;
  }
  return null;
}

function setCached(key, data) {
  const entry = { ts: Date.now(), data };
  memCache.set(key, entry);
  const store = readStore();
  store[key] = entry;
  writeStore(store);
}

/**
 * Fetches an AI-generated summary and key takeaways for a story cluster.
 * Returns null if AI is unavailable or fails, allowing callers to keep
 * their deterministic summary seamlessly.
 */
export async function fetchAiStorySummary({ cacheId, title, url, articles, lang = 'en' }) {
  if (!cacheId || !Array.isArray(articles) || articles.length === 0) return null;

  const resolvedLang = lang === 'ne' ? 'ne' : 'en';
  const key = `${resolvedLang}:${cacheId}`;
  const cached = getCached(key);
  if (cached) return cached;

  if (inFlight.has(key)) return inFlight.get(key);

  const payload = {
    action: 'summarize',
    lang: resolvedLang,
    title: String(title || '').slice(0, 320),
    url: typeof url === 'string' && /^https?:\/\//i.test(url.trim()) ? url.trim().slice(0, 600) : '',
    articles: articles.slice(0, 8).map(a => ({
      title: String(a.title || a.headline || '').slice(0, 300),
      description: String(a.description || a.excerpt || '').slice(0, 1500),
      source: String(a.source || 'News Outlet').slice(0, 100),
      date: String(a.date || '').slice(0, 40),
      url: typeof a.url === 'string' && /^https?:\/\//i.test(a.url.trim()) ? a.url.trim().slice(0, 600) : '',
    })),
  };

  const promise = fetch('/api/ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
    .then(async (res) => {
      if (!res.ok) return null;
      const json = await res.json();
      if (!json?.ok || json.fallbackUsed) return null;
      const hasContent =
        (json.summary && json.summary.length > 0) ||
        (json.detailedSummary && json.detailedSummary.length > 0) ||
        (Array.isArray(json.keyPoints) && json.keyPoints.length > 0);
      if (!hasContent) return null;
      const result = {
        summary: json.summary || null,
        detailedSummary: json.detailedSummary || null,
        stats: Array.isArray(json.stats) ? json.stats : [],
        keyPoints: Array.isArray(json.keyPoints) ? json.keyPoints : [],
        whyItMatters: json.whyItMatters || null,
        whatsNext: json.whatsNext || null,
        provider: json.provider || 'gemini',
        model: json.model || null,
      };
      setCached(key, result);
      return result;
    })
    .catch(() => null)
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, promise);
  return promise;
}
