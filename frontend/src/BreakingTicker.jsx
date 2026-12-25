import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { isSourceVerified } from './data.js';
import { useLanguage } from './context/LanguageContext.jsx';
import { localizeSourceInitials } from './i18n/translator.js';

const BREAKING_KEYWORDS = [
  'earthquake', 'flood', 'landslide', 'killed', 'dead', 'death', 'fire',
  'blast', 'explosion', 'arrested', 'breaking', 'urgent', 'alert', 'emergency',
  'disaster', 'rescue', 'missing', 'collapsed', 'avalanche', 'cyclone', 'storm',
  'shooting', 'attack', 'crisis', 'blackout', 'shutdown', 'protest', 'resign',
  'impeach', 'suspend', 'banned', 'strike', 'riot', 'violence', 'rape', 'murder',
  'भूकम्प', 'बाढी', 'पहिरो', 'मृत्यु', 'आगलागी', 'विस्फोट', 'पक्राउ', 'आपतकालीन',
];

const URGENT_KEYWORDS = [
  'earthquake', 'flood', 'landslide', 'killed', 'fire', 'blast', 'explosion',
  'avalanche', 'cyclone', 'shooting', 'attack', 'collapse',
  'भूकम्प', 'बाढी', 'पहिरो', 'मृत्यु', 'आगलागी', 'विस्फोट',
];

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const BREAKING_RES = BREAKING_KEYWORDS.map((kw) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(kw)}(?![\\p{L}\\p{N}])`, 'iu'));
const URGENT_RES = URGENT_KEYWORDS.map((kw) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(kw)}(?![\\p{L}\\p{N}])`, 'iu'));

function isBreaking(article) {
  const text = `${article.title || ''} ${article.description || ''}`;
  return BREAKING_RES.some((re) => re.test(text));
}

function isUrgent(article) {
  const text = `${article.title || ''} ${article.description || ''}`;
  return URGENT_RES.some((re) => re.test(text));
}

function TickerItem({ article, rawArticle, onClick, isDuplicate = false, effectiveLang, t }) {
  const urgent = isUrgent(rawArticle);
  const initials = localizeSourceInitials(rawArticle.source, effectiveLang);
  const verified = isSourceVerified(rawArticle.source);
  return (
    <span
      className={`ticker-item ${urgent ? 'ticker-urgent' : ''}`}
      onClick={() => onClick(article)}
      role="button"
      tabIndex={isDuplicate ? -1 : 0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick(article);
        }
      }}
    >
      <span className="ticker-src-badge">
        {initials}
        {verified && <span className="ticker-verified" aria-label={t('verifiedSource')}>✓</span>}
      </span>
      {urgent && <span className="ticker-urgent-tag">{t('urgentBadge')}</span>}
      <span className="ticker-title">{article.title}</span>
      <span className="ticker-time">{article.timeAgo}</span>
      <span className="ticker-dot-sep" aria-hidden="true">•</span>
    </span>
  );
}

export default function BreakingTicker({ articles = [] }) {
  const { effectiveLang, isNe, localizeArticle, formatNumber, t } = useLanguage();
  const [visible, setVisible] = useState(true);
  const [paused, setPaused] = useState(false);
  const [activeArticle, setActiveArticle] = useState(null);
  const scrollRef = useRef(null);

  const breakingRaw = useMemo(() => articles.filter(isBreaking).slice(0, 15), [articles]);
  const breaking = useMemo(
    () => breakingRaw.map((raw) => ({ raw, localized: localizeArticle(raw) })),
    [breakingRaw, localizeArticle]
  );

  const handleArticleClick = useCallback((article) => {
    setActiveArticle((a) => (a?.id && article?.id ? a.id === article.id : a?.link === article.link) ? null : article);
  }, []);

  if (!visible || breaking.length === 0) return null;

  const activeLocalized = activeArticle ? localizeArticle(activeArticle) : null;

  return (
    <>
      <div
        className={`breaking-ticker-bar ${paused ? 'paused' : ''}`}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onTouchStart={() => setPaused(true)}
        onTouchEnd={() => setPaused(false)}
      >
        <div className="breaking-label">
          <span className="ticker-live-pill">
            <span className="breaking-dot" />
            {t('liveBadge')}
          </span>
        </div>

        <div className="breaking-scroll-wrap" ref={scrollRef}>
          <div className={`breaking-scroll-inner ${paused ? 'scroll-paused' : ''}`}>
            {[0, 1].map((pass) => (
              <span key={pass} aria-hidden={pass === 1}>
                {breaking.map(({ raw, localized }, i) => (
                  <TickerItem
                    key={`${pass}-${i}`}
                    article={localized}
                    rawArticle={raw}
                    isDuplicate={pass === 1}
                    onClick={handleArticleClick}
                    effectiveLang={effectiveLang}
                    t={t}
                  />
                ))}
              </span>
            ))}
          </div>
        </div>

        <div className="breaking-controls">
          <button
            className={`ticker-pause-btn ${paused ? 'active' : ''}`}
            onClick={() => setPaused((p) => !p)}
            title={paused ? (isNe ? 'पुनः चलाउनुहोस्' : 'Resume ticker') : (isNe ? 'रोक्नुहोस्' : 'Pause ticker')}
          >
            {paused ? '▶' : '⏸'}
          </button>
          <span className="ticker-count">{formatNumber(breaking.length)}</span>
          <button
            className="breaking-close"
            onClick={() => setVisible(false)}
            title={isNe ? 'लुकाउनुहोस्' : 'Dismiss ticker'}
          >✕</button>
        </div>
      </div>

      {activeLocalized && (
        <div className="ticker-preview-bar">
          <div className="ticker-preview-src">
            <span className="ticker-preview-badge">
              {localizeSourceInitials(activeLocalized._rawSource || activeLocalized.source, effectiveLang)}
              {isSourceVerified(activeLocalized._rawSource || activeLocalized.source) && ' ✓'}
            </span>
            {activeLocalized.source}
          </div>
          <div className="ticker-preview-title">{activeLocalized.title}</div>
          <div className="ticker-preview-actions">
            <a
              href={activeLocalized.link}
              target="_blank"
              rel="noopener noreferrer"
              className="ticker-preview-btn"
            >
              {t('readFull')}
            </a>
            <button className="ticker-preview-close" onClick={() => setActiveArticle(null)}>✕</button>
          </div>
        </div>
      )}
    </>
  );
}
