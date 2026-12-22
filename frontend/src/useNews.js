// ---------------------------------------------------------------
// NCIG Frontend — useNews Hook v4.0
// Primary: Backend REST API + WebSocket real-time push
// Fallback: Client-side RSS via CORS proxies (if backend offline)
// ---------------------------------------------------------------
import { useState, useEffect, useCallback, useRef } from 'react';
import { RSS_FEEDS, parseRSS } from './data.js';
import { API_BASE_URL, WS_BASE_URL } from './config.js';

const BACKEND_URL  = API_BASE_URL;
const WS_URL       = WS_BASE_URL;
const CACHE_KEY    = 'ncig_v5_cache';
const CACHE_TTL    = 9 * 60_000;       // 9 min cache (aligns with 10 min refresh)
const REFRESH_MS   = 60_000;          // 60-second SWR background polling
const TIMEOUT_MS   = 15000;
const IMAGE_FETCH_LIMIT = 60;
const IMAGE_CONCURRENCY = 6;

// -- LocalStorage Cache ---------------------------------------
function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const { ts, articles, feedStatus, source } = JSON.parse(raw);
    if (Date.now() - ts > CACHE_TTL) return null;
    return { articles, feedStatus, source };
  } catch { return null; }
}

function writeCache(articles, feedStatus, source = 'backend') {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      ts: Date.now(), articles: articles.slice(0, 1000), feedStatus, source,
    }));
  } catch { /* quota */ }
}

// -- Check if backend is available ---------------------------
// BUG-03 FIX: Capture timer ID and clear in both success and error paths
// so the abort callback cannot fire after the function has already resolved.
async function checkBackendHealth() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    const r = await fetch(`${BACKEND_URL}/api/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    const ct = r.headers.get('content-type') || '';
    if (!r.ok || !ct.includes('application/json')) return { ok: false, wsEnabled: false };
    const data = await r.json();
    return {
      ok: Boolean(data?.status === 'ok' && data?.service === 'ncig-backend'),
      wsEnabled: Boolean(data?.wsEnabled),
    };
  } catch {
    clearTimeout(timer);
    return { ok: false, wsEnabled: false };
  }
}

// -- Fetch from backend ---------------------------------------
async function fetchFromBackend() {
  const r = await fetch(`${BACKEND_URL}/api/articles?limit=1000`, {
    headers: { 'Accept': 'application/json' },
  });
  if (!r.ok) throw new Error(`Backend HTTP ${r.status}`);
  const data = await r.json();
  // Normalize array feedStatus (older Express) to keyed object map
  let feedStatus = data.feedStatus || {};
  if (Array.isArray(feedStatus)) {
    const map = {};
    for (const row of feedStatus) {
      const key = row.feed_id || row.id;
      if (key) {
        map[key] = {
          ok: row.ok === 1 || row.ok === true || (row.article_count || 0) > 0,
          count: row.article_count || 0,
          name: row.feed_name || row.name,
          type: row.feed_type || row.type,
        };
      }
    }
    feedStatus = map;
  }
  return { articles: Array.isArray(data.articles) ? data.articles : [], feedStatus };
}

// -- Fallback: client-side RSS fetch -------------------------
// BUG-03 FIX: Capture + clear timer in each proxy attempt
async function fetchOneFeed(feed) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`${BACKEND_URL}/api/rss?url=` + encodeURIComponent(feed.url), { signal: ctrl.signal });
    clearTimeout(timer);
    if (!r.ok) return { ok: false, items: [] };
    const text = await r.text();
    if (!text || text.length < 50) return { ok: false, items: [] };
    await new Promise(r => setTimeout(r, 0));
    return { ok: true, items: parseRSS(text, feed) };
  } catch {
    clearTimeout(timer);
    return { ok: false, items: [] };
  }
}

function dedup(articles) {
  if (!Array.isArray(articles)) return [];
  const seen = new Set();
  return articles.filter(a => {
    if (!a || !a.id) return false;
    if (seen.has(a.id)) return false;
    seen.add(a.id);
    return true;
  });
}

function isValidImageUrl(url) {
  if (!url || typeof url !== 'string') return false;
  if (url.startsWith('data:')) return false;
  if (!url.startsWith('http')) return false;
  if (/pixel|spacer|tracking|blank/i.test(url)) return false;
  return /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(url) || url.includes('image');
}

function extractMetaImage(html) {
  if (!html) return null;
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const candidates = [
      doc.querySelector('meta[property="og:image"]')?.getAttribute('content'),
      doc.querySelector('meta[name="twitter:image"]')?.getAttribute('content'),
      doc.querySelector('meta[property="twitter:image"]')?.getAttribute('content'),
      doc.querySelector('meta[itemprop="image"]')?.getAttribute('content'),
      doc.querySelector('link[rel="image_src"]')?.getAttribute('href'),
    ];
    return candidates.find(isValidImageUrl) || null;
  } catch {
    return null;
  }
}

// BUG-03 FIX: Capture + clear timer
async function fetchOgImage(url) {
  if (!url) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`/api/rss?url=${encodeURIComponent(url)}`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!r.ok) return null;
    const text = await r.text();
    if (!text || text.length < 200) return null;
    const img = extractMetaImage(text);
    if (img && isValidImageUrl(img)) return img;
  } catch {
    clearTimeout(timer);
  }
  return null;
}

// -- Main hook ------------------------------------------------
export function useNews() {
  const [articles,       setArticles]       = useState([]);
  const [loading,        setLoading]        = useState(true);
  const [isRefreshing,   setIsRefreshing]   = useState(false);
  const [feedStatus,     setFeedStatus]     = useState({});
  const [lastUpdated,    setLastUpdated]    = useState(null);
  const [progress,       setProgress]       = useState({ done: 0, total: RSS_FEEDS.length });
  const [backendOnline,  setBackendOnline]  = useState(false);
  const [wsConnected,    setWsConnected]    = useState(false);
  const [newArticleToast, setNewArticleToast] = useState(null); // { source, count }

  const intervalRef  = useRef(null);
  const wsRef        = useRef(null);
  const mountedRef   = useRef(true);
  const wsTimerRef   = useRef(null); // tracks pending reconnect timer
  const wsAttemptsRef = useRef(0);
  const wsEnabledRef = useRef(false);
  const toastTimerRef = useRef(null);
  const imageCacheRef = useRef(new Map());

  const enhanceImages = useCallback(async (items = []) => {
    if (!items.length) return;
    // Bound cache size to avoid unbounded memory growth
    if (imageCacheRef.current.size > 500) {
      imageCacheRef.current.clear();
    }
    const toFetch = [];
    const cachedUpdates = new Map();
    items.forEach(a => {
      if (!a?.link || a.hasRealImage) return;
      if (imageCacheRef.current.has(a.link)) {
        const cached = imageCacheRef.current.get(a.link);
        if (cached) cachedUpdates.set(a.link, cached);
        return;
      }
      if (toFetch.length < IMAGE_FETCH_LIMIT) toFetch.push(a);
    });
    if (cachedUpdates.size > 0 && mountedRef.current) {
      setArticles(prev => prev.map(p => cachedUpdates.has(p.link) ? { ...p, imageUrl: cachedUpdates.get(p.link), hasRealImage: true } : p));
    }
    if (!toFetch.length) return;

    let idx = 0;
    const worker = async () => {
      while (idx < toFetch.length && mountedRef.current) {
        const article = toFetch[idx++];
        const img = await fetchOgImage(article.link);
        imageCacheRef.current.set(article.link, img || null);
        if (img && mountedRef.current) {
          setArticles(prev => prev.map(p => p.link === article.link ? { ...p, imageUrl: img, hasRealImage: true } : p));
        }
      }
    };
    await Promise.all(Array.from({ length: IMAGE_CONCURRENCY }, worker));
  }, []);

  // -- WebSocket connection (gated on wsEnabled or explicit VITE_WS_BASE_URL) --
  const connectWS = useCallback(() => {
    const hasExplicitWs = Boolean(import.meta.env.VITE_WS_BASE_URL);
    if (!wsEnabledRef.current && !hasExplicitWs) return;
    if (wsRef.current?.readyState === WebSocket.OPEN || wsRef.current?.readyState === WebSocket.CONNECTING) return;

    try {
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!mountedRef.current) return;
        wsAttemptsRef.current = 0;
        setWsConnected(true);
      };

      ws.onmessage = (event) => {
        if (!mountedRef.current) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'NEW_ARTICLES') {
            setNewArticleToast({ source: msg.source, count: msg.count });
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
            toastTimerRef.current = setTimeout(() => {
              if (mountedRef.current) setNewArticleToast(null);
            }, 6000);
            fetchFromBackend().then(({ articles, feedStatus }) => {
              if (!mountedRef.current) return;
              setArticles(dedup(articles));
              setFeedStatus(feedStatus);
              setLastUpdated(new Date());
              writeCache(articles, feedStatus);
              enhanceImages(articles);
            }).catch(() => {});
          }
        } catch { /* bad JSON */ }
      };

      ws.onclose = () => {
        if (!mountedRef.current) return;
        setWsConnected(false);
        if (wsAttemptsRef.current < 5) {
          const delay = Math.min(30_000, 3000 * (2 ** wsAttemptsRef.current));
          wsAttemptsRef.current += 1;
          wsTimerRef.current = setTimeout(connectWS, delay);
        }
      };

      ws.onerror = () => ws.close();
    } catch { /* WS not available */ }
  }, [enhanceImages]);

  const fetchClientFallback = useCallback(async () => {
    console.log('[useNews] Using client-side RSS fallback');
    const localArticles = [];
    const status = {};
    let done = 0;
    setProgress({ done: 0, total: RSS_FEEDS.length });

    await Promise.race([
      Promise.allSettled(
        RSS_FEEDS.map(feed =>
          fetchOneFeed(feed).then(result => {
            if (!mountedRef.current) return;
            done++;
            status[feed.id] = { ok: result.ok, count: result.items.length, name: feed.name, type: feed.type };
            if (result.ok) localArticles.push(...result.items);
            setProgress(p => ({ ...p, done }));
            if (done % 4 === 0) {
              const snap = dedup([...localArticles].sort((a, b) => new Date(b.date) - new Date(a.date)));
              setArticles(snap);
              setFeedStatus({ ...status });
            }
          })
        )
      ),
      new Promise(res => setTimeout(res, 18_000)),
    ]);

    if (!mountedRef.current) return;
    const final = dedup(localArticles.sort((a, b) => new Date(b.date) - new Date(a.date)));
    setArticles(final);
    setFeedStatus({ ...status });
    setLastUpdated(new Date());
    writeCache(final, status, 'client');
    enhanceImages(final);
  }, [enhanceImages]);
  // -- Main fetch function ----------------------------------
  const fetch_ = useCallback(async (isRefresh = false) => {
    if (!mountedRef.current) return;

    // 1. Show cached data instantly
    const cached = readCache();
    if (cached && !isRefresh) {
      setArticles(Array.isArray(cached.articles) ? cached.articles : []);
      setFeedStatus(cached.feedStatus || {});
      setLoading(false);
      setIsRefreshing(true);
    } else if (!isRefresh) {
      setLoading(true);
    } else {
      setIsRefreshing(true);
    }

    // 2. Direct fetch from Turso-backed /api/articles
    try {
      const [health, apiData] = await Promise.all([
        checkBackendHealth(),
        fetchFromBackend(),
      ]);
      if (!mountedRef.current) return;
      wsEnabledRef.current = health.wsEnabled;
      const { articles, feedStatus } = apiData;
      if (!articles || articles.length === 0) {
        throw new Error('No articles returned from API');
      }
      const unique = dedup(articles);
      setArticles(unique);
      setFeedStatus(feedStatus);
      setBackendOnline(true);
      setLastUpdated(new Date());
      const feedTotal = Object.keys(feedStatus).length || RSS_FEEDS.length;
      setProgress({ done: feedTotal, total: feedTotal });
      writeCache(unique, feedStatus, 'backend');
      connectWS();
      enhanceImages(unique);
    } catch (err) {
      console.warn('[API fetch failed, falling back to client]', err.message);
      setBackendOnline(false);
      await fetchClientFallback();
    }

    if (mountedRef.current) {
      setLoading(false);
      setIsRefreshing(false);
    }
  }, [connectWS, fetchClientFallback, enhanceImages]);

  useEffect(() => {
    mountedRef.current = true;
    fetch_(false);
    intervalRef.current = setInterval(() => fetch_(true), REFRESH_MS);
    return () => {
      mountedRef.current = false;
      clearInterval(intervalRef.current);
      clearTimeout(wsTimerRef.current);  // cancel pending reconnect
      clearTimeout(toastTimerRef.current);
      wsRef.current?.close();
    };
  }, [fetch_]);

  const statusValues   = Object.values(feedStatus);
  const connectedFeeds = statusValues.filter(s => s.ok).length;
  const govFeeds       = statusValues.filter(s => s.ok && s.type === 'govt').length;
  const mediaFeeds     = statusValues.filter(s => s.ok && (s.type === 'media' || s.type === 'tv' || s.type === 'regional')).length;
  const intlFeeds      = statusValues.filter(s => s.ok && s.type === 'intl').length;
  const totalFeeds     = statusValues.length || RSS_FEEDS.length;

  return {
    articles, loading, isRefreshing, feedStatus, lastUpdated,
    refetch: () => fetch_(true),
    progress, connectedFeeds, govFeeds, mediaFeeds, intlFeeds,
    totalFeeds,
    backendOnline, wsConnected, newArticleToast,
  };
}






