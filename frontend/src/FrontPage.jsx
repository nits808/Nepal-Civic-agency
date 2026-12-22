import React, { useMemo, useState, useEffect, useCallback } from 'react';
import { CAT_ICONS, CAT_COLORS, PROVINCES } from './data.js';
import { clusterArticles, buildArticleClusterLookup } from './utils/clustering.js';
import { generateNewsroomArticle } from './utils/newsroomEngine.js';
import { buildDeepLink } from './utils/socialPostEngine.js';
import { useModal } from './ModalContext.jsx';
import FeedPostCard from './components/FeedPostCard.jsx';

const LIKES_KEY = 'ncig_feed_likes_v1';
const SAVES_KEY = 'ncig_feed_bookmarks_v1';
const PAGE_STEP = 20;

const FEED_CATS = [
  { id: 'all',            label: 'For You',        icon: '✨' },
  { id: 'saved',          label: 'Saved',          icon: '🔖' },
  { id: 'disaster',       label: 'Disaster',       icon: CAT_ICONS.disaster },
  { id: 'politics',       label: 'Politics',       icon: CAT_ICONS.politics },
  { id: 'economy',        label: 'Economy',        icon: CAT_ICONS.economy },
  { id: 'infrastructure', label: 'Infrastructure', icon: CAT_ICONS.infrastructure },
  { id: 'law',            label: 'Law & Courts',   icon: CAT_ICONS.law },
  { id: 'health',         label: 'Health',         icon: CAT_ICONS.health },
  { id: 'education',      label: 'Education',      icon: CAT_ICONS.education },
  { id: 'technology',     label: 'Technology',     icon: CAT_ICONS.technology },
  { id: 'environment',    label: 'Environment',    icon: CAT_ICONS.environment },
  { id: 'tourism',        label: 'Tourism',        icon: CAT_ICONS.tourism },
  { id: 'sports',         label: 'Sports',         icon: CAT_ICONS.sports },
  { id: 'international',  label: 'International',  icon: CAT_ICONS.international },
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

export default function FrontPage({ articles = [], loading, setPage, backendOnline }) {
  const { openModal, openSocialPost } = useModal();
  const [activeCat, setActiveCat] = useState('all');
  const [province, setProvince] = useState('all');
  const [sortBy, setSortBy] = useState('latest'); // latest | trending
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_STEP);
  const [likedIds, setLikedIds] = useState(() => readIdSet(LIKES_KEY));
  const [savedIds, setSavedIds] = useState(() => readIdSet(SAVES_KEY));

  useEffect(() => {
    setVisibleCount(PAGE_STEP);
  }, [activeCat, province, sortBy, search]);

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

  const clusters = useMemo(() => clusterArticles(articles, { threshold: 0.32, maxItems: 350 }), [articles]);
  const clusterLookup = useMemo(() => buildArticleClusterLookup(clusters), [clusters]);
  const dispatch = useMemo(() => generateNewsroomArticle(articles, { edition: 'all', windowHours: 48, lang: 'en' }), [articles]);

  const disasterAlerts = useMemo(
    () => articles.filter((a) => a.category === 'disaster').slice(0, 4),
    [articles]
  );

  const filteredPosts = useMemo(() => {
    let list = articles;
    if (activeCat === 'saved') {
      list = list.filter((a) => savedIds.has(a.id));
    } else if (activeCat !== 'all') {
      list = list.filter((a) => a.category === activeCat);
    }
    if (province !== 'all') {
      list = list.filter((a) => a.province === province);
    }
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter((a) =>
        `${a.title || ''} ${a.description || ''} ${a.source || ''} ${a.district || ''} ${a.province || ''}`
          .toLowerCase()
          .includes(q)
      );
    }
    if (sortBy === 'trending') {
      list = [...list].sort((a, b) => {
        const sa = clusterLookup.get(a.id)?.score || 0;
        const sb = clusterLookup.get(b.id)?.score || 0;
        return sb - sa;
      });
    }
    return list;
  }, [articles, activeCat, province, search, sortBy, savedIds, clusterLookup]);

  const shownPosts = filteredPosts.slice(0, visibleCount);
  const remaining = Math.max(0, filteredPosts.length - shownPosts.length);

  const openNewsroomBrief = (preferredLang = 'en') => {
    window.history.replaceState(null, '', `#/analytics?tab=newsroom&lang=${preferredLang}`);
    setPage('analytics');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  return (
    <div className="frontpage-wrapper">
      {/* Sticky Header */}
      <header className="front-header">
        <div className="front-logo">
          <img className="logo-flag" src="/nepal-flag.svg" alt="Nepal Flag" />
          <div className="logo-title">
            <span className="logo-main">Nepal Civic Intelligence</span>
            <span className="logo-sub">Live Civic News Feed</span>
          </div>
        </div>
        <div className="front-actions">
          {backendOnline !== undefined && (
            <div className={`backend-badge ${backendOnline ? 'backend-online' : 'backend-offline'}`}>
              <span className={`conn-dot ${backendOnline ? 'ok' : 'error'}`} />
              {backendOnline ? 'Live API' : 'RSS Mode'}
            </div>
          )}
          <button type="button" className="enter-btn" onClick={() => setPage('dashboard')}>
            Dashboards &rarr;
          </button>
        </div>
      </header>

      {/* Mobile/Tablet horizontal scrollable category bar */}
      <div className="fb-mobile-cats" role="tablist" aria-label="Feed categories">
        {FEED_CATS.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={activeCat === c.id}
            className={`fb-mobile-cat-pill ${activeCat === c.id ? 'active' : ''}`}
            onClick={() => setActiveCat(c.id)}
          >
            <span>{c.icon}</span>
            <span>{c.id === 'saved' ? `Saved (${savedIds.size})` : c.label}</span>
          </button>
        ))}
      </div>

      {/* 3-Column Facebook-Style Layout */}
      <main className="fb-feed-shell">
        {/* Left Sticky Rail (Desktop >= 1024px) */}
        <aside className="fb-left-rail" aria-label="Feed filters">
          <div className="fb-rail-card">
            <div className="fb-rail-title">Feed Channels</div>
            <nav className="fb-rail-nav">
              {FEED_CATS.map((c) => {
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
                      <span className="fb-rail-count">{savedIds.size}</span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>
        </aside>

        {/* Center Feed Stream */}
        <section className="fb-center-stream" aria-label="Live news posts">
          {/* Feed Control Bar */}
          <div className="fb-control-bar">
            <div className="fb-search-row">
              <span aria-hidden="true">🔍</span>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Nepal news, topics, sources, districts…"
                aria-label="Search feed posts"
              />
              {search && (
                <button type="button" className="fb-clear-btn" onClick={() => setSearch('')} aria-label="Clear search">
                  ✕
                </button>
              )}
            </div>
            <div className="fb-filter-row">
              <div className="fb-sort-group" role="group" aria-label="Sort posts">
                <button
                  type="button"
                  className={`chip ${sortBy === 'latest' ? 'on' : ''}`}
                  onClick={() => setSortBy('latest')}
                >
                  🕒 Latest
                </button>
                <button
                  type="button"
                  className={`chip ${sortBy === 'trending' ? 'on' : ''}`}
                  onClick={() => setSortBy('trending')}
                >
                  🔥 Trending
                </button>
              </div>
              <select
                className="fb-prov-select"
                value={province}
                onChange={(e) => setProvince(e.target.value)}
                aria-label="Filter by province"
              >
                <option value="all">All Provinces</option>
                {PROVINCES.map((p) => (
                  <option key={p.code} value={p.name}>{p.name}</option>
                ))}
              </select>
              <span className="fb-count-pill">
                {loading ? 'Loading…' : `${filteredPosts.length} posts`}
              </span>
            </div>
          </div>

          {/* Mobile Flagship Newsroom Teaser */}
          {!loading && !dispatch.empty && (
            <div className="fb-newsroom-banner fb-mobile-only-banner" onClick={() => openNewsroomBrief('en')} role="button" tabIndex={0}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && openNewsroomBrief('en')}>
              <div className="fb-nr-kicker">📰 DAILY BRIEFING · EN / नेपाली</div>
              <div className="fb-nr-head">{dispatch.headline}</div>
              {dispatch.leadStory?.headline && (
                <div className="fb-nr-sub">{dispatch.leadStory.headline}</div>
              )}
              <div className="fb-nr-cta">Read Daily Briefing &rarr;</div>
            </div>
          )}

          {/* Post List */}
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
                {activeCat === 'saved' ? 'No saved posts yet' : 'No matching posts found'}
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-3)' }}>
                {activeCat === 'saved'
                  ? 'Tap Save on any article to bookmark it for later reading.'
                  : 'Try clearing your search or choosing another category.'}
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
                  Load {Math.min(PAGE_STEP, remaining)} more posts ({remaining} remaining)
                </button>
              )}
            </>
          )}
        </section>

        {/* Right Sticky Rail (Desktop >= 1024px) */}
        <aside className="fb-right-rail" aria-label="Highlights and shortcuts">
          {/* Flagship Newsroom Article Teaser */}
          {!loading && !dispatch.empty && (
            <div className="fb-rail-card fb-newsroom-rail">
              <div className="fb-nr-masthead">
                <span>TODAY&apos;S BRIEFING</span>
                <span>{dispatch.meta.readMinutes} min</span>
              </div>
              <h4 className="fb-nr-title">{dispatch.headline}</h4>
              <ul className="fb-nr-bullets">
                {dispatch.leadStory?.headline && (
                  <li>{dispatch.leadStory.headline}</li>
                )}
                {dispatch.takeaways.slice(0, 2).map((t, i) => (
                  <li key={i}>{t.text}</li>
                ))}
              </ul>
              <p className="fb-nr-meta">
                {dispatch.meta.sourcesCount} verified outlets · {dispatch.meta.articlesScanned} reports
              </p>
              <div className="fb-nr-actions">
                <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={() => openNewsroomBrief('en')}>
                  Read Brief →
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => openNewsroomBrief('ne')}
                  title="Read in Nepali"
                >
                  नेपाली
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => openSocialPost({
                    kind: 'newsroom',
                    lang: 'en',
                    title: dispatch.headline,
                    summary: dispatch.leadStory?.headline || dispatch.deck,
                    bullets: dispatch.takeaways.slice(0, 3).map((t) => t.text),
                    category: dispatch.leadStory?.category || 'politics',
                    url: buildDeepLink({ kind: 'newsroom', lang: 'en' }),
                  })}
                  title="Create Social Post"
                >
                  📣
                </button>
              </div>
            </div>
          )}

          {/* Active Disaster Alerts */}
          {disasterAlerts.length > 0 && (
            <div className="fb-rail-card" style={{ borderTop: '3px solid #ef4444' }}>
              <div className="fb-rail-title" style={{ color: '#ef4444' }}>🚨 Disaster Alerts</div>
              <div className="fb-alert-list">
                {disasterAlerts.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className="fb-alert-item"
                    onClick={() => openModal(a)}
                  >
                    <span className="fb-alert-title">{a.title}</span>
                    <span className="fb-alert-meta">{a.source} · {a.timeAgo}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Quick Module Links */}
          <div className="fb-rail-card">
            <div className="fb-rail-title">Explore Intelligence</div>
            <div className="fb-quick-links">
              <button type="button" onClick={() => setPage('map')}>🗺️ Nepal Map</button>
              <button type="button" onClick={() => setPage('projects')}>🏗️ Projects Tracker</button>
              <button type="button" onClick={() => { window.history.replaceState(null, '', '#/explorer?tab=cases'); setPage('explorer'); }}>⚖️ Investigated Cases</button>
              <button type="button" onClick={() => setPage('sentiment')}>🧠 Mood Index</button>
              <button type="button" onClick={() => setPage('sources')}>📡 Source Engine</button>
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}
