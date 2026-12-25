// ---------------------------------------------------------------
// NCIG Frontend — useNews Hook v4.0
// Primary: Backend REST API + WebSocket real-time push
// Fallback: Client-side RSS via CORS proxies (if backend offline)
// ---------------------------------------------------------------
import { useState, useEffect, useCallback, useRef } from 'react';
import { RSS_FEEDS, parseRSS } from './data.js';
import { API_BASE_URL, WS_BASE_URL } from './config.js';
import {
  canLookupOgImage,
  getCachedOgImage,
  fetchOriginalArticleImage,
} from './utils/ogImageClient.js';

const OG_HYDRATE_LIMIT = 24;
const OG_HYDRATE_CONCURRENCY = 4;

const BACKEND_URL  = API_BASE_URL;
const WS_URL       = WS_BASE_URL;
const CACHE_KEY    = 'ncig_v5_cache';
const CACHE_TTL    = 9 * 60_000;       // 9 min cache
const REFRESH_MS   = 5 * 60_000;       // 5-min silent SWR background refresh
const TIMEOUT_MS   = 15000;

function articlesSignature(list = []) {
  if (!Array.isArray(list) || list.length === 0) return '0';
  const head = list.slice(0, 12).map((a) => `${a.id}:${a.hasRealImage ? 1 : 0}`).join('|');
  return `${list.length}#${head}`;
}

function mergeArticles(existing = [], incoming = []) {
  const byId = new Map();
  // Prefer existing items' resolved image URLs if incoming lacks one
  for (const a of existing) {
    if (a?.id) byId.set(a.id, a);
  }
  for (const a of incoming) {
    if (!a?.id) continue;
    const prev = byId.get(a.id);
    if (prev && prev.hasRealImage && !a.hasRealImage) {
      byId.set(a.id, { ...a, imageUrl: prev.imageUrl, hasRealImage: true });
    } else {
      byId.set(a.id, a);
    }
  }
  return [...byId.values()]
    .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
    .slice(0, 1000);
}

// -- LocalStorage Cache ---------------------------------------
function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const { ts, articles, feedStatus, archiveStats, source } = JSON.parse(raw);
    if (Date.now() - ts > CACHE_TTL) return null;
    return { articles, feedStatus, archiveStats: archiveStats || null, source };
  } catch { return null; }
}

function writeCache(articles, feedStatus, source = 'backend', archiveStats = null) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      ts: Date.now(), articles: articles.slice(0, 1000), feedStatus, archiveStats, source,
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
    cache: 'no-store',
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
  return {
    articles: Array.isArray(data.articles) ? data.articles : [],
    feedStatus,
    archiveStats: data.archiveStats && typeof data.archiveStats.total === 'number' ? data.archiveStats : null,
  };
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

// -- Main hook ------------------------------------------------
export function useNews() {
  const [articles,       setArticles]       = useState([]);
  const [loading,        setLoading]        = useState(true);
  const [isRefreshing,   setIsRefreshing]   = useState(false);
  const [feedStatus,     setFeedStatus]     = useState({});
  const [archiveStats,   setArchiveStats]   = useState(null);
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
  const inFlightRef   = useRef(false);
  const articlesRef   = useRef([]);
  const lastSigRef    = useRef('0');

  useEffect(() => {
    articlesRef.current = articles;
  }, [articles]);

  const commitArticles = useCallback((nextList) => {
    const clean = dedup(nextList);
    const sig = articlesSignature(clean);
    if (sig === lastSigRef.current) return false;
    lastSigRef.current = sig;
    articlesRef.current = clean;
    setArticles(clean);
    return true;
  }, []);

  const enhanceImages = useCallback(async (items = []) => {
    if (!Array.isArray(items) || items.length === 0 || !mountedRef.current) return;

    const cachedUpdates = new Map();
    const toLookup = [];

    for (const a of items) {
      if (!a?.link || a.hasRealImage) continue;
      const cached = getCachedOgImage(a.link);
      if (cached) {
        cachedUpdates.set(a.link, cached);
        continue;
      }
      if (cached === undefined && canLookupOgImage(a.link) && toLookup.length < OG_HYDRATE_LIMIT) {
        toLookup.push(a.link);
      }
    }

    const flush = (map) => {
      if (!map.size || !mountedRef.current) return;
      const batch = new Map(map);
      map.clear();
      setArticles((prev) => {
        let changed = false;
        const next = prev.map((p) => {
          const found = batch.get(p.link);
          if (!found || (p.hasRealImage && p.imageUrl === found)) return p;
          changed = true;
          return { ...p, imageUrl: found, hasRealImage: true };
        });
        if (changed) {
          lastSigRef.current = articlesSignature(next);
          articlesRef.current = next;
          return next;
        }
        return prev;
      });
    };

    if (cachedUpdates.size > 0) flush(cachedUpdates);
    if (toLookup.length === 0) return;

    const pending = new Map();
    let idx = 0;
    const worker = async () => {
      while (idx < toLookup.length && mountedRef.current) {
        const url = toLookup[idx++];
        const img = await fetchOriginalArticleImage(url);
        if (img && mountedRef.current) {
          pending.set(url, img);
          if (pending.size >= 4) flush(pending);
        }
      }
    };
    await Promise.all(Array.from({ length: OG_HYDRATE_CONCURRENCY }, worker));
    flush(pending);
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
            fetchFromBackend().then(({ articles, feedStatus, archiveStats: nextStats }) => {
              if (!mountedRef.current) return;
              const merged = mergeArticles(articlesRef.current, articles);
              commitArticles(merged);
              setFeedStatus(feedStatus);
              if (nextStats) setArchiveStats(nextStats);
              setLastUpdated(new Date());
              writeCache(merged, feedStatus, 'backend', nextStats);
              enhanceImages(merged);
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
  }, [enhanceImages, commitArticles]);

  const fetchClientFallback = useCallback(async ({ isBackground = false, showProgress = true } = {}) => {
    const hasExisting = articlesRef.current.length > 0;
    const localArticles = [];
    const status = {};
    let done = 0;
    if (showProgress) setProgress({ done: 0, total: RSS_FEEDS.length });

    await Promise.race([
      Promise.allSettled(
        RSS_FEEDS.map(feed =>
          fetchOneFeed(feed).then(result => {
            if (!mountedRef.current) return;
            done++;
            status[feed.id] = { ok: result.ok, count: result.items.length, name: feed.name, type: feed.type };
            if (result.ok) localArticles.push(...result.items);
            if (showProgress) setProgress(p => ({ ...p, done }));
            // Only stream partial snapshots on true initial empty load — never wipe existing articles mid-refresh
            if (!isBackground && !hasExisting && done % 6 === 0) {
              const snap = [...localArticles].sort((a, b) => new Date(b.date) - new Date(a.date));
              commitArticles(snap);
              setFeedStatus({ ...status });
            }
          })
        )
      ),
      new Promise(res => setTimeout(res, 18_000)),
    ]);

    if (!mountedRef.current) return;
    const merged = hasExisting
      ? mergeArticles(articlesRef.current, localArticles)
      : dedup([...localArticles].sort((a, b) => new Date(b.date) - new Date(a.date)));

    // Only replace feedStatus if we actually got usable responses
    if (merged.length > 0) {
      commitArticles(merged);
      setFeedStatus(prev => ({ ...prev, ...status }));
      setLastUpdated(new Date());
      writeCache(merged, status, 'client');
      enhanceImages(merged);
    }
  }, [enhanceImages, commitArticles]);

  // -- Main fetch function ----------------------------------
  const fetch_ = useCallback(async (isRefresh = false, { manual = false } = {}) => {
    if (!mountedRef.current || inFlightRef.current) return;
    // Skip silent auto-refresh when tab is hidden
    if (isRefresh && !manual && typeof document !== 'undefined' && document.hidden) return;

    inFlightRef.current = true;
    const isSilentBg = isRefresh && !manual;

    try {
      // 1. Show cached data instantly on first load, then silently revalidate from backend
      const cached = readCache();
      if (cached && !isRefresh) {
        commitArticles(Array.isArray(cached.articles) ? cached.articles : []);
        setFeedStatus(cached.feedStatus || {});
        if (cached.archiveStats) setArchiveStats(cached.archiveStats);
        setLoading(false);
        try {
          const health = await checkBackendHealth();
          if (health.ok && mountedRef.current) {
            const { articles: arts, feedStatus: fs, archiveStats: nextStats } = await fetchFromBackend();
            if (mountedRef.current && arts.length > 0) {
              const merged = mergeArticles(articlesRef.current, arts);
              commitArticles(merged);
              setFeedStatus(prev => ({ ...prev, ...fs }));
              if (nextStats) setArchiveStats(nextStats);
              setBackendOnline(true);
              setLastUpdated(new Date());
              writeCache(merged, fs, 'backend', nextStats || cached.archiveStats || null);
              enhanceImages(merged);
            }
            if (health.wsEnabled) connectWS();
          } else if (mountedRef.current) {
            setBackendOnline(false);
          }
        } catch {
          if (mountedRef.current) setBackendOnline(false);
        }
        setIsRefreshing(false);
        inFlightRef.current = false;
        return;
      } else if (!isRefresh) {
        setLoading(true);
      } else if (manual) {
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
        const { articles: apiArticles, feedStatus: apiStatus, archiveStats: nextStats } = apiData;
        if (!apiArticles || apiArticles.length === 0) {
          throw new Error('No articles returned from API');
        }
        const merged = articlesRef.current.length > 0 && isRefresh
          ? mergeArticles(articlesRef.current, apiArticles)
          : dedup(apiArticles);
        commitArticles(merged);
        setFeedStatus(apiStatus);
        if (nextStats) setArchiveStats(nextStats);
        setBackendOnline(true);
        setLastUpdated(new Date());
        const feedTotal = Object.keys(apiStatus).length || RSS_FEEDS.length;
        setProgress({ done: feedTotal, total: feedTotal });
        writeCache(merged, apiStatus, 'backend', nextStats);
        connectWS();
        enhanceImages(merged);
      } catch (err) {
        if (!isSilentBg) console.warn('[API fetch failed, falling back to client]', err.message);
        setBackendOnline(false);
        await fetchClientFallback({ isBackground: isRefresh, showProgress: !isSilentBg });
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [connectWS, fetchClientFallback, enhanceImages, commitArticles]);

  useEffect(() => {
    mountedRef.current = true;
    fetch_(false);
    intervalRef.current = setInterval(() => fetch_(true, { manual: false }), REFRESH_MS);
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
    articles, archiveStats, loading, isRefreshing, feedStatus, lastUpdated,
    refetch: () => fetch_(true, { manual: true }),
    progress, connectedFeeds, govFeeds, mediaFeeds, intlFeeds,
    totalFeeds,
    backendOnline, wsConnected, newArticleToast,
  };
}






