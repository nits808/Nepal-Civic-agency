import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { useNews } from './useNews.js';
import { RSS_FEEDS, FEED_TYPES } from './data.js';
import FrontPage from './FrontPage.jsx';
import FmRadioWidget from './FmRadioWidget.jsx';
import BreakingTicker from './BreakingTicker.jsx';
import EarthquakeWidget from './EarthquakeWidget.jsx';
import { NewArticleToast, BackendStatus } from './UIComponents.jsx';
import CommandPalette from './CommandPalette.jsx';
import { ErrorBoundary } from './ErrorBoundary.jsx';
import { useModal } from './ModalContext.jsx';
import { useLanguage, LanguageToggle } from './context/LanguageContext.jsx';
import { FEED_TYPES_NE } from './i18n/dictionaries.js';

function SidebarClock() {
  const [clock, setClock] = useState(new Date());
  const { effectiveLang, formatTime, formatNumber } = useLanguage();
  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const ver = effectiveLang === 'ne' ? `संस्करण ${formatNumber('4.0')}` : 'v4.0';
  return <div className="logo-sub">{ver}&nbsp;&middot;&nbsp;{formatTime(clock, { includeSeconds: true })}</div>;
}

const DashboardPage = lazy(() =>
  import('./Dashboard.jsx').then((m) => ({ default: m.Dashboard }))
);
const MapPage = lazy(() =>
  import('./MapPage.jsx').then((m) => ({ default: m.MapPage }))
);
const AnalyticsPage = lazy(() =>
  import('./AnalyticsPage.jsx').then((m) => ({ default: m.AnalyticsPage }))
);
const ChatPage = lazy(() =>
  import('./ChatPage.jsx').then((m) => ({ default: m.ChatPage }))
);
const ExplorerPage = lazy(() =>
  import('./ExplorerPage.jsx').then((m) => ({ default: m.ExplorerPage }))
);
const ProjectsPage = lazy(() =>
  import('./ProjectsPage.jsx').then((m) => ({ default: m.ProjectsPage }))
);
const StoryArticlePage = lazy(() =>
  import('./StoryArticlePage.jsx').then((m) => ({ default: m.StoryArticlePage }))
);
const EditorWorkstationPage = lazy(() =>
  import('./EditorWorkstationPage.jsx').then((m) => ({ default: m.EditorWorkstationPage }))
);
const SentimentPage = lazy(() => import('./SentimentPage.jsx'));

function PageLoader() {
  const { t } = useLanguage();
  return (
    <div className="card" style={{ padding: 20, textAlign: 'center', color: 'var(--text-3)' }}>
      {t('loadingPage')}
    </div>
  );
}

// Full desktop sidebar nav items (strictly public read-only routes)
const NAV_ITEMS = [
  { id: 'front', icon: '🏠' },
  { id: 'dashboard', icon: '📊' },
  { id: 'map', icon: '🗺️' },
  { id: 'projects', icon: '🏗️' },
  { id: 'analytics', icon: '📈' },
  { id: 'sentiment', icon: '🧠' },
  { id: 'explorer', icon: '🔍' },
  { id: 'chat', icon: '🤖' },
];

// Compact 5-tab bottom bar (mobile) — thumb-friendly >= 48px tap targets
const MOBILE_NAV_ITEMS = [
  { id: 'front' },
  { id: 'analytics' },
  { id: 'map' },
  { id: 'chat' },
];

function MobileNavIcon({ id }) {
  const props = { width: 19, height: 19, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
  if (id === 'front') return <svg {...props}><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></svg>;
  if (id === 'analytics') return <svg {...props}><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2" /><path d="M18 14h-8" /><path d="M15 18h-5" /><path d="M10 6h8v4h-8V6Z" /></svg>;
  if (id === 'map') return <svg {...props}><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" /><line x1="9" y1="3" x2="9" y2="18" /><line x1="15" y1="6" x2="15" y2="21" /></svg>;
  if (id === 'chat') return <svg {...props}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>;
  return <svg {...props}><line x1="4" y1="6" x2="20" y2="6" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="18" x2="20" y2="18" /></svg>;
}

function getInitialTheme() {
  try { const s = localStorage.getItem('ncig-theme'); if (s) return s; } catch (_) {}
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light';
}

function getInitialSidebar() {
  try { const s = localStorage.getItem('ncig-sidebar'); if (s !== null) return s === 'open'; } catch (_) {}
  return typeof window !== 'undefined' && window.innerWidth > 768;
}

const VALID_PAGES = new Set([...NAV_ITEMS.map((n) => n.id), 'story', 'editor']);

function parseHashRoute() {
  if (typeof window === 'undefined') return { page: 'front', params: new URLSearchParams() };
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  const [pagePart, queryPart = ''] = raw.split('?');
  if (pagePart === 'sources') {
    return { page: 'editor', params: new URLSearchParams('tab=sources') };
  }
  const page = VALID_PAGES.has(pagePart) ? pagePart : 'front';
  return { page, params: new URLSearchParams(queryPart) };
}

function getInitialPage() {
  return parseHashRoute().page;
}

export default function App() {
  const [page, setPage] = useState(getInitialPage);
  const { openModal } = useModal();
  const {
    lang,
    effectiveLang,
    isNe,
    setIsEditorRoute,
    t,
    formatNumber,
    formatTime,
    enqueueTranslations,
  } = useLanguage();
  const handledDeepLinkRef = useRef(null);
  const {
    articles, archiveStats, loading, isRefreshing, feedStatus, lastUpdated, refetch,
    progress, connectedFeeds, govFeeds, mediaFeeds, intlFeeds, totalFeeds,
    backendOnline, wsConnected, newArticleToast,
  } = useNews();

  const [theme, setTheme] = useState(getInitialTheme);
  const [toastVisible, setToastVisible] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(getInitialSidebar); // desktop collapse
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false); // mobile drawer
  const [cmdOpen, setCmdOpen] = useState(false);

  // Sync editor isolation with LanguageContext
  useEffect(() => {
    setIsEditorRoute(page === 'editor');
  }, [page, setIsEditorRoute]);

  // Prioritize background batch translation when Nepali mode is active
  useEffect(() => {
    if (effectiveLang === 'ne' && articles.length > 0) {
      enqueueTranslations(articles.slice(0, 60), { prioritize: true });
    }
  }, [effectiveLang, articles, enqueueTranslations]);

  // Sync URL hash for back/forward & shareable deep links (#/front?article=...)
  useEffect(() => {
    const onHash = () => {
      const { page: nextPage } = parseHashRoute();
      setPage(nextPage);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const raw = window.location.hash.replace(/^#\/?/, '').trim();
    if (raw === 'sources' || raw.startsWith('sources?')) {
      window.history.replaceState(null, '', '#/editor?tab=sources');
      return;
    }
    const { page: currentHashPage, params } = parseHashRoute();
    if (currentHashPage !== page) {
      if (page === 'editor') {
        window.history.replaceState(null, '', '#/editor');
      } else {
        const nextParams = new URLSearchParams();
        if (params.get('id') && page === 'story') nextParams.set('id', params.get('id'));
        if (params.get('tab') && (page === 'analytics' || page === 'explorer')) nextParams.set('tab', params.get('tab'));
        nextParams.set('lang', lang);
        window.history.replaceState(null, '', `#/${page}?${nextParams.toString()}`);
      }
    }
  }, [page, lang]);

  // Redirect legacy #/front?article=<id> links straight to full original article page (#/story?id=<id>)
  useEffect(() => {
    if (!articles.length) return;
    const { page: routePage, params } = parseHashRoute();
    const articleId = params.get('article');
    if (routePage === 'front' && articleId && handledDeepLinkRef.current !== articleId) {
      handledDeepLinkRef.current = articleId;
      window.history.replaceState(
        null,
        '',
        `#/story?id=${encodeURIComponent(articleId)}&lang=${encodeURIComponent(lang)}`
      );
      setPage('story');
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [articles, page, openModal, lang]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('ncig-theme', theme); } catch (_) {}
  }, [theme]);

  useEffect(() => {
    try { localStorage.setItem('ncig-sidebar', sidebarOpen ? 'open' : 'closed'); } catch (_) {}
  }, [sidebarOpen]);

  // Lock body scroll when mobile drawer open
  useEffect(() => {
    document.body.style.overflow = mobileMenuOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [mobileMenuOpen]);

  // Ctrl+K global shortcut
  useEffect(() => {
    const handler = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') { e.preventDefault(); setCmdOpen((o) => !o); }
      if (e.key === 'Escape') { setCmdOpen(false); setMobileMenuOpen(false); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  useEffect(() => { if (newArticleToast) setToastVisible(true); }, [newArticleToast]);

  const toggleTheme = useCallback(() => setTheme((tPrev) => (tPrev === 'dark' ? 'light' : 'dark')), []);
  const toggleSidebar = useCallback(() => setSidebarOpen((o) => !o), []);
  const openMobileMenu = useCallback(() => setMobileMenuOpen(true), []);
  const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), []);

  // Navigate, close mobile drawer, and reset scroll so fixed ticker never occludes topbar
  const navigate = useCallback((id) => {
    setPage(id);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const connStatus = loading ? 'loading' : connectedFeeds > 0 ? 'ok' : 'error';
  const pct = totalFeeds > 0 ? Math.min(100, Math.round((progress.done / totalFeeds) * 100)) : 0;
  const activeFeedTypes = isNe ? FEED_TYPES_NE : FEED_TYPES;

  const renderPage = () => {
    switch (page) {
      case 'dashboard': return <DashboardPage articles={articles} archiveStats={archiveStats} loading={loading} lastUpdated={lastUpdated} refetch={refetch} progress={progress} totalFeeds={totalFeeds} />;
      case 'map':       return <MapPage articles={articles} />;
      case 'projects':  return <ProjectsPage articles={articles} />;
      case 'analytics': return <AnalyticsPage articles={articles} feedStatus={feedStatus} archiveStats={archiveStats} />;
      case 'sentiment': return <SentimentPage articles={articles} />;
      case 'explorer':  return <ExplorerPage articles={articles} />;
      case 'chat':      return <ChatPage articles={articles} />;
      case 'story':     return <StoryArticlePage articles={articles} loading={loading} setPage={navigate} />;
      case 'editor':    return <EditorWorkstationPage articles={articles} feedStatus={feedStatus} refetch={refetch} setPage={navigate} />;
      default:          return <DashboardPage articles={articles} archiveStats={archiveStats} loading={loading} lastUpdated={lastUpdated} refetch={refetch} progress={progress} totalFeeds={totalFeeds} />;
    }
  };

  // Shared nav content — used in both desktop sidebar and mobile drawer
  const SidebarContent = ({ onNavigate }) => (
    <>
      <div className="sidebar-logo">
        <img className="logo-flag" src="/nepal-flag.svg" alt={isNe ? 'नेपालको झण्डा' : 'Nepal Flag'} />
        <div className="logo-text">{t('brandFull')}</div>
        <SidebarClock />
      </div>

      <div style={{ padding: '6px 12px', borderBottom: '1px solid var(--border)' }}>
        <BackendStatus online={backendOnline} wsConnected={wsConnected} />
      </div>

      {(loading || isRefreshing) && (
        <div style={{ padding: '8px 16px', borderBottom: '1px solid var(--border)' }}>
          <div style={{ fontSize: '0.65rem', color: 'var(--text-4)', marginBottom: 5 }}>
            {loading
              ? (isNe
                  ? `${formatNumber(Math.min(progress.done, totalFeeds))}/${formatNumber(totalFeeds)} फिड तानिँदैछ…`
                  : `Fetching ${Math.min(progress.done, totalFeeds)}/${totalFeeds} feeds…`)
              : (isNe
                  ? `${formatNumber(Math.min(progress.done, totalFeeds))}/${formatNumber(totalFeeds)} समक्रमण हुँदैछ…`
                  : `Syncing ${Math.min(progress.done, totalFeeds)}/${totalFeeds}…`)}
          </div>
          <div className="progress-rail">
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}

      {!loading && (
        <div style={{ padding: '10px 16px', borderBottom: '1px solid var(--border)', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { label: isNe ? `${formatNumber(mediaFeeds)} मिडिया` : `${mediaFeeds} Media`, color: '#1a6aff' },
            { label: isNe ? `${formatNumber(govFeeds)} सरकारी` : `${govFeeds} Govt`, color: '#DC143C' },
            { label: isNe ? `${formatNumber(intlFeeds)} अन्तर्राष्ट्रिय` : `${intlFeeds} Intl`, color: '#7c3aed' },
          ].map((pill, i) => (
            <span key={i} className="type-pill" style={{ background: `${pill.color}12`, color: pill.color, border: `1px solid ${pill.color}30` }}>
              {pill.label}
            </span>
          ))}
        </div>
      )}

      <div className="nav-group">
        <div className="nav-label">{t('navLabel')}</div>
        {NAV_ITEMS.map((n) => (
          <button
            key={n.id}
            className={`nav-btn ${page === n.id ? 'active' : ''}`}
            onClick={() => onNavigate(n.id)}
          >
            <span className="nav-icon">{n.icon}</span>
            {t(`nav.${n.id}`)}
            {n.id === 'dashboard' && !loading && articles.length > 0 && (
              <span className="nav-badge blue">{formatNumber(articles.length)}</span>
            )}
            {n.id === 'chat' && <span className="nav-badge green">{isNe ? 'एआई' : 'News'}</span>}
          </button>
        ))}
      </div>

      <div className="nav-group">
        <div className="nav-label">
          {t('sourcesLabel')} ({formatNumber(connectedFeeds)}/{formatNumber(totalFeeds)} {t('liveWord')})
        </div>
        {Object.entries(activeFeedTypes).map(([type, meta]) => {
          const feeds = RSS_FEEDS.filter((f) => f.type === type);
          const live = feeds.filter((f) => feedStatus[f.id]?.ok).length;
          return (
            <div key={type} className="source-row">
              <span className="source-label">{meta.icon} {meta.label}</span>
              <span className="source-badge" style={{ background: `${meta.color}15`, color: meta.color, border: `1px solid ${meta.color}30` }}>
                {formatNumber(live)}/{formatNumber(feeds.length)}
              </span>
            </div>
          );
        })}
      </div>

      <div className="nav-group" style={{ paddingBottom: 0 }}>
        <div className="nav-label">{t('seismicMonitor')}</div>
        <EarthquakeWidget />
      </div>

      <div className="sidebar-footer">
        <div className="conn-status">
          <span className={`conn-dot ${isRefreshing ? 'refresh' : connStatus}`} />
          {loading ? t('fetchingFeeds') :
           isRefreshing ? t('syncingLive') :
           t('connectedArticles', { conn: connectedFeeds, tot: totalFeeds, count: articles.length })}
        </div>
        {lastUpdated && (
          <div style={{ fontSize: '0.62rem', color: 'var(--text-4)', marginTop: 4 }}>
            {t('updatedAt')} {formatTime(lastUpdated, { includeSeconds: true })}
          </div>
        )}
      </div>
    </>
  );

  return (
    <>
      <FmRadioWidget />
      <CommandPalette articles={articles} setPage={navigate} isOpen={cmdOpen} onClose={() => setCmdOpen(false)} onOpenArticle={openModal} />

      {toastVisible && newArticleToast && (
        <NewArticleToast toast={newArticleToast} onDismiss={() => setToastVisible(false)} />
      )}

      {articles.length > 0 && <BreakingTicker articles={articles} />}

      {mobileMenuOpen && (
        <div className="mobile-drawer-backdrop" onClick={closeMobileMenu} aria-hidden="true" />
      )}
      <nav
        className={`mobile-drawer ${mobileMenuOpen ? 'mobile-drawer-open' : ''}`}
        aria-label={isNe ? 'मोबाइल नेभिगेसन मेनु' : 'Mobile navigation drawer'}
      >
        <button className="mobile-drawer-close" onClick={closeMobileMenu} aria-label={t('close')}>✕</button>
        {SidebarContent({ onNavigate: navigate })}
      </nav>

      <header className="mobile-topbar" aria-label={isNe ? 'मोबाइल हेडर' : 'Mobile header'}>
        <button
          className="hamburger-btn"
          onClick={openMobileMenu}
          aria-label={isNe ? 'मेनु खोल्नुहोस्' : 'Open navigation menu'}
          aria-expanded={mobileMenuOpen}
        >
          <span className="hamburger-bar" />
          <span className="hamburger-bar" />
          <span className="hamburger-bar" />
        </button>
        <span className="mobile-topbar-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <img src="/nepal-flag.svg" alt="" style={{ height: 18, width: 'auto', flexShrink: 0 }} />
          <span>{t('brandShort')}</span>
        </span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 4, alignItems: 'center' }}>
          {page !== 'editor' && <LanguageToggle compact />}
          <button className="topbar-icon-btn" onClick={() => setCmdOpen(true)} title={isNe ? 'खोज्नुहोस्' : 'Search'}>🔍</button>
          <button className="theme-toggle-btn" onClick={toggleTheme} aria-label={isNe ? 'थिम बदल्नुहोस्' : 'Toggle theme'}>
            {theme === 'dark' ? '☀️' : '🌙'}
          </button>
        </div>
      </header>

      <nav className="mobile-nav" aria-label={isNe ? 'द्रुत नेभिगेसन' : 'Quick navigation'}>
        <div className="mobile-nav-scroll">
          {MOBILE_NAV_ITEMS.map((n) => (
            <button
              key={n.id}
              type="button"
              className={`mobile-nav-btn ${page === n.id ? 'active' : ''}`}
              onClick={() => navigate(n.id)}
            >
              <span className="mobile-nav-icon"><MobileNavIcon id={n.id} /></span>
              <span className="mobile-nav-label">{t(`mobileNav.${n.id}`)}</span>
            </button>
          ))}
          <button
            type="button"
            className={`mobile-nav-btn ${mobileMenuOpen ? 'active' : ''}`}
            onClick={openMobileMenu}
            aria-label={t('mobileNav.more')}
          >
            <span className="mobile-nav-icon"><MobileNavIcon id="more" /></span>
            <span className="mobile-nav-label">{t('mobileNav.more')}</span>
          </button>
        </div>
      </nav>

      {page === 'front' ? (
        <div className="front-mobile-wrap fade-in">
          <FrontPage articles={articles} loading={loading} setPage={navigate} backendOnline={backendOnline} />
        </div>
      ) : (
        <div className={`shell fade-in${sidebarOpen ? '' : ' sidebar-collapsed'}`}>
          <aside className="sidebar">
            {SidebarContent({ onNavigate: navigate })}
          </aside>

          <header className="topbar">
            <button
              className="sidebar-toggle-btn desktop-only"
              onClick={toggleSidebar}
              title={sidebarOpen ? (isNe ? 'साइडबार लुकाउनुहोस्' : 'Collapse sidebar') : (isNe ? 'साइडबार देखाउनुहोस्' : 'Expand sidebar')}
              aria-label={isNe ? 'साइडबार टगल' : 'Toggle sidebar'}
            >
              {sidebarOpen ? '◀' : '▶'}
            </button>

            <button
              className="hamburger-btn mobile-only"
              onClick={openMobileMenu}
              aria-label={isNe ? 'मेनु खोल्नुहोस्' : 'Open navigation menu'}
            >
              <span className="hamburger-bar" />
              <span className="hamburger-bar" />
              <span className="hamburger-bar" />
            </button>

            <div className="topbar-search" onClick={() => setCmdOpen(true)} role="button" tabIndex={0} style={{ cursor: 'pointer' }}>
              <span className="ico">🔍</span>
              <input placeholder={t('searchPlaceholder')} readOnly style={{ cursor: 'pointer' }} />
              <span className="cmd-kbd desktop-only">{isNe ? '⌘' : '⌘K'}</span>
            </div>

            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexShrink: 0 }}>
              {!loading && [
                { icon: '📰', count: mediaFeeds, color: '#1a6aff', label: isNe ? 'मिडिया' : 'Media' },
                { icon: '🏛️', count: govFeeds, color: '#DC143C', label: isNe ? 'सरकारी' : 'Govt' },
                { icon: '🌐', count: intlFeeds, color: '#7c3aed', label: isNe ? 'अन्तर्राष्ट्रिय' : 'Intl' },
              ].map((pill, i) => (
                <div
                  key={i}
                  className="topbar-pill"
                  style={{ background: `${pill.color}0f`, color: pill.color, border: `1px solid ${pill.color}25` }}
                >
                  {pill.icon} {formatNumber(pill.count)} {pill.label}
                </div>
              ))}
            </div>

            <div className={`live-pill ${wsConnected ? 'ws-live' : ''}`}>
              <span className="dot" />
              {loading
                ? `${formatNumber(pct)}%`
                : wsConnected
                  ? (isNe ? 'प्रत्यक्ष वेब' : 'WS LIVE')
                  : t('liveBadge')}
            </div>

            {page !== 'editor' && <LanguageToggle compact />}

            <button className="topbar-icon-btn" title={t('refresh')} onClick={refetch}>🔄</button>
            <button
              className="topbar-icon-btn"
              title={isNe ? 'विपद् सतर्कता' : 'Disaster Alerts'}
              aria-label={isNe ? 'नक्सामा विपद् सतर्कता हेर्नुहोस्' : 'Open disaster alerts on map'}
              onClick={() => navigate('map')}
            >
              🔔
              {!loading && articles.filter((a) => a.category === 'disaster').length > 0 && (
                <span className="badge-dot" />
              )}
            </button>
            <button
              className="theme-toggle-btn desktop-only"
              onClick={toggleTheme}
              aria-label={isNe ? 'थिम बदल्नुहोस्' : 'Toggle theme'}
            >
              {theme === 'dark' ? '☀️' : '🌙'}
            </button>
            <button
              className="topbar-icon-btn"
              title={isNe ? 'मुख्य पृष्ठमा जानुहोस्' : 'Go to Front Page'}
              aria-label={isNe ? 'मुख्य पृष्ठमा जानुहोस्' : 'Go to Front Page'}
              onClick={() => navigate('front')}
            >
              🇳🇵
            </button>
          </header>

          <main className="main">
            <div className="page-transition">
              <ErrorBoundary key={page} onReset={() => navigate('dashboard')}>
                <Suspense fallback={<PageLoader />}>
                  {renderPage()}
                </Suspense>
              </ErrorBoundary>
            </div>
          </main>
        </div>
      )}
    </>
  );
}
