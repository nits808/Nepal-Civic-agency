import React, { useMemo, useState, useEffect, useCallback } from 'react';
import { useEditorAuth } from './context/EditorAuthContext.jsx';
import SocialKitPanel from './components/SocialKitPanel.jsx';
import SourceManager from './SourceManager.jsx';
import { EXPLORER_CASES } from './explorerData.js';
import { clusterArticles } from './utils/clustering.js';
import { enrichCase, discoverEmergingCases } from './utils/caseEngine.js';
import {
  generateNewsroomArticle,
  newsroomToMarkdown,
  newsroomToPlainText,
} from './utils/newsroomEngine.js';
import { buildOriginalStoryArticle } from './utils/storySynthesisEngine.js';
import { buildDeepLink, buildChannelDigestText } from './utils/socialPostEngine.js';

const CUSTOM_CASES_KEY = 'ncig_custom_cases_v1';
const VALID_TABS = ['studio', 'sources', 'cases', 'briefing'];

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

function readEditorHashParams() {
  if (typeof window === 'undefined') return new URLSearchParams();
  const raw = window.location.hash.replace(/^#\/?/, '');
  const query = raw.split('?')[1] || '';
  return new URLSearchParams(query);
}

function readCustomCases() {
  try {
    const raw = localStorage.getItem(CUSTOM_CASES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCustomCases(cases) {
  try {
    localStorage.setItem(CUSTOM_CASES_KEY, JSON.stringify(cases.slice(0, 20)));
  } catch {
    // ignore storage errors
  }
}

export function EditorWorkstationPage({ articles = [], feedStatus = {}, refetch, setPage }) {
  const { isEditor, checking, authConfigured, login, logout } = useEditorAuth();
  const [keyInput, setKeyInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  const initialParams = useMemo(() => readEditorHashParams(), []);
  const [tab, setTab] = useState(() => {
    const raw = typeof window !== 'undefined' ? window.location.hash.replace(/^#\/?/, '') : '';
    if (raw.startsWith('sources')) return 'sources';
    const t = initialParams.get('tab');
    return VALID_TABS.includes(t) ? t : 'studio';
  });

  // Social Studio state
  const [studioMode, setStudioMode] = useState(() => {
    if (initialParams.get('brief')) return 'briefing';
    if (initialParams.get('case')) return 'case';
    return 'story';
  });
  const [selectedStoryId, setSelectedStoryId] = useState(() => initialParams.get('story') || '');
  const [selectedBriefLang, setSelectedBriefLang] = useState(() =>
    initialParams.get('brief') === 'ne' ? 'ne' : 'en'
  );
  const [selectedCaseId, setSelectedCaseId] = useState(() => initialParams.get('case') || EXPLORER_CASES[0]?.id || '');
  const [storyRegion, setStoryRegion] = useState('all'); // 'all' | 'nepal' | 'international'
  const [storyQuery, setStoryQuery] = useState('');
  const [exportStatus, setExportStatus] = useState('');
  const [aiHealth, setAiHealth] = useState(null);
  const [refreshingNews, setRefreshingNews] = useState(false);

  useEffect(() => {
    if (!isEditor) return;
    let active = true;
    fetch('/api/ai', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setAiHealth(data);
      })
      .catch(() => {
        if (active) setAiHealth({ ok: false, aiConfigured: false });
      });
    return () => { active = false; };
  }, [isEditor]);

  const handleCopyDigest = async () => {
    const nepalList = articles.filter((a) => !isInternationalArticle(a));
    const intlList = articles.filter((a) => isInternationalArticle(a));
    const text = buildChannelDigestText(nepalList, intlList, { maxNepal: 4, maxIntl: 3 });
    try {
      await navigator.clipboard.writeText(text);
      setExportStatus('Daily Digest copied — ready for Telegram / WhatsApp Channel!');
      setTimeout(() => setExportStatus(''), 2600);
    } catch {
      setExportStatus('Clipboard blocked — please copy manually.');
    }
  };

  const handleRefreshNews = async () => {
    if (!refetch || refreshingNews) return;
    setRefreshingNews(true);
    try {
      await refetch(true, { manual: true });
    } finally {
      setTimeout(() => setRefreshingNews(false), 600);
    }
  };

  // Case Curator state
  const [customCases, setCustomCases] = useState(readCustomCases);

  useEffect(() => {
    writeCustomCases(customCases);
  }, [customCases]);

  const switchTab = useCallback((nextTab) => {
    setTab(nextTab);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#/editor?tab=${encodeURIComponent(nextTab)}`);
    }
  }, []);

  const handleSignIn = async (e) => {
    e.preventDefault();
    setAuthError('');
    setSigningIn(true);
    const res = await login(keyInput);
    setSigningIn(false);
    if (res.ok) {
      setKeyInput('');
    } else {
      setAuthError(res.error || 'Invalid editor access key.');
    }
  };

  // Memoized editorial data (only computed when authenticated!)
  const allCases = useMemo(() => [...EXPLORER_CASES, ...customCases], [customCases]);
  const clusters = useMemo(
    () => (isEditor ? clusterArticles(articles, { threshold: 0.32, maxItems: 300 }) : []),
    [isEditor, articles]
  );
  const enrichedCases = useMemo(
    () => (isEditor ? allCases.map((c) => enrichCase(c, articles)) : []),
    [isEditor, allCases, articles]
  );
  const emergingCases = useMemo(
    () => (isEditor ? discoverEmergingCases(articles, clusters, allCases) : []),
    [isEditor, articles, clusters, allCases]
  );
  const briefEn = useMemo(
    () => (isEditor ? generateNewsroomArticle(articles, { edition: 'all', windowHours: 48, lang: 'en' }) : null),
    [isEditor, articles]
  );
  const briefNe = useMemo(
    () => (isEditor ? generateNewsroomArticle(articles, { edition: 'all', windowHours: 48, lang: 'ne' }) : null),
    [isEditor, articles]
  );

  const dedupedStories = useMemo(() => {
    if (!isEditor) return [];
    const seenCluster = new Set();
    const clusterByArtId = new Map();
    for (const c of clusters) {
      const list = c?.articles || [];
      for (const a of list) {
        if (a?.id) clusterByArtId.set(String(a.id), { id: c.id, count: list.length });
      }
    }
    const out = [];
    for (const a of articles) {
      const meta = clusterByArtId.get(String(a.id));
      if (meta && meta.count > 1) {
        if (seenCluster.has(meta.id)) continue;
        seenCluster.add(meta.id);
        out.push({ ...a, _mergedCount: meta.count });
      } else {
        out.push({ ...a, _mergedCount: 1 });
      }
    }
    return out;
  }, [isEditor, articles, clusters]);

  const storyRegionCounts = useMemo(() => {
    if (!isEditor) return { all: 0, nepal: 0, international: 0 };
    let nepal = 0;
    let intl = 0;
    for (const a of dedupedStories) {
      if (isInternationalArticle(a)) intl += 1;
      else nepal += 1;
    }
    return { all: dedupedStories.length, nepal, international: intl };
  }, [isEditor, dedupedStories]);

  const filteredStories = useMemo(() => {
    if (!isEditor) return [];
    let list = dedupedStories;
    if (storyRegion === 'nepal') {
      list = list.filter((a) => !isInternationalArticle(a));
    } else if (storyRegion === 'international') {
      list = list.filter((a) => isInternationalArticle(a));
    }
    const q = storyQuery.trim().toLowerCase();
    if (q) {
      list = list.filter((a) => `${a.title || ''} ${a.source || ''} ${a.category || ''}`.toLowerCase().includes(q));
    }
    return list.slice(0, 40);
  }, [isEditor, dedupedStories, storyRegion, storyQuery]);

  const activeStoryPayload = useMemo(() => {
    if (!isEditor) return null;
    if (studioMode === 'briefing') {
      const brief = selectedBriefLang === 'ne' ? briefNe : briefEn;
      if (!brief || brief.empty) return null;
      return {
        kind: 'newsroom',
        lang: selectedBriefLang,
        title: brief.headline,
        summary: brief.leadStory?.headline || brief.deck,
        bullets: brief.takeaways.slice(0, 3).map((t) => t.text),
        category: brief.leadStory?.category || 'politics',
        source: `${brief.meta.sourcesCount} verified outlets`,
        url: buildDeepLink({ kind: 'newsroom', lang: selectedBriefLang }),
      };
    }
    if (studioMode === 'case') {
      const found = enrichedCases.find((c) => c.id === selectedCaseId) || enrichedCases[0];
      if (!found) return null;
      return {
        kind: 'case',
        id: found.id,
        title: `${found.title} — ${found.facts.activityStatus.label}`,
        summary: found.autoSummaryLine,
        bullets: found.timelineData.newestFirst.slice(0, 3).map((n) => `${n.date}: ${n.text}`),
        category: 'law',
        source: found.matchedArticles[0]?.source || 'Archive + Live Feed',
        url: buildDeepLink({ kind: 'case', id: found.id }),
      };
    }
    const inFiltered = filteredStories.some((a) => String(a.id) === String(selectedStoryId));
    const targetId = inFiltered ? selectedStoryId : (filteredStories[0]?.id || articles[0]?.id);
    const rawArticle = articles.find((a) => String(a.id) === String(targetId)) || null;
    const synthesized = targetId ? buildOriginalStoryArticle(targetId, articles) : null;
    if (!synthesized?.socialPayload) return null;
    const fullNarrative = synthesized.bodyParagraphs?.slice(0, 4).map((p) => p.text).join('\n\n') || synthesized.deck || '';
    return {
      ...synthesized.socialPayload,
      summary: synthesized.deck || synthesized.socialPayload.summary,
      detailedSummary: fullNarrative || synthesized.socialPayload.summary,
      imageUrl: synthesized.leadImageUrl || rawArticle?.imageUrl || '',
      articleUrl: rawArticle?.link || synthesized.sourceReports?.[0]?.url || '',
    };
  }, [isEditor, studioMode, selectedBriefLang, selectedCaseId, selectedStoryId, filteredStories, briefEn, briefNe, enrichedCases, articles]);

  const trackEmergingCase = (em) => {
    const next = {
      id: em.id.replace(/^em-/, 'custom-'),
      title: em.title,
      summary: em.summary,
      keywords: em.keywords,
      nepaliKeywords: [],
      entities: [],
      minScore: 2,
      isCustom: true,
      timeline: em.timeline || [],
    };
    setCustomCases((prev) => (prev.some((x) => x.title === next.title) ? prev : [next, ...prev]));
  };

  const removeCustomCase = (id) => {
    setCustomCases((prev) => prev.filter((x) => x.id !== id));
  };

  const copyBriefExport = async (brief, mode) => {
    if (!brief || brief.empty) return;
    const txt = mode === 'md' ? newsroomToMarkdown(brief) : newsroomToPlainText(brief);
    try {
      await navigator.clipboard.writeText(txt);
      setExportStatus(`${brief.lang.toUpperCase()} ${mode === 'md' ? 'Markdown' : 'Text'} copied!`);
      setTimeout(() => setExportStatus(''), 2200);
    } catch {
      setExportStatus('Clipboard blocked — please copy manually.');
    }
  };

  // ── 1. Loading Session Check ───────────────────────────────────
  if (checking) {
    return (
      <div className="page ed-login-wrap">
        <div className="ed-login-card">
          <div className="ed-login-icon">🔐</div>
          <h2>Checking editor session…</h2>
          <p>Verifying server authorization.</p>
        </div>
      </div>
    );
  }

  // ── 2. Unauthenticated Gate (Zero editor tools rendered!) ──────
  if (!isEditor) {
    return (
      <div className="page ed-login-wrap">
        <div className="ed-login-card">
          <div className="ed-login-icon">🛡️</div>
          <div className="ed-login-kicker">PRIVATE WORKSTATION</div>
          <h1 className="ed-login-title">Nepal Civic Intelligence — Editor Sign In</h1>
          <p className="ed-login-sub">
            Public visitors can read all news, briefings, maps, and live radio without signing in.
            Sign in with your owner access key to manage sources, curate cases, and create social media upload kits.
          </p>

          {!authConfigured && (
            <div className="ed-alert-warn">
              Server auth is not configured yet. Set <code>ADMIN_API_KEY</code> in Vercel Environment Variables (and redeploy) to enable editor sign-in.
            </div>
          )}

          <form onSubmit={handleSignIn} className="ed-login-form">
            <label htmlFor="editor-key-input" className="ed-label">Owner / Editor Access Key</label>
            <input
              id="editor-key-input"
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="Enter ADMIN_API_KEY…"
              autoComplete="current-password"
              required
              className="ed-input"
            />
            {authError && <div className="ed-alert-error">{authError}</div>}
            <button type="submit" className="btn btn-primary ed-submit-btn" disabled={signingIn}>
              {signingIn ? 'Verifying…' : 'Sign In to Workstation →'}
            </button>
          </form>

          <button type="button" className="ed-back-link" onClick={() => setPage('front')}>
            ← Back to Public News Site
          </button>
        </div>
      </div>
    );
  }

  // ── 3. Authenticated Private Editor Workstation ────────────────
  return (
    <div className="page ed-page">
      <div className="ed-header">
        <div>
          <div className="ed-badge">● EDITOR WORKSTATION · AUTHENTICATED</div>
          <h1 className="page-title" style={{ margin: '6px 0 0' }}>Nepal Civic Intelligence — Owner Desk</h1>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
            <span
              style={{
                fontSize: '0.74rem',
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: 999,
                background: aiHealth?.aiConfigured ? 'rgba(16,185,129,0.14)' : 'rgba(245,158,11,0.15)',
                color: aiHealth?.aiConfigured ? '#10b981' : '#f59e0b',
                border: `1px solid ${aiHealth?.aiConfigured ? 'rgba(16,185,129,0.35)' : 'rgba(245,158,11,0.35)'}`,
              }}
            >
              {aiHealth === null
                ? '● Checking AI…'
                : aiHealth?.aiConfigured
                  ? `● AI Ready (${aiHealth.model || aiHealth.provider})`
                  : '● AI Fallback Mode'}
            </span>
            <span
              style={{
                fontSize: '0.74rem',
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: 999,
                background: 'rgba(26,106,255,0.1)',
                color: '#3b82f6',
                border: '1px solid rgba(26,106,255,0.28)',
              }}
            >
              ● {articles.length} live stories loaded
              {articles[0]?.timeAgo ? ` · Latest: ${articles[0].timeAgo}` : ''}
            </span>
          </div>
        </div>
        <div className="ed-header-actions">
          <button type="button" className="btn btn-primary" onClick={handleCopyDigest}>
            📨 Copy Digest
          </button>
          <button type="button" className="btn" onClick={handleRefreshNews} disabled={refreshingNews}>
            {refreshingNews ? '↻ Refreshing…' : '↻ Refresh News'}
          </button>
          <button type="button" className="btn" onClick={() => setPage('front')}>
            View Public Site ↗
          </button>
          <button type="button" className="btn" onClick={logout}>
            Sign Out
          </button>
        </div>
      </div>

      <div className="tabs" style={{ marginBottom: 18 }}>
        {[
          { id: 'studio',   label: '📣 Social Studio' },
          { id: 'sources',  label: '📡 Source Engine' },
          { id: 'cases',    label: '⚖️ Case Curator' },
          { id: 'briefing', label: '📰 Briefing Exporter' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            className={`tab-btn ${tab === t.id ? 'active' : ''}`}
            onClick={() => switchTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: SOCIAL MEDIA STUDIO */}
      {tab === 'studio' && (
        <div className="ed-studio-layout">
          <div className="card ed-picker-card">
            <div className="fb-rail-title">Select Content to Publish</div>
            <div className="ed-mode-pills">
              <button
                type="button"
                className={`chip ${studioMode === 'story' ? 'on' : ''}`}
                onClick={() => setStudioMode('story')}
              >
                Story
              </button>
              <button
                type="button"
                className={`chip ${studioMode === 'briefing' ? 'on' : ''}`}
                onClick={() => setStudioMode('briefing')}
              >
                Daily Brief
              </button>
              <button
                type="button"
                className={`chip ${studioMode === 'case' ? 'on' : ''}`}
                onClick={() => setStudioMode('case')}
              >
                Case
              </button>
            </div>

            {studioMode === 'story' && (
              <>
                <div className="ed-mode-pills" style={{ marginBottom: 10 }}>
                  {[
                    { id: 'all', label: `All (${storyRegionCounts.all})` },
                    { id: 'nepal', label: `🇳🇵 Nepal (${storyRegionCounts.nepal})` },
                    { id: 'international', label: `🌍 Intl (${storyRegionCounts.international})` },
                  ].map((sec) => (
                    <button
                      key={sec.id}
                      type="button"
                      className={`chip ${storyRegion === sec.id ? 'on' : ''}`}
                      onClick={() => {
                        setStoryRegion(sec.id);
                        setSelectedStoryId('');
                      }}
                    >
                      {sec.label}
                    </button>
                  ))}
                </div>
                <input
                  type="search"
                  className="ed-input"
                  value={storyQuery}
                  onChange={(e) => setStoryQuery(e.target.value)}
                  placeholder="Search articles…"
                  style={{ marginBottom: 10 }}
                />
                <div className="ed-picker-list">
                  {filteredStories.map((a) => {
                    const active = (activeStoryPayload?.id || filteredStories[0]?.id) === a.id;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        className={`ed-picker-item ${active ? 'active' : ''}`}
                        onClick={() => setSelectedStoryId(a.id)}
                      >
                        <span className="ed-picker-title">{a.title}</span>
                        <span className="ed-picker-meta">
                          {a.category}
                          {a._mergedCount > 1 ? ` · ×${a._mergedCount} merged` : ''}
                        </span>
                      </button>
                    );
                  })}
                  {filteredStories.length === 0 && (
                    <div style={{ padding: 14, textAlign: 'center', color: 'var(--text-3)', fontSize: '0.84rem' }}>
                      No stories match this filter.
                    </div>
                  )}
                </div>
              </>
            )}

            {studioMode === 'briefing' && (
              <div className="ed-picker-list">
                <button
                  type="button"
                  className={`ed-picker-item ${selectedBriefLang === 'en' ? 'active' : ''}`}
                  onClick={() => setSelectedBriefLang('en')}
                >
                  <span className="ed-picker-title">English Daily Briefing</span>
                  <span className="ed-picker-meta">{briefEn?.meta.articlesScanned || 0} reports · {briefEn?.meta.sourcesCount || 0} outlets</span>
                </button>
                <button
                  type="button"
                  className={`ed-picker-item ${selectedBriefLang === 'ne' ? 'active' : ''}`}
                  onClick={() => setSelectedBriefLang('ne')}
                >
                  <span className="ed-picker-title">नेपाली दैनिक संक्षेप</span>
                  <span className="ed-picker-meta">{briefNe?.meta.articlesScanned || 0} रिपोर्ट · {briefNe?.meta.sourcesCount || 0} स्रोत</span>
                </button>
              </div>
            )}

            {studioMode === 'case' && (
              <div className="ed-picker-list">
                {enrichedCases.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`ed-picker-item ${selectedCaseId === c.id ? 'active' : ''}`}
                    onClick={() => setSelectedCaseId(c.id)}
                  >
                    <span className="ed-picker-title">{c.title}</span>
                    <span className="ed-picker-meta">{c.facts.activityStatus.label} · {c.matchedArticles.length} live</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="ed-studio-main">
            <SocialKitPanel
              payload={activeStoryPayload}
              title="Ready-to-Upload Social Media Material"
              subtitle="Visitors clicking your posted link land directly on the read-only public article — zero editing tools shown to visitors."
            />
          </div>
        </div>
      )}

      {/* TAB 2: SOURCE ENGINE (AUTHENTICATED MANAGEMENT) */}
      {tab === 'sources' && (
        <SourceManager editorMode={true} feedStatus={feedStatus} onSourceAdded={refetch} />
      )}

      {/* TAB 3: CASE CURATOR */}
      {tab === 'cases' && (
        <div className="cases-grid">
          <div className="card">
            <div className="card-head">
              <span className="card-title">Tracked Case Dossiers ({enrichedCases.length})</span>
              <span className="card-sub">Create social update graphics or remove custom tracked cases</span>
            </div>
            <div className="case-emerging-grid">
              {enrichedCases.map((c) => (
                <div key={c.id} className="case-emerging-card">
                  <div className="case-emerging-meta">
                    {c.facts.activityStatus.label} · {c.matchedArticles.length} live reports
                    {c.isCustom ? ' · Custom' : ' · Core'}
                  </div>
                  <div className="case-emerging-title">{c.title}</div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => {
                        setStudioMode('case');
                        setSelectedCaseId(c.id);
                        switchTab('studio');
                      }}
                    >
                      📣 Create Post
                    </button>
                    {c.isCustom && (
                      <button type="button" className="btn" onClick={() => removeCustomCase(c.id)}>
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {emergingCases.length > 0 && (
            <div className="card case-emerging-section">
              <div className="card-head">
                <span className="card-title">🛰️ Emerging Multi-Source Stories</span>
                <span className="card-sub">Promote to your tracked public Investigated Cases list</span>
              </div>
              <div className="case-emerging-grid">
                {emergingCases.map((em) => (
                  <div key={em.id} className="case-emerging-card">
                    <div className="case-emerging-meta">
                      {em.sourceCount} sources · {em.articleCount} articles
                    </div>
                    <div className="case-emerging-title">{em.title}</div>
                    <div className="case-emerging-kws">
                      {em.keywords.map((kw) => (
                        <span key={kw} className="case-fact-chip">{kw}</span>
                      ))}
                    </div>
                    <button type="button" className="btn btn-primary" onClick={() => trackEmergingCase(em)}>
                      + Track Case
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: BRIEFING EXPORTER */}
      {tab === 'briefing' && (
        <div className="ed-brief-grid">
          {exportStatus && <div className="social-status-msg" style={{ gridColumn: '1 / -1' }}>{exportStatus}</div>}
          {[briefEn, briefNe].filter(Boolean).map((b) => (
            <div key={b.lang} className="card">
              <div className="card-head">
                <span className="card-title">
                  {b.lang === 'ne' ? 'नेपाली दैनिक संक्षेप' : 'English Daily Briefing'}
                </span>
                <span className="card-sub">{b.meta.articlesScanned} reports · {b.meta.sourcesCount} outlets</span>
              </div>
              <h3 style={{ margin: '0 0 8px', fontSize: '1.05rem' }}>{b.headline}</h3>
              <p style={{ margin: '0 0 14px', fontSize: '0.84rem', color: 'var(--text-2)', lineHeight: 1.5 }}>{b.deck}</p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setStudioMode('briefing');
                    setSelectedBriefLang(b.lang);
                    switchTab('studio');
                  }}
                >
                  📣 Open in Studio
                </button>
                <button type="button" className="btn" onClick={() => copyBriefExport(b, 'md')}>
                  Copy Markdown
                </button>
                <button type="button" className="btn" onClick={() => copyBriefExport(b, 'txt')}>
                  Copy Text
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    window.history.replaceState(null, '', `#/analytics?tab=newsroom&lang=${b.lang}`);
                    setPage('analytics');
                  }}
                >
                  Preview Public ↗
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
