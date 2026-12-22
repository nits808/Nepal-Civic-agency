import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { CAT_COLORS, CAT_ICONS } from './data.js';
import { useLanguage } from './context/LanguageContext.jsx';
import { localizeCategory, localizeProvince } from './i18n/translator.js';

const PAGE_SHORTCUTS_META = [
  { id: 'dashboard', icon: '📊', en: 'Dashboard', enDesc: 'Live news feed & charts', ne: 'ड्यासबोर्ड', neDesc: 'प्रत्यक्ष समाचार फिड र चार्ट' },
  { id: 'map', icon: '🗺️', en: 'Nepal Map', enDesc: 'Province-level article heatmap', ne: 'नेपाल नक्सा', neDesc: 'प्रदेश र जिल्लागत समाचार नक्सा' },
  { id: 'analytics', icon: '📈', en: 'Analytics', enDesc: 'Category & source intelligence', ne: 'विश्लेषण', neDesc: 'वर्ग र स्रोत विश्लेषण' },
  { id: 'explorer', icon: '🔍', en: 'Graph Explorer', enDesc: 'Government decisions & dossiers', ne: 'नीति तथा समाचार खोज', neDesc: 'सरकारी निर्णय र प्रकरण अभिलेख' },
  { id: 'projects', icon: '🏗️', en: 'Projects Tracker', enDesc: 'Infrastructure project tracker', ne: 'परियोजना अनुगमन', neDesc: 'राष्ट्रिय पूर्वाधार परियोजना विवरण' },
  { id: 'sentiment', icon: '🧠', en: 'Mood Intelligence', enDesc: 'NLP sentiment analysis', ne: 'जनमत मापन', neDesc: 'नागरिक जनमत तथा भावना विश्लेषण' },
  { id: 'chat', icon: '🤖', en: 'AI Assistant', enDesc: 'Civic AI chat interface', ne: 'समाचार सहायक', neDesc: 'द्विभाषी एआई समाचार सहायक' },
  { id: 'front', icon: '🏠', en: 'Front Page', enDesc: 'News homepage & hero highlights', ne: 'मुख्य पृष्ठ', neDesc: 'मुख्य समाचार पृष्ठ र प्रमुख अपडेट' },
];

function fuzzyMatch(text, query) {
  if (!query) return true;
  const t = String(text || '').toLowerCase();
  const q = String(query || '').toLowerCase();
  let qi = 0;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) qi++;
  }
  return qi === q.length;
}

function scoreMatch(text, query) {
  if (!query) return 0;
  const t = String(text || '').toLowerCase();
  const q = String(query || '').toLowerCase();
  if (t.startsWith(q)) return 3;
  if (t.includes(q)) return 2;
  if (fuzzyMatch(t, q)) return 1;
  return 0;
}

export default function CommandPalette({ articles = [], setPage, isOpen, onClose, onOpenArticle }) {
  const { effectiveLang, isNe, localizeArticle, formatNumber } = useLanguage();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setCursor(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [isOpen]);

  const pageShortcuts = useMemo(() => (
    PAGE_SHORTCUTS_META.map((p) => ({
      id: p.id,
      icon: p.icon,
      label: isNe ? p.ne : p.en,
      desc: isNe ? p.neDesc : p.enDesc,
      enLabel: p.en,
    }))
  ), [isNe]);

  const results = useMemo(() => {
    const q = query.trim();
    const out = [];

    pageShortcuts.forEach((p) => {
      const score = Math.max(
        scoreMatch(p.label, q),
        scoreMatch(p.desc, q),
        scoreMatch(p.enLabel, q),
        scoreMatch(p.id, q)
      );
      if (!q || score > 0) {
        out.push({ type: 'page', score, ...p });
      }
    });

    if (q.length >= 2) {
      const matched = articles
        .map((raw) => {
          const localized = localizeArticle(raw);
          const score = Math.max(
            scoreMatch(localized.title, q) * 2,
            scoreMatch(raw.title, q) * 2,
            scoreMatch(localized.categoryLabel || raw.category || '', q),
            scoreMatch(localized.provinceLabel || raw.province || '', q),
            scoreMatch(localized.source || raw.source || '', q)
          );
          return { type: 'article', score, article: localized, rawArticle: raw };
        })
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 8);
      out.push(...matched);
    }

    out.sort((a, b) => {
      if (!q) return a.type === 'page' ? -1 : 1;
      if (a.type !== b.type) return a.type === 'article' ? -1 : 1;
      return b.score - a.score;
    });

    return out.slice(0, 10);
  }, [query, articles, pageShortcuts, localizeArticle]);

  useEffect(() => {
    setCursor(results.length > 0 ? 0 : -1);
  }, [results]);

  useEffect(() => {
    if (cursor < 0) return;
    const el = listRef.current?.children[cursor];
    el?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  const selectItem = useCallback((item) => {
    if (!item) return;
    if (item.type === 'page') {
      setPage(item.id);
    } else if (item.type === 'article') {
      setPage('dashboard');
      onOpenArticle?.(item.rawArticle || item.article);
    }
    onClose();
  }, [setPage, onOpenArticle, onClose]);

  const handleKey = useCallback((e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (results.length > 0) setCursor((c) => Math.min(c + 1, results.length - 1));
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.length > 0) setCursor((c) => Math.max(c - 1, 0));
    }
    if (e.key === 'Enter' && cursor >= 0 && results[cursor]) selectItem(results[cursor]);
    if (e.key === 'Escape') onClose();
  }, [cursor, results, selectItem, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const onGlobalKey = (e) => {
      if (document.activeElement === inputRef.current) return;
      handleKey(e);
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [isOpen, handleKey]);

  if (!isOpen) return null;

  return (
    <>
      <div className="cmd-backdrop" onClick={onClose} />

      <div className="cmd-palette" role="dialog" aria-modal="true" aria-label={isNe ? 'द्रुत खोजी' : 'Command palette'}>
        <div className="cmd-input-row">
          <span className="cmd-search-ico">🔍</span>
          <input
            ref={inputRef}
            className="cmd-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKey}
            placeholder={isNe ? 'पृष्ठ, समाचार, प्रदेश खोज्नुहोस्…' : 'Search pages, articles, provinces…'}
            autoComplete="off"
            spellCheck="false"
          />
          {query && (
            <button className="cmd-clear-btn" onClick={() => { setQuery(''); inputRef.current?.focus(); }}>
              ✕
            </button>
          )}
          <kbd className="cmd-esc-hint">{isNe ? 'बन्द' : 'Esc'}</kbd>
        </div>

        <div ref={listRef} className="cmd-results">
          {results.length === 0 && (
            <div className="cmd-empty">
              <div className="cmd-empty-ico">🔎</div>
              {isNe ? `"${query}" का लागि नतिजा भेटिएन` : `No results for "${query}"`}
            </div>
          )}

          {results.map((item, i) => {
            const rawCat = item.article?._rawCategory || item.article?.category || 'politics';
            return (
              <button
                key={i}
                className={`cmd-item ${i === cursor ? 'cmd-item-active' : ''} cmd-item-${item.type}`}
                onClick={() => selectItem(item)}
                onMouseEnter={() => setCursor(i)}
              >
                {item.type === 'page' ? (
                  <>
                    <span className="cmd-item-icon">{item.icon}</span>
                    <span className="cmd-item-body">
                      <span className="cmd-item-title">{item.label}</span>
                      <span className="cmd-item-sub">{item.desc}</span>
                    </span>
                    <span className="cmd-item-tag">{isNe ? 'पृष्ठ' : 'Page'}</span>
                  </>
                ) : (
                  <>
                    <span className="cmd-item-icon" style={{ color: CAT_COLORS[rawCat] || '#64748b' }}>
                      {CAT_ICONS[rawCat] || '📰'}
                    </span>
                    <span className="cmd-item-body">
                      <span className="cmd-item-title">{item.article.title}</span>
                      <span className="cmd-item-sub">
                        {item.article.source} · {item.article.timeAgo}
                        {item.article.province ? ` · ${localizeProvince(item.article._rawProvince || item.article.province, effectiveLang)}` : ''}
                      </span>
                    </span>
                    <span
                      className="cmd-item-tag"
                      style={{ background: `${CAT_COLORS[rawCat]}18`, color: CAT_COLORS[rawCat] }}
                    >
                      {localizeCategory(rawCat, effectiveLang)}
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>

        <div className="cmd-footer">
          <span><kbd>↑↓</kbd> {isNe ? 'सार्नुहोस्' : 'Navigate'}</span>
          <span><kbd>↵</kbd> {isNe ? 'छान्नुहोस्' : 'Select'}</span>
          <span><kbd>{isNe ? 'बन्द' : 'Esc'}</kbd> {isNe ? 'बन्द गर्नुहोस्' : 'Close'}</span>
          <span style={{ marginLeft: 'auto', opacity: 0.5 }}>
            {isNe ? `${formatNumber(results.length)} नतिजा` : `${results.length} results`}
          </span>
        </div>
      </div>
    </>
  );
}
