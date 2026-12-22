import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { UI } from '../i18n/dictionaries.js';
import {
  formatDate as fmtDate,
  formatNumber as fmtNumber,
  formatTime as fmtTime,
  formatTimeAgo as fmtTimeAgo,
} from '../i18n/formatters.js';
import {
  hasLatin,
  localizeArticle as locArticle,
  localizeArticles as locArticles,
} from '../i18n/translator.js';
import { API_BASE_URL } from '../config.js';

export const LANG_STORAGE_KEY = 'ncig_newsroom_lang_v1';
export const TRANSLATION_CACHE_KEY = 'ncig_translations_ne_v1';
const MAX_CACHE_ENTRIES = 400;
const BATCH_SIZE = 15;

function isEditorHash(hashStr) {
  const raw = String(hashStr || '').replace(/^#\/?/, '').trim();
  const pagePart = raw.split('?')[0];
  return pagePart === 'editor' || pagePart === 'sources';
}

function readHashLang() {
  if (typeof window === 'undefined') return null;
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  const query = raw.split('?')[1] || '';
  const paramLang = new URLSearchParams(query).get('lang');
  return paramLang === 'en' || paramLang === 'ne' ? paramLang : null;
}

function readInitialLang() {
  const hashLang = readHashLang();
  if (hashLang) return hashLang;
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'en' || saved === 'ne') return saved;
  } catch {
    // ignore storage errors
  }
  return 'en';
}

function readTranslationCache() {
  try {
    const raw = localStorage.getItem(TRANSLATION_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeTranslationCache(cacheObj) {
  try {
    const entries = Object.entries(cacheObj);
    const trimmed = entries.length > MAX_CACHE_ENTRIES
      ? Object.fromEntries(entries.slice(entries.length - MAX_CACHE_ENTRIES))
      : cacheObj;
    localStorage.setItem(TRANSLATION_CACHE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore quota errors
  }
}

function syncLangToHash(targetLang) {
  if (typeof window === 'undefined') return;
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  if (isEditorHash(raw)) return;
  const [routePart, queryPart = ''] = raw.split('?');
  const route = routePart || 'front';
  const params = new URLSearchParams(queryPart);
  if (params.get('lang') === targetLang) return;
  params.set('lang', targetLang);
  const nextHash = `#/${route}?${params.toString()}`;
  try {
    window.history.replaceState(null, '', nextHash);
  } catch {
    // ignore history errors in restricted environments
  }
}

function resolveKey(obj, path) {
  const parts = String(path || '').split('.');
  let cur = obj;
  for (const p of parts) {
    if (cur && typeof cur === 'object' && p in cur) {
      cur = cur[p];
    } else {
      return undefined;
    }
  }
  return cur;
}

function makeTranslator(effectiveLang) {
  return (key, vars = null) => {
    const dict = UI[effectiveLang] || UI.en;
    let val = resolveKey(dict, key);
    if (val === undefined) {
      val = resolveKey(UI.en, key);
    }
    if (typeof val !== 'string') return String(key);
    if (vars && typeof vars === 'object') {
      for (const [k, v] of Object.entries(vars)) {
        const formattedVal = effectiveLang === 'ne' && typeof v === 'number'
          ? fmtNumber(v, 'ne')
          : String(v);
        val = val.replace(new RegExp(`\\{${k}\\}`, 'g'), formattedVal);
      }
    }
    return val;
  };
}

const LanguageContext = createContext(null);

export function LanguageProvider({ children, initialLang = null }) {
  const [lang, setLangState] = useState(() => (
    initialLang === 'en' || initialLang === 'ne' ? initialLang : readInitialLang()
  ));
  const [isEditorRoute, setIsEditorRoute] = useState(() => (
    typeof window !== 'undefined' ? isEditorHash(window.location.hash) : false
  ));
  const [translationCache, setTranslationCache] = useState(readTranslationCache);

  const queueRef = useRef([]);
  const queuedIdsRef = useRef(new Set());
  const inFlightRef = useRef(false);
  const stoppedRef = useRef(false);
  const mountedRef = useRef(true);
  const cacheRef = useRef(translationCache);
  cacheRef.current = translationCache;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Listen for hash changes for ?lang= and #/editor isolation
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onHashChange = () => {
      const editorActive = isEditorHash(window.location.hash);
      setIsEditorRoute(editorActive);
      if (!editorActive) {
        const hLang = readHashLang();
        if (hLang) {
          setLangState((prev) => (prev === hLang ? prev : hLang));
        }
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const effectiveLang = isEditorRoute ? 'en' : lang;
  const isNe = effectiveLang === 'ne';

  // Persist user preference (never overwritten by #/editor) & sync DOM/URL
  useEffect(() => {
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // ignore storage errors
    }
    if (!isEditorRoute) {
      syncLangToHash(lang);
    }
  }, [lang, isEditorRoute]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = effectiveLang;
    if (effectiveLang === 'ne') {
      document.documentElement.classList.add('lang-ne');
      document.title = UI.ne.siteTitle;
    } else {
      document.documentElement.classList.remove('lang-ne');
      document.title = UI.en.siteTitle;
    }
  }, [effectiveLang]);

  const setLang = useCallback((next) => {
    const valid = next === 'ne' ? 'ne' : 'en';
    stoppedRef.current = false;
    setLangState(valid);
  }, []);

  const toggleLang = useCallback(() => {
    stoppedRef.current = false;
    setLangState((prev) => (prev === 'ne' ? 'en' : 'ne'));
  }, []);

  // Sequential, throttled background translation queue (<= 15 per batch, max 1 in-flight, stops on 429/network error)
  const drainQueue = useCallback(async () => {
    if (inFlightRef.current || stoppedRef.current || effectiveLang !== 'ne') return;
    if (queueRef.current.length === 0) return;

    inFlightRef.current = true;
    try {
      while (queueRef.current.length > 0 && !stoppedRef.current && mountedRef.current) {
        const batch = queueRef.current.splice(0, BATCH_SIZE);
        for (const item of batch) {
          queuedIdsRef.current.delete(item.id);
        }

        const pending = batch.filter((item) => {
          const cached = cacheRef.current[item.id];
          if (cached?.title_ne && !hasLatin(cached.title_ne)) return false;
          return hasLatin(item.title) || hasLatin(item.description);
        });

        if (pending.length === 0) continue;

        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 9000);
        try {
          const res = await fetch(`${API_BASE_URL}/api/ai`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: ctrl.signal,
            body: JSON.stringify({
              action: 'translate',
              targetLang: 'ne',
              articles: pending.map((a) => ({
                id: String(a.id),
                title: String(a.title || '').slice(0, 300),
                description: String(a.description || '').slice(0, 1200),
              })),
            }),
          });
          clearTimeout(timer);

          if (res.status === 429 || !res.ok) {
            stoppedRef.current = true;
            break;
          }

          const ct = res.headers.get('content-type') || '';
          if (!ct.includes('application/json')) {
            stoppedRef.current = true;
            break;
          }

          const data = await res.json();
          const map = data?.translations;
          if (map && typeof map === 'object' && mountedRef.current) {
            setTranslationCache((prev) => {
              const next = { ...prev };
              for (const [id, tr] of Object.entries(map)) {
                if (tr && typeof tr.title_ne === 'string' && tr.title_ne.trim()) {
                  next[id] = {
                    title_ne: tr.title_ne.trim(),
                    description_ne: typeof tr.description_ne === 'string' ? tr.description_ne.trim() : '',
                    provider: tr.provider || data.provider || 'api',
                  };
                }
              }
              const keys = Object.keys(next);
              const capped = keys.length > MAX_CACHE_ENTRIES
                ? Object.fromEntries(Object.entries(next).slice(keys.length - MAX_CACHE_ENTRIES))
                : next;
              writeTranslationCache(capped);
              return capped;
            });
          }
        } catch {
          clearTimeout(timer);
          stoppedRef.current = true;
          break;
        }
      }
    } finally {
      inFlightRef.current = false;
    }
  }, [effectiveLang]);

  const enqueueTranslations = useCallback((articles = [], { prioritize = true } = {}) => {
    if (effectiveLang !== 'ne' || stoppedRef.current || !Array.isArray(articles) || articles.length === 0) {
      return;
    }
    const candidates = [];
    for (const a of articles) {
      if (!a || !a.id) continue;
      const id = String(a.id);
      if (queuedIdsRef.current.has(id)) continue;
      const cached = cacheRef.current[id];
      if (cached?.title_ne && !hasLatin(cached.title_ne)) continue;
      if (a.title_ne && !hasLatin(a.title_ne)) continue;
      if (!hasLatin(a.title) && !hasLatin(a.description)) continue;
      queuedIdsRef.current.add(id);
      candidates.push({ id, title: a.title || '', description: a.description || '' });
    }
    if (candidates.length === 0) return;

    if (prioritize) {
      queueRef.current = [...candidates, ...queueRef.current];
    } else {
      queueRef.current.push(...candidates);
    }
    drainQueue();
  }, [effectiveLang, drainQueue]);

  const t = useMemo(() => makeTranslator(effectiveLang), [effectiveLang]);

  const formatNumber = useCallback(
    (val, opts) => fmtNumber(val, effectiveLang, opts),
    [effectiveLang]
  );
  const formatDate = useCallback(
    (val, opts) => fmtDate(val, effectiveLang, opts),
    [effectiveLang]
  );
  const formatTime = useCallback(
    (val, opts) => fmtTime(val, effectiveLang, opts),
    [effectiveLang]
  );
  const formatTimeAgo = useCallback(
    (val) => fmtTimeAgo(val, effectiveLang),
    [effectiveLang]
  );
  const localizeArticle = useCallback(
    (article) => locArticle(article, effectiveLang, translationCache),
    [effectiveLang, translationCache]
  );
  const localizeArticles = useCallback(
    (list) => locArticles(list, effectiveLang, translationCache),
    [effectiveLang, translationCache]
  );

  const value = useMemo(() => ({
    lang,
    effectiveLang,
    isNe,
    isEditorRoute,
    setIsEditorRoute,
    setLang,
    toggleLang,
    t,
    formatNumber,
    formatDate,
    formatTime,
    formatTimeAgo,
    localizeArticle,
    localizeArticles,
    enqueueTranslations,
    translationCache,
  }), [
    lang,
    effectiveLang,
    isNe,
    isEditorRoute,
    setLang,
    toggleLang,
    t,
    formatNumber,
    formatDate,
    formatTime,
    formatTimeAgo,
    localizeArticle,
    localizeArticles,
    enqueueTranslations,
    translationCache,
  ]);

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

const FALLBACK_CTX = {
  lang: 'en',
  effectiveLang: 'en',
  isNe: false,
  isEditorRoute: false,
  setIsEditorRoute: () => {},
  setLang: () => {},
  toggleLang: () => {},
  t: makeTranslator('en'),
  formatNumber: (v, o) => fmtNumber(v, 'en', o),
  formatDate: (v, o) => fmtDate(v, 'en', o),
  formatTime: (v, o) => fmtTime(v, 'en', o),
  formatTimeAgo: (v) => fmtTimeAgo(v, 'en'),
  localizeArticle: (a) => a,
  localizeArticles: (list) => list,
  enqueueTranslations: () => {},
  translationCache: {},
};

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  return ctx || FALLBACK_CTX;
}

export function LanguageToggle({ compact = false, className = '' }) {
  const { effectiveLang, isEditorRoute, setLang } = useLanguage();
  if (isEditorRoute) return null;
  const isNe = effectiveLang === 'ne';

  return (
    <div
      className={`newsroom-lang-toggle ${compact ? 'is-compact' : ''} ${className}`.trim()}
      role="group"
      aria-label={isNe ? 'भाषा छान्नुहोस्' : 'Select language'}
      data-testid="global-lang-toggle"
    >
      <button
        type="button"
        className={effectiveLang === 'en' ? 'active' : ''}
        onClick={() => setLang('en')}
        aria-pressed={effectiveLang === 'en'}
      >
        {isNe ? (compact ? 'अं' : 'अंग्रेजी') : (compact ? 'EN' : 'English')}
      </button>
      <button
        type="button"
        className={effectiveLang === 'ne' ? 'active' : ''}
        onClick={() => setLang('ne')}
        aria-pressed={effectiveLang === 'ne'}
      >
        {compact ? 'ने' : 'नेपाली'}
      </button>
    </div>
  );
}
