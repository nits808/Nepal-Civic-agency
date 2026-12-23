import React, { useMemo, useState, useEffect, useCallback } from 'react';
import { CAT_ICONS, CAT_COLORS, PROVINCES } from './data.js';
import { clusterArticles, buildArticleClusterLookup } from './utils/clustering.js';
import { generateNewsroomArticle } from './utils/newsroomEngine.js';
import { useModal } from './ModalContext.jsx';
import FeedPostCard from './components/FeedPostCard.jsx';
import { useLanguage, LanguageToggle } from './context/LanguageContext.jsx';
import { localizeCategory, localizeProvince } from './i18n/translator.js';

const LIKES_KEY = 'ncig_feed_likes_v1';
const SAVES_KEY = 'ncig_feed_bookmarks_v1';
const PAGE_STEP = 20;

const FEED_CAT_IDS = [
  { id: 'all',            icon: '✨' },
  { id: 'saved',          icon: '🔖' },
  { id: 'disaster',       icon: CAT_ICONS.disaster },
  { id: 'politics',       icon: CAT_ICONS.politics },
  { id: 'economy',        icon: CAT_ICONS.economy },
  { id: 'infrastructure', icon: CAT_ICONS.infrastructure },
  { id: 'law',            icon: CAT_ICONS.law },
  { id: 'health',         icon: CAT_ICONS.health },
  { id: 'education',      icon: CAT_ICONS.education },
  { id: 'technology',     icon: CAT_ICONS.technology },
  { id: 'environment',    icon: CAT_ICONS.environment },
  { id: 'tourism',        icon: CAT_ICONS.tourism },
  { id: 'sports',         icon: CAT_ICONS.sports },
  { id: 'international',  icon: CAT_ICONS.international },
];

function readIdSet(key) {
  try {
    const raw = localStorage.getItem(key);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function writeIdSet(key, set) {
  try {
    localStorage.setItem(key, JSON.stringify([...set].slice(-500)));
  } catch {
    // ignore storage errors
  }
}

function FeedSkeleton() {
  return (
    <div className="fb-post-card fb-skeleton" aria-hidden="true">
      <div className="fb-post-head">
        <div className="skel" style={{ width: 38, height: 38, borderRadius: '50%' }} />
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="skel" style={{ width: '40%', height: 12 }} />
          <div className="skel" style={{ width: '28%', height: 10 }} />
        </div>
      </div>
      <div style={{ padding: '0 16px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="skel" style={{ width: '92%', height: 18 }} />
        <div className="skel" style={{ width: '75%', height: 14 }} />
      </div>
      <div className="skel" style={{ width: '100%', aspectRatio: '16 / 9', borderRadius: 0 }} />
    </div>
  );
}

const INTL_WIRE_RE = /\b(reuters|associated press|ap news|al jazeera|bbc|cnn|tass|abc news|guardian|new york times|washington post|deutsche welle|\bdw\b|france 24|dailymaverick|daily maverick|greaterkashmir|greater kashmir|morungexpress|morung express|highlandpost|highland post|xinhua|bloomberg|afp)\b/i;
const NEPAL_MENTION_RE = /\b(nepal|nepali|nepalese|kathmandu|pokhara|lalitpur|bhaktapur|biratnagar|birgunj|butwal|dharan|bharatpur|hetauda|nepalgunj|dhangadhi|janakpur|koshi|madhesh|bagmati|gandaki|lumbini|karnali|sudurpashchim|everest|sagarmatha|melamchi|ciaa|nrb|nepse|oli|deuba|prachanda|balen)\b|नेपाल|काठमाडौँ|पोखरा|ललितपुर|भक्तपुर|कोशी|मधेश|बागमती|गण्डकी|लुम्बिनी|कर्णाली|सुदूरपश्चिम/i;

function isInternationalArticle(a) {
  if (!a) return false;
  const hay = `${a.title || ''} ${a.description || ''}`;
  if (NEPAL_MENTION_RE.test(hay)) return false;
  if (a.category === 'international' || a.province === 'International' || a.district === 'International') return true;
  if (a.feedType === 'intl' || a.feed_type === 'intl') return true;
  if (INTL_WIRE_RE.test(a.source || '')) return true;
  return false;
}

export default function FrontPage({ articles = [], loading, setPage, backendOnline }) {
  const { openModal } = useModal();
  const { effectiveLang, isNe, setLang, t, formatNumber, localizeArticle, localizeArticles } = useLanguage();
  const [regionTab, setRegionTab] = useState('all'); // 'all' | 'nepal' | 'international'
  const [activeCat, setActiveCat] = useState('all');
  const [province, setProvince] = useState('all');
  const [sortBy, setSortBy] = useState('latest');
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_STEP);
  const [likedIds, setLikedIds] = useState(() => readIdSet(LIKES_KEY));
  const [savedIds, setSavedIds] = useState(() => readIdSet(SAVES_KEY));

  useEffect(() => {
    setVisibleCount(PAGE_STEP);
  }, [regionTab, activeCat, province, sortBy, search]);

  const toggleLike = useCallback((id) => {
    if (!id) return;
    setLikedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      writeIdSet(LIKES_KEY, next);
      return next;
    });
  }, []);

  const toggleSave = useCallback((id) => {
    if (!id) return;
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      writeIdSet(SAVES_KEY, next);
      return next;
    });
  }, []);

  const localizedArticles = useMemo(
    () => localizeArticles(articles),
    [articles, localizeArticles]
  );

  const clusters = useMemo(() => clusterArticles(articles, { threshold: 0.32, maxItems: 350 }), [articles]);
  const clusterLookup = useMemo(() => buildArticleClusterLookup(clusters), [clusters]);
  const dispatch = useMemo(
    () => generateNewsroomArticle(localizedArticles, { edition: 'all', windowHours: 48, lang: effectiveLang }),
    [localizedArticles, effectiveLang]
  );

  const disasterAlerts = useMemo(
    () => articles.filter((a) => a.category === 'disaster').slice(0, 4).map((a) => ({
      raw: a,
      localized: localizeArticle(a),
    })),
    [articles, localizeArticle]
  );

  const feedCats = useMemo(() => (
    FEED_CAT_IDS.map((c) => ({
      ...c,
      label: c.id === 'all'
        ? t('forYou')
        : c.id === 'saved'
          ? t('saved')
          : localizeCategory(c.id, effectiveLang),
    }))
  ), [effectiveLang, t]);

  const regionCounts = useMemo(() => {
    let nepal = 0;
    let intl = 0;
    for (const a of articles) {
      if (isInternationalArticle(a)) intl += 1;
      else nepal += 1;
    }
    return { all: articles.length, nepal, international: intl };
  }, [articles]);

  const filteredPosts = useMemo(() => {
    let list = articles;
    if (regionTab === 'nepal') {
      list = list.filter((a) => !isInternationalArticle(a));
    } else if (regionTab === 'international') {
      list = list.filter((a) => isInternationalArticle(a));
    }
    if (activeCat === 'saved') {
      list = list.filter((a) => savedIds.has(a.id));
    } else if (activeCat !== 'all') {
      list = list.filter((a) => a.category === activeCat);
    }
    if (regionTab !== 'international' && province !== 'all') {
      list = list.filter((a) => a.province === province);
    }
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter((a) => {
        const locA = localizeArticle(a);
        return `${a.title || ''} ${a.description || ''} ${a.source || ''} ${a.district || ''} ${a.province || ''} ${locA.title || ''} ${locA.description || ''} ${locA.source || ''} ${locA.district || ''} ${locA.province || ''}`
          .toLowerCase()
          .includes(q);
      });
    }
    if (sortBy === 'trending') {
      list = [...list].sort((a, b) => {
        const sa = clusterLookup.get(a.id)?.score || 0;
        const sb = clusterLookup.get(b.id)?.score || 0;
        return sb - sa;
      });
    }
    return list;
  }, [articles, regionTab, activeCat, province, search, sortBy, savedIds, clusterLookup, localizeArticle]);

  const shownPosts = filteredPosts.slice(0, visibleCount);
  const remaining = Math.max(0, filteredPosts.length - shownPosts.length);

  const openNewsroomBrief = (preferredLang = effectiveLang) => {
    setLang(preferredLang);
    window.history.replaceState(null, '', `#/analytics?tab=newsroom&lang=${encodeURIComponent(preferredLang)}`);
    setPage('analytics');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  return (
    <div className="frontpage-wrapper">
      <header className="front-header">
        <div className="front-logo">
          <img className="logo-flag" src="/nepal-flag.svg" alt={isNe ? 'नेपालको झण्डा' : 'Nepal Flag'} />
          <div className="logo-title">
            <span className="logo-main">{t('frontTitle')}</span>
            <span className="logo-sub">{t('frontSub')}</span>
          </div>
        </div>
        <div className="front-actions">
          <LanguageToggle />
          {backendOnline !== undefined && (
            <div className={`backend-badge ${backendOnline ? 'backend-online' : 'backend-offline'}`}>
              <span className={`conn-dot ${backendOnline ? 'ok' : 'error'}`} />
              {backendOnline ? t('liveApi') : t('rssMode')}
            </div>
          )}
          <button type="button" className="enter-btn" onClick={() => setPage('dashboard')}>
            {t('dashboardsBtn')}
          </button>
        </div>
      </header>

      <div className="fb-mobile-cats" role="tablist" aria-label={t('feedChannels')}>
        {feedCats.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={activeCat === c.id}
            className={`fb-mobile-cat-pill ${activeCat === c.id ? 'active' : ''}`}
            onClick={() => setActiveCat(c.id)}
          >
            <span>{c.icon}</span>
            <span>{c.id === 'saved' ? `${c.label} (${formatNumber(savedIds.size)})` : c.label}</span>
          </button>
        ))}
      </div>

      <main className="fb-feed-shell">
        <aside className="fb-left-rail" aria-label={t('feedChannels')}>
          <div className="fb-rail-card">
            <div className="fb-rail-title">{t('feedChannels')}</div>
            <nav className="fb-rail-nav">
              {feedCats.map((c) => {
                const clr = CAT_COLORS[c.id] || '#1a6aff';
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`fb-rail-btn ${activeCat === c.id ? 'active' : ''}`}
                    style={activeCat === c.id ? { borderLeftColor: clr, color: clr } : undefined}
                    onClick={() => setActiveCat(c.id)}
                  >
                    <span className="fb-rail-ico">{c.icon}</span>
                    <span>{c.label}</span>
                    {c.id === 'saved' && (
                      <span className="fb-rail-count">{formatNumber(savedIds.size)}</span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        </aside>

        <section className="fb-center-stream" aria-label={t('frontSub')}>
          <div
            role="tablist"
            aria-label={isNe ? 'समाचार क्षेत्र छान्नुहोस्' : 'News sections'}
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
              gap: 8,
              marginBottom: 12,
              padding: 6,
              borderRadius: 14,
              background: 'var(--card-bg, var(--bg-2))',
              border: '1px solid var(--border)',
            }}
          >
            {[
              { id: 'all', label: isNe ? 'सबै समाचार' : 'All News', icon: '✨', count: regionCounts.all },
              { id: 'nepal', label: isNe ? 'नेपाल' : 'Nepal', icon: '🇳🇵', count: regionCounts.nepal },
              { id: 'international', label: isNe ? 'अन्तर्राष्ट्रिय' : 'International', icon: '🌍', count: regionCounts.international },
            ].map((tab) => {
              const active = regionTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setRegionTab(tab.id);
                    if (tab.id === 'international') setProvince('all');
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    padding: '9px 10px',
                    borderRadius: 10,
                    border: 'none',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    fontWeight: 700,
                    fontSize: '0.86rem',
                    whiteSpace: 'nowrap',
                    background: active ? '#1a6aff' : 'transparent',
                    color: active ? '#ffffff' : 'var(--text-2)',
                    transition: 'background 0.15s ease, color 0.15s ease',
                  }}
                >
                  <span aria-hidden="true">{tab.icon}</span>
                  <span>{tab.label}</span>
                  <span
                    style={{
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      padding: '1px 6px',
                      borderRadius: 999,
                      background: active ? 'rgba(255,255,255,0.22)' : 'var(--bg-3, rgba(127,127,127,0.14))',
                      color: active ? '#ffffff' : 'var(--text-3)',
                    }}
                  >
                    {loading ? '…' : formatNumber(tab.count)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="fb-control-bar">
            <div className="fb-search-row">
              <span aria-hidden="true">🔍</span>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('searchFeedPlaceholder')}
                aria-label={t('searchFeedPlaceholder')}
              />
              {search && (
                <button type="button" className="fb-clear-btn" onClick={() => setSearch('')} aria-label={t('close')}>
                  ✕
                </button>
              )}
            </div>
            <div className="fb-filter-row">
              <div className="fb-sort-group" role="group" aria-label={isNe ? 'क्रमबद्ध गर्नुहोस्' : 'Sort posts'}>
                <button
                  type="button"
                  className={`chip ${sortBy === 'latest' ? 'on' : ''}`}
                  onClick={() => setSortBy('latest')}
                >
                  🕒 {t('latest')}
                </button>
                <button
                  type="button"
                  className={`chip ${sortBy === 'trending' ? 'on' : ''}`}
                  onClick={() => setSortBy('trending')}
                >
                  🔥 {t('trending')}
                </button>
              </div>
              {regionTab !== 'international' && (
                <select
                  className="fb-prov-select"
                  value={province}
                  onChange={(e) => setProvince(e.target.value)}
                  aria-label={t('allProvinces')}
                >
                  <option value="all">{t('allProvinces')}</option>
                  {PROVINCES.map((p) => (
                    <option key={p.code} value={p.name}>
                      {localizeProvince(p.name, effectiveLang)}
                    </option>
                  ))}
                </select>
              )}
              <span className="fb-count-pill">
                {loading ? t('loading') : `${formatNumber(filteredPosts.length)} ${t('posts')}`}
              </span>
            </div>
          </div>

          {!loading && !dispatch.empty && (
            <div
              className="fb-newsroom-banner fb-mobile-only-banner"
              onClick={() => openNewsroomBrief(effectiveLang)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && openNewsroomBrief(effectiveLang)}
            >
              <div className="fb-nr-kicker">
                {isNe ? '📰 दैनिक संक्षेप · नागरिक संस्करण' : '📰 DAILY BRIEFING · EN / नेपाली'}
              </div>
              <div className="fb-nr-head">{dispatch.headline}</div>
              {dispatch.leadStory?.headline && (
                <div className="fb-nr-sub">{dispatch.leadStory.headline}</div>
              )}
              <div className="fb-nr-cta">{t('readDailyBriefing')}</div>
            </div>
          )}

          {loading ? (
            <>
              <FeedSkeleton />
              <FeedSkeleton />
              <FeedSkeleton />
            </>
          ) : shownPosts.length === 0 ? (
            <div className="fb-empty-card">
              <div style={{ fontSize: '2.2rem', marginBottom: 8 }}>
                {activeCat === 'saved' ? '🔖' : '🔎'}
              </div>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>
                {activeCat === 'saved' ? t('noSavedPosts') : t('noMatchingPosts')}
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-3)' }}>
                {activeCat === 'saved' ? t('savedHint') : t('searchHint')}
              </div>
            </div>
          ) : (
            <>
              {shownPosts.map((article) => (
                <FeedPostCard
                  key={article.id}
                  article={article}
                  clusterInfo={clusterLookup.get(article.id)}
                  liked={likedIds.has(article.id)}
                  saved={savedIds.has(article.id)}
                  onToggleLike={toggleLike}
                  onToggleSave={toggleSave}
                />
              ))}

              {remaining > 0 && (
                <button
                  type="button"
                  className="fb-load-more-btn"
                  onClick={() => setVisibleCount((c) => c + PAGE_STEP)}
                >
                  {t('loadMore', { n: Math.min(PAGE_STEP, remaining), rem: remaining })}
                </button>
              )}
            </>
          )}
        </section>

        <aside className="fb-right-rail" aria-label={t('exploreIntelligence')}>
          {!loading && !dispatch.empty && (
            <div className="fb-rail-card fb-newsroom-rail">
              <div className="fb-nr-masthead">
                <span>{t('todaysBriefing')}</span>
                <span>{formatNumber(dispatch.meta.readMinutes)} {isNe ? 'मिनेट' : 'min'}</span>
              </div>
              <h4 className="fb-nr-title">{dispatch.headline}</h4>
              <ul className="fb-nr-bullets">
                {dispatch.leadStory?.headline && (
                  <li>{dispatch.leadStory.headline}</li>
                )}
                {dispatch.takeaways.slice(0, 2).map((item, i) => (
                  <li key={i}>{item.text}</li>
                ))}
              </ul>
              <p className="fb-nr-meta">
                {isNe
                  ? `${formatNumber(dispatch.meta.sourcesCount)} प्रमाणित स्रोत · ${formatNumber(dispatch.meta.articlesScanned)} रिपोर्ट`
                  : `${dispatch.meta.sourcesCount} verified outlets · ${dispatch.meta.articlesScanned} reports`}
              </p>
              <div className="fb-nr-actions">
                <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={() => openNewsroomBrief(effectiveLang)}>
                  {t('readBrief')}
                </button>
                {!isNe && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => openNewsroomBrief('ne')}
                    title="Read in Nepali"
                  >
                    नेपाली
                  </button>
                )}
              </div>
            </div>
          )}

          {disasterAlerts.length > 0 && (
            <div className="fb-rail-card" style={{ borderTop: '3px solid #ef4444' }}>
              <div className="fb-rail-title" style={{ color: '#ef4444' }}>{t('disasterAlerts')}</div>
              <div className="fb-alert-list">
                {disasterAlerts.map(({ raw, localized }) => (
                  <button
                    key={raw.id}
                    type="button"
                    className="fb-alert-item"
                    onClick={() => openModal(raw)}
                  >
                    <span className="fb-alert-title">{localized.title}</span>
                    <span className="fb-alert-meta">{localized.source} · {localized.timeAgo}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="fb-rail-card">
            <div className="fb-rail-title">{t('exploreIntelligence')}</div>
            <div className="fb-quick-links">
              <button type="button" onClick={() => setPage('map')}>🗺️ {t('nav.map')}</button>
              <button type="button" onClick={() => setPage('projects')}>🏗️ {t('nav.projects')}</button>
              <button type="button" onClick={() => { window.history.replaceState(null, '', `#/explorer?tab=cases&lang=${encodeURIComponent(effectiveLang)}`); setPage('explorer'); }}>
                {t('investigatedCases')}
              </button>
              <button type="button" onClick={() => setPage('sentiment')}>{t('moodIndex')}</button>
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
