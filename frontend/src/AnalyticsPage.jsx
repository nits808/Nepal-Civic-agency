import React, { useMemo, useState, useEffect, useCallback } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { CAT_COLORS, CAT_ICONS, RSS_FEEDS, FEED_TYPES, PROVINCES } from './data.js';
import { clusterArticles as buildStoryClusters } from './utils/clustering.js';
import { isInternationalArticle } from './utils/articleFilters.js';
import NewsroomArticleView from './components/NewsroomArticleView.jsx';
import { useLanguage } from './context/LanguageContext.jsx';
import {
  FEED_TYPES_NE,
  OFFICIALS_NE,
  POLICIES_NE,
  POLICY_STATUS_NE,
} from './i18n/dictionaries.js';
import {
  ensurePureNepaliText,
  localizeCategory,
  localizeProvince,
  localizeSourceName,
} from './i18n/translator.js';

const VALID_ANALYTICS_TABS = ['newsroom', 'overview', 'stories', 'policies', 'officials', 'sources'];

function readAnalyticsTab() {
  if (typeof window === 'undefined') return 'newsroom';
  const raw = window.location.hash.replace(/^#\/?/, '');
  const query = raw.split('?')[1] || '';
  const t = new URLSearchParams(query).get('tab');
  return VALID_ANALYTICS_TABS.includes(t) ? t : 'newsroom';
}

function getStatusConfig(isNe) {
  return {
    developing: { label: isNe ? '🔴 विकसित हुँदै' : '🔴 Developing', color: '#ef4444', bg: '#ef444415', border: '#ef444430' },
    maturing:   { label: isNe ? '🟡 परिपक्व' : '🟡 Maturing',   color: '#f59e0b', bg: '#f59e0b15', border: '#f59e0b30' },
    archived:   { label: isNe ? '⚫ अभिलेखित' : '⚫ Archived',    color: '#64748b', bg: '#64748b15', border: '#64748b30' },
  };
}

function escapeRegExp(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchArticlesByPhrases(articles, phrases = [], maxItems = 2) {
  if (!Array.isArray(articles) || phrases.length === 0) return [];
  const matchers = phrases.map((p) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(p)}(?![\\p{L}\\p{N}])`, 'iu'));
  const hits = [];
  for (const a of articles) {
    if (!a || isInternationalArticle(a)) continue;
    const text = `${a.title || ''} ${a.description || ''}`;
    if (matchers.some((re) => re.test(text))) {
      hits.push(a);
    }
  }
  return hits
    .sort((x, y) => (new Date(y.date || 0).getTime() || 0) - (new Date(x.date || 0).getTime() || 0))
    .slice(0, maxItems);
}

function StoryClusterCard({ cluster, idx, archiveHistory }) {
  const { effectiveLang, isNe, formatNumber, formatDate, localizeArticle } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const st = getStatusConfig(isNe)[cluster.status] || getStatusConfig(isNe).archived;
  const catColor = CAT_COLORS[cluster.category] || '#64748b';
  const catIcon = CAT_ICONS[cluster.category] || '📰';

  // Merge cluster articles with true multi-day archive history (deduped by normalized headline, sorted oldest -> newest)
  const timelineArticles = useMemo(() => {
    const merged = [];
    const seen = new Set();
    const norm = (t) => String(t || '').toLowerCase().replace(/\s*[-–|]\s*[^-–|]{2,40}$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 80);
    for (const a of [...(archiveHistory?.articles || []), ...(cluster.articles || [])]) {
      if (!a || !a.title) continue;
      const k = norm(a.title) || a.id;
      if (seen.has(k)) continue;
      seen.add(k);
      merged.push(a);
    }
    merged.sort((x, y) => (new Date(x.date || 0).getTime() || 0) - (new Date(y.date || 0).getTime() || 0));
    return merged;
  }, [cluster.articles, archiveHistory]);

  const allSources = useMemo(
    () => [...new Set(timelineArticles.map((a) => a.source).filter(Boolean))],
    [timelineArticles]
  );

  const earliestMs = timelineArticles.length ? (new Date(timelineArticles[0].date || 0).getTime() || 0) : 0;
  const latestMs = timelineArticles.length ? (new Date(timelineArticles[timelineArticles.length - 1].date || 0).getTime() || 0) : 0;
  const spanDays = earliestMs > 0 && latestMs > earliestMs
    ? Math.max(0, Math.round((latestMs - earliestMs) / 86_400_000))
    : 0;
  const hasMultiDay = spanDays >= 1;

  const locClusterHeadline = useMemo(() => {
    const leadLoc = cluster.lead ? localizeArticle(cluster.lead) : null;
    return leadLoc?.title || cluster.headline;
  }, [cluster.lead, cluster.headline, localizeArticle]);

  // When collapsed with >4 articles, show the TRUE First Report + gap + last 3 Latest Updates!
  const shownRaw = expanded
    ? timelineArticles
    : timelineArticles.length > 4
      ? [timelineArticles[0], ...timelineArticles.slice(-3)]
      : timelineArticles;
  const shown = shownRaw.map((a) => localizeArticle(a));
  const hidden = timelineArticles.length - shown.length;

  const dateRangeLabel = useMemo(() => {
    if (!earliestMs || !latestMs) return isNe ? 'आज' : 'Today';
    const dStart = formatDate(new Date(earliestMs), effectiveLang, { month: 'short', year: false });
    const dEnd = formatDate(new Date(latestMs), effectiveLang, { month: 'short', year: false });
    if (!hasMultiDay || dStart === dEnd) {
      return `${dEnd} (${isNe ? 'आज' : 'same day'})`;
    }
    return isNe
      ? `${dStart} → ${dEnd} · ${formatNumber(spanDays)}-दिने शृङ्खला`
      : `${dStart} → ${dEnd} · ${spanDays}-day story`;
  }, [earliestMs, latestMs, hasMultiDay, spanDays, formatDate, effectiveLang, isNe, formatNumber]);

  const locSources = allSources.map((s) => localizeSourceName(s, effectiveLang));
  const displayKeywords = (cluster.topicKeywords || [])
    .slice(0, 4)
    .map((k) => (isNe ? ensurePureNepaliText(k) : k))
    .filter(Boolean);

  const openStorySynthesis = () => {
    const anchor = timelineArticles[timelineArticles.length - 1] || cluster.lead;
    if (!anchor?.id) return;
    window.location.hash = `#/story?id=${encodeURIComponent(anchor.id)}&lang=${encodeURIComponent(effectiveLang)}`;
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  return (
    <div className="story-cluster" style={{ '--accent': catColor }}>
      <div className="story-cluster-head">
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, flex: 1, minWidth: 0 }}>
          <div className="story-cluster-num">{formatNumber(idx + 1)}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="story-cluster-headline">{locClusterHeadline}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6, alignItems: 'center' }}>
              <span className="story-status-badge" style={{ background: st.bg, color: st.color, border: `1px solid ${st.border}` }}>
                {st.label}
              </span>
              {hasMultiDay && (
                <span className="badge badge-green" style={{ fontSize: '0.62rem' }}>
                  🗓️ {isNe ? `${formatNumber(spanDays)} दिनको इतिहास` : `${spanDays}d Archive Timeline`}
                </span>
              )}
              <span className="badge" style={{ background: `${catColor}18`, color: catColor, border: `1px solid ${catColor}30`, fontSize: '0.62rem' }}>
                {catIcon} {localizeCategory(cluster.category, effectiveLang)}
              </span>
              <span style={{ fontSize: '0.65rem', color: 'var(--text-4)', fontWeight: 600 }}>
                📡 {formatNumber(allSources.length)} {isNe ? 'स्रोत' : `source${allSources.length > 1 ? 's' : ''}`}
              </span>
              <span style={{ fontSize: '0.65rem', color: 'var(--text-4)', fontWeight: 600 }}>
                📰 {formatNumber(timelineArticles.length)} {isNe ? 'लेख' : `article${timelineArticles.length > 1 ? 's' : ''}`}
              </span>
              <span style={{ fontSize: '0.65rem', color: 'var(--text-3)', fontWeight: 700 }}>
                🕐 {dateRangeLabel}
              </span>
            </div>
            {displayKeywords.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                <span style={{ fontSize: '0.6rem', color: 'var(--text-4)', fontWeight: 700 }}>
                  {isNe ? 'विषय शब्द:' : 'Topic:'}
                </span>
                {displayKeywords.map((kw, ki) => (
                  <span key={ki} style={{
                    fontSize: '0.61rem', fontWeight: 700, padding: '1px 7px', borderRadius: 999,
                    background: 'var(--bg-raised)', color: 'var(--text-2)', border: '1px solid var(--border)',
                  }}>
                    {kw}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {(timelineArticles[timelineArticles.length - 1]?.id || cluster.lead?.id) && (
            <button type="button" className="story-expand-btn" onClick={openStorySynthesis} style={{ color: 'var(--royal-light)' }}>
              {isNe ? 'पूरा संक्षेप →' : 'Synthesis →'}
            </button>
          )}
          <button type="button" className="story-expand-btn" onClick={() => setExpanded((e) => !e)}>
            {expanded
              ? (isNe ? '▲ संक्षेप' : '▲ Collapse')
              : (isNe ? `▼ सबै ${formatNumber(timelineArticles.length)}` : `▼ Show all ${timelineArticles.length}`)}
          </button>
        </div>
      </div>

      <div className="story-depth-wrap">
        <div className="story-depth-label">{isNe ? 'समाचार गहिराइ' : 'Story depth'}</div>
        <div className="story-depth-bar">
          <div
            className="story-depth-fill"
            style={{
              width: `${Math.min(100, timelineArticles.length * 14)}%`,
              background: `linear-gradient(90deg, ${catColor}80, ${catColor})`,
            }}
          />
        </div>
        <div className="story-depth-count">{formatNumber(timelineArticles.length)}</div>
      </div>

      <div className="story-timeline">
        {shown.map((article, aIdx) => {
          const isFirst = aIdx === 0 && timelineArticles.length > 1;
          const isLatest = aIdx === shown.length - 1;
          const timeStr = formatDate(article.date, effectiveLang, { month: 'short', year: true, includeTime: true });
          const showGapAfterFirst = !expanded && timelineArticles.length > 4 && aIdx === 0;

          return (
            <React.Fragment key={article.id || aIdx}>
              <div className={`timeline-node ${isLatest ? 'present' : 'past'}`}>
                <div className="timeline-track">
                  <div className="timeline-dot" style={{ background: isLatest ? catColor : undefined }} />
                  {aIdx < shown.length - 1 && <div className="timeline-line" />}
                </div>

                <div className="timeline-content">
                  <div className="timeline-meta">
                    <span className="timeline-time">{timeStr}</span>
                    <span className="timeline-source">{article.source}</span>
                    {isLatest && (
                      <span className="timeline-latest-pill" style={{ background: `${catColor}20`, color: catColor, border: `1px solid ${catColor}35` }}>
                        {isNe ? 'पछिल्लो' : 'Latest'}
                      </span>
                    )}
                    {isFirst && timelineArticles.length > 1 && (
                      <span className="timeline-first-pill">{isNe ? 'पहिलो रिपोर्ट' : 'First report'}</span>
                    )}
                  </div>
                  <a
                    href={article.link || '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`timeline-title ${isLatest ? 'present' : ''}`}
                  >
                    {article.title}
                  </a>
                  {article.description && (
                    <div className="timeline-desc">{article.description.slice(0, 140)}{article.description.length > 140 ? '…' : ''}</div>
                  )}
                </div>
              </div>
              {showGapAfterFirst && (
                <div className="timeline-gap-indicator">
                  <span>
                    {isNe
                      ? `··· बीचका ${formatNumber(hidden)} अद्यावधिक लुकाइएका छन्`
                      : `··· ${hidden} middle update${hidden !== 1 ? 's' : ''} hidden`}
                  </span>
                  <button type="button" className="story-expand-btn-inline" onClick={() => setExpanded(true)}>
                    {isNe ? 'सबै देखाउनुहोस्' : 'Show all'}
                  </button>
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>

      <div className="story-sources-footer">
        <span style={{ fontSize: '0.62rem', color: 'var(--text-4)', fontWeight: 700 }}>
          {isNe ? 'स्रोतहरू:' : 'Covered by:'}
        </span>
        {locSources.map((s, i) => (
          <span key={i} className="story-source-chip">{s}</span>
        ))}
      </div>
    </div>
  );
}

function StoriesTab({ articles }) {
  const { effectiveLang, isNe, formatNumber, localizeArticle } = useLanguage();
  const [filterCat, setFilterCat] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [sortBy, setSortBy] = useState('depth');
  const [search, setSearch] = useState('');
  const [onlyMulti, setOnlyMulti] = useState(true);
  const [archiveTimelines, setArchiveTimelines] = useState({});
  const [timelineStatus, setTimelineStatus] = useState('idle'); // idle | loading | ready
  const [customTopic, setCustomTopic] = useState('');
  const [customCluster, setCustomCluster] = useState(null);
  const [customLoading, setCustomLoading] = useState(false);

  const clusters = useMemo(() => {
    const nepalPool = filterCat === 'international'
      ? articles
      : articles.filter((a) => !isInternationalArticle(a));
    const raw = buildStoryClusters(nepalPool, { threshold: 0.35, maxItems: 750 });
    return raw.map((c) => ({
      ...c,
      articles: [...c.articles].reverse(),
      latestDate: c.latestMs || 0,
    }));
  }, [articles, filterCat]);

  // Automatically backfill TRUE multi-day archive history for top Nepal story clusters
  useEffect(() => {
    // Prioritize real multi-source Nepal clusters for the 15-slot full-archive timeline backfill
    const candidates = clusters
      .filter((c) => (c.topicKeywords || []).length >= 2)
      .sort((a, b) => (b.articles.length - a.articles.length) || (b.score - a.score))
      .slice(0, 15);
    if (candidates.length === 0) return undefined;

    const topics = candidates.map((c) => ({
      id: c.id,
      tokens: c.topicKeywords.slice(0, 3),
    }));

    let active = true;
    setTimelineStatus('loading');
    fetch('/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'timelines', topics }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.ok || !data?.byTopic) return;
        setArchiveTimelines(data.byTopic);
        setTimelineStatus('ready');
      })
      .catch(() => {
        if (active) setTimelineStatus('idle');
      });

    return () => { active = false; };
  }, [clusters]);

  const handleTrackCustomTopic = async (e) => {
    e?.preventDefault();
    const q = customTopic.trim();
    if (q.length < 3) return;
    setCustomLoading(true);
    try {
      const r = await fetch(`/api/search?q=${encodeURIComponent(q)}&match=all&limit=25`);
      const data = r.ok ? await r.json() : null;
      const rows = (data?.results || []).filter((a) => a && !isInternationalArticle(a));
      rows.sort((x, y) => (new Date(x.date || 0).getTime() || 0) - (new Date(y.date || 0).getTime() || 0));
      setCustomCluster({
        id: `custom-${q}`,
        headline: isNe ? `"${q}" को पूरा समाचार विकासक्रम` : `Story Timeline: "${q}"`,
        category: rows[0]?.category || 'politics',
        status: rows.length > 0 ? 'developing' : 'archived',
        articles: rows,
        sources: [...new Set(rows.map((a) => a.source).filter(Boolean))],
        lead: rows[rows.length - 1] || null,
        topicKeywords: q.split(/\s+/).filter((w) => w.length >= 2).slice(0, 4),
      });
    } catch {
      setCustomCluster(null);
    } finally {
      setCustomLoading(false);
    }
  };

  const multiCount = useMemo(
    () => clusters.filter((c) => c.articles.length >= 2 || (archiveTimelines[c.id]?.totalMatched || 0) >= 2).length,
    [clusters, archiveTimelines]
  );

  const allCats = useMemo(() => {
    const cats = new Set(clusters.map((c) => c.category));
    return ['all', ...cats];
  }, [clusters]);

  const filtered = useMemo(() => {
    let list = onlyMulti && multiCount > 0
      ? clusters.filter((c) => c.articles.length >= 2 || (archiveTimelines[c.id]?.totalMatched || 0) >= 2)
      : clusters;
    if (filterCat !== 'all') list = list.filter((c) => c.category === filterCat);
    if (filterStatus !== 'all') list = list.filter((c) => c.status === filterStatus);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter((c) => {
        const leadLoc = c.lead ? localizeArticle(c.lead) : null;
        return (
          c.headline.toLowerCase().includes(q) ||
          (leadLoc?.title || '').toLowerCase().includes(q) ||
          (c.topicKeywords || []).some((k) => k.toLowerCase().includes(q)) ||
          c.sources.some((s) => s.toLowerCase().includes(q) || localizeSourceName(s, effectiveLang).toLowerCase().includes(q))
        );
      });
    }
    if (sortBy === 'depth') {
      list = [...list].sort((a, b) => {
        const sa = archiveTimelines[a.id]?.spanDays || 0;
        const sb = archiveTimelines[b.id]?.spanDays || 0;
        if ((sb > 0) !== (sa > 0)) return sb - sa;
        if (sb !== sa) return sb - sa;
        const da = Math.max(a.articles.length, archiveTimelines[a.id]?.totalMatched || 0);
        const db = Math.max(b.articles.length, archiveTimelines[b.id]?.totalMatched || 0);
        return db - da || b.latestDate - a.latestDate;
      });
    }
    if (sortBy === 'recency') list = [...list].sort((a, b) => b.latestDate - a.latestDate);
    return list;
  }, [clusters, archiveTimelines, onlyMulti, multiCount, filterCat, filterStatus, sortBy, search, localizeArticle, effectiveLang]);

  const multiDayCount = useMemo(
    () => Object.values(archiveTimelines).filter((t) => (t?.spanDays || 0) >= 1).length,
    [archiveTimelines]
  );

  const stats = useMemo(() => ({
    total: multiCount,
    multiDay: multiDayCount,
    developing: clusters.filter((c) => (c.articles.length >= 2 || (archiveTimelines[c.id]?.totalMatched || 0) >= 2) && c.status === 'developing').length,
    maturing: clusters.filter((c) => (c.articles.length >= 2 || (archiveTimelines[c.id]?.totalMatched || 0) >= 2) && c.status === 'maturing').length,
  }), [clusters, archiveTimelines, multiCount, multiDayCount]);

  if (articles.length === 0) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)' }}>
        <div style={{ fontSize: '2.5rem', marginBottom: 12 }}>📰</div>
        <div style={{ fontWeight: 700 }}>{isNe ? 'अहिलेसम्म कुनै लेख लोड भएको छैन' : 'No articles loaded yet'}</div>
        <div style={{ fontSize: '0.8rem', marginTop: 6 }}>{isNe ? 'समाचार फिड लोड भएपछि पुनः प्रयास गर्नुहोस्' : 'Wait for feeds to load and try again'}</div>
      </div>
    );
  }

  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(145px,1fr))', gap: 12, marginBottom: 16 }}>
        {[
          { label: isNe ? 'बहु-स्रोत कथा' : 'Verified Threads', val: stats.total, icon: '🧵', color: '#7c3aed' },
          { label: isNe ? 'बहु-दिने इतिहास' : 'Multi-Day Timelines', val: stats.multiDay, icon: '🗓️', color: '#10b981' },
          { label: isNe ? 'विकसित हुँदै' : 'Developing', val: stats.developing, icon: '🔴', color: '#ef4444' },
          { label: isNe ? 'परिपक्व' : 'Maturing', val: stats.maturing, icon: '🟡', color: '#f59e0b' },
        ].map((s, i) => (
          <div key={i} className="stat-card" style={{ borderTopColor: s.color }}>
            <div className="stat-icon">{s.icon}</div>
            <div className="stat-val">{formatNumber(s.val)}</div>
            <div className="stat-lbl">{s.label}</div>
          </div>
        ))}
      </div>

      {/* Full-Archive Custom Topic Timeline Search */}
      <form onSubmit={handleTrackCustomTopic} className="card mb-4" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          value={customTopic}
          onChange={(e) => setCustomTopic(e.target.value)}
          placeholder={isNe ? 'कुनै पनि विषयको पूरा विकासक्रम खोज्नुहोस् (जस्तै: सिद्धबाबा सुरुङ, मेलम्ची)…' : 'Track any topic across the full archive (e.g. Siddhababa tunnel, Melamchi, Nijgadh)…'}
          className="story-search-input"
          style={{ flex: 1, minWidth: 220, paddingLeft: 12 }}
        />
        <button type="submit" className="btn btn-primary" disabled={customLoading} style={{ whiteSpace: 'nowrap' }}>
          {customLoading ? (isNe ? 'खोज्दैछ…' : 'Searching…') : (isNe ? '🗓️ इतिहास खोज्नुहोस्' : '🗓️ Load Timeline')}
        </button>
        {customCluster && (
          <button type="button" className="chip" onClick={() => { setCustomCluster(null); setCustomTopic(''); }}>
            ✕ {isNe ? 'हटाउनुहोस्' : 'Clear'}
          </button>
        )}
      </form>

      {customCluster && (
        <div style={{ marginBottom: 18 }}>
          {customCluster.articles.length > 0 ? (
            <StoryClusterCard cluster={customCluster} idx={0} archiveHistory={{ articles: customCluster.articles }} />
          ) : (
            <div className="card" style={{ textAlign: 'center', padding: 20, color: 'var(--text-4)' }}>
              {isNe ? `"${customTopic}" बारे पूर्ण सङ्ग्रहमा मिल्दो लेख भेटिएन।` : `No exact archive matches found for "${customTopic}".`}
            </div>
          )}
        </div>
      )}

      <div className="story-filter-bar">
        <div style={{ position: 'relative', flex: 1, minWidth: 160 }}>
          <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-4)', fontSize: '0.85rem' }}>🔍</span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isNe ? 'कथा शृङ्खला खोज्नुहोस्…' : 'Filter loaded threads…'}
            className="story-search-input"
          />
        </div>

        <button
          type="button"
          className={`chip ${onlyMulti ? 'on' : ''}`}
          onClick={() => setOnlyMulti((v) => !v)}
          style={{ fontSize: '0.72rem', padding: '5px 11px', whiteSpace: 'nowrap' }}
        >
          {onlyMulti
            ? (isNe ? `✓ बहु-स्रोत मात्र (${formatNumber(multiCount)})` : `✓ Multi-Source (${multiCount})`)
            : (isNe ? 'सबै रिपोर्ट देखाउनुहोस्' : 'Showing All')}
        </button>

        <select value={filterCat} onChange={(e) => setFilterCat(e.target.value)} className="story-select">
          {allCats.map((c) => (
            <option key={c} value={c}>
              {c === 'all' ? (isNe ? 'सबै वर्ग' : 'All categories') : `${CAT_ICONS[c] || '📰'} ${localizeCategory(c, effectiveLang)}`}
            </option>
          ))}
        </select>

        <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="story-select">
          <option value="all">{isNe ? 'सबै अवस्था' : 'All statuses'}</option>
          <option value="developing">{isNe ? '🔴 विकसित हुँदै' : '🔴 Developing'}</option>
          <option value="maturing">{isNe ? '🟡 परिपक्व' : '🟡 Maturing'}</option>
          <option value="archived">{isNe ? '⚫ अभिलेखित' : '⚫ Archived'}</option>
        </select>

        <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="story-select">
          <option value="depth">{isNe ? 'क्रम: गहिराइ' : 'Sort: Depth'}</option>
          <option value="recency">{isNe ? 'क्रम: नवीनता' : 'Sort: Recency'}</option>
          <option value="status">{isNe ? 'क्रम: अवस्था' : 'Sort: Score'}</option>
        </select>

        <span style={{ fontSize: '0.7rem', color: 'var(--text-4)', flexShrink: 0 }}>
          {timelineStatus === 'loading'
            ? (isNe ? '⏳ पुरानो इतिहास जोडिँदैछ…' : '⏳ Loading archive history…')
            : `${formatNumber(filtered.length)} ${isNe ? 'शृङ्खला' : `thread${filtered.length !== 1 ? 's' : ''}`}`}
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 32, color: 'var(--text-3)' }}>
          <div style={{ fontSize: '2rem', marginBottom: 8 }}>🔍</div>
          <div>{isNe ? 'तपाईंको फिल्टरसँग मिल्ने कथा भेटिएन' : 'No story threads match your filters'}</div>
          {onlyMulti && (
            <button type="button" className="chip" onClick={() => setOnlyMulti(false)} style={{ marginTop: 10 }}>
              {isNe ? 'सबै एकल समाचार पनि देखाउनुहोस्' : 'Include single-report stories'}
            </button>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {filtered.slice(0, 60).map((cluster, idx) => (
            <StoryClusterCard
              key={cluster.id || idx}
              cluster={cluster}
              idx={idx}
              archiveHistory={archiveTimelines[cluster.id] || null}
            />
          ))}
        </div>
      )}
    </>
  );
}

const POLICIES = [
  { title: '100-Day Governance Reform Agenda', ministry: 'PMO', status: 'implementing', progress: 15, keywords: ['100-day', 'governance reform', '१००-दिने', 'सुशासन'] },
  { title: 'Ministry Restructuring (17 limit)', ministry: 'PMO', status: 'in committee', progress: 30, keywords: ['ministry restructuring', '17 ministries', 'मन्त्रालय पुनर्संरचना'] },
  { title: 'Digital Signature System Rollout', ministry: 'MoCIT', status: 'approved', progress: 40, keywords: ['digital signature', 'national id', 'डिजिटल हस्ताक्षर', 'राष्ट्रिय परिचयपत्र'] },
  { title: 'Free Blue Bus for Women', ministry: 'MoPIT', status: 'announced', progress: 10, keywords: ['blue bus', 'free bus', 'निःशुल्क बस'] },
  { title: 'Anti-Corruption & Assets Probe', ministry: 'CIAA/Gov', status: 'implementing', progress: 25, keywords: ['asset investigation committee', 'assets probe', 'सम्पत्ति छानबिन समिति'] },
  { title: 'Local Govt Pilot Projects Scaling', ministry: 'NPC', status: 'approved', progress: 45, keywords: ['local government', 'pilot project', 'स्थानीय तह'] },
];

const OFFICIALS = [
  { name: 'Balendra Shah', role: 'Prime Minister & Home Affairs', type: 'Cabinet', index: 92, keywords: ['Balendra Shah', 'Balen', 'बालेन', 'बालेन्द्र शाह'] },
  { name: 'Swarnim Wagle', role: 'Finance Minister', type: 'Cabinet', index: 88, keywords: ['Swarnim Wagle', 'स्वर्णिम वाग्ले'] },
  { name: 'Shishir Khanal', role: 'Foreign Affairs Minister', type: 'Cabinet', index: 85, keywords: ['Shishir Khanal', 'शिशिर खनाल'] },
  { name: 'Sobita Gautam', role: 'Law, Justice & Parl. Affairs', type: 'Cabinet', index: 82, keywords: ['Sobita Gautam', 'सोविता गौतम'] },
  { name: 'Biraj Bhakta Shrestha', role: 'Energy, Water & Irrigation', type: 'Cabinet', index: 79, keywords: ['Biraj Bhakta', 'विराजभक्त श्रेष्ठ'] },
  { name: 'Sasmit Pokharel', role: 'Education, Science & Tech', type: 'Cabinet', index: 77, keywords: ['Sasmit Pokharel', 'सस्मित पोखरेल'] },
  { name: 'Sunil Lamsal', role: 'Physical Infra. & Transport', type: 'Cabinet', index: 75, keywords: ['Sunil Lamsal', 'सुनिल लम्साल'] },
  { name: 'Bikram Timilsina', role: 'Communication & IT', type: 'Cabinet', index: 74, keywords: ['Bikram Timilsina', 'बिक्रम तिमिल्सिना'] },
  { name: 'Pratibha Rawal', role: 'Federal Affairs & Gen. Admin', type: 'Cabinet', index: 72, keywords: ['Pratibha Rawal', 'प्रतिभा रावल'] },
  { name: 'Sita Badi', role: 'Women, Children & Sr. Citizens', type: 'Cabinet', index: 70, keywords: ['Sita Badi', 'सीता बादी'] },
  { name: 'Nisha Mehta', role: 'Health & Population', type: 'Cabinet', index: 68, keywords: ['Nisha Mehta', 'निशा मेहता'] },
  { name: 'Gita Chaudhary', role: 'Agriculture & Livestock Dev.', type: 'Cabinet', index: 65, keywords: ['Gita Chaudhary', 'गीता चौधरी'] },
  { name: 'Khadka Raj Paudel', role: 'Culture, Tourism & Civil Aviation', type: 'Cabinet', index: 64, keywords: ['Khadka Raj Paudel', 'खड्गराज पौडेल'] },
  { name: 'Ram Chandra Paudel', role: 'President', type: 'State Head', index: 80, keywords: ['Ram Chandra Paudel', 'Ramchandra Paudel', 'रामचन्द्र पौडेल'] },
  { name: 'Ramsahay Prasad Yadav', role: 'Vice President', type: 'State Head', index: 75, keywords: ['Ramsahay Prasad', 'रामसहाय प्रसाद'] },
  { name: 'Sapana Pradhan Malla', role: 'Acting Chief Justice', type: 'Constitutional', index: 85, keywords: ['Sapana Pradhan Malla', 'सपना प्रधान मल्ल'] },
  { name: 'Dol Prasad Aryal', role: 'Speaker, House of Reps', type: 'State Head', index: 82, keywords: ['Dol Prasad Aryal', 'डोलप्रसाद अर्याल'] },
  { name: 'Prem Kumar Rai', role: 'Chief Commissioner, CIAA', type: 'Constitutional', index: 78, keywords: ['Prem Kumar Rai', 'प्रेमकुमार राई'] },
  { name: 'Toyam Raya', role: 'Auditor General', type: 'Constitutional', index: 81, keywords: ['Toyam Raya', 'तोयम राया'] },
  { name: 'Ram Prasad Bhandari', role: 'Acting Chief Election Comm.', type: 'Constitutional', index: 76, keywords: ['Ram Prasad Bhandari', 'रामप्रसाद भण्डारी'] },
];

function TTip({ active, payload }) {
  const { isNe, formatNumber } = useLanguage();
  if (!active || !payload?.length) return null;
  const p = payload[0];
  return (
    <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px', fontSize: 12, boxShadow: 'var(--shadow-md)' }}>
      <div style={{ color: 'var(--text-1)', fontWeight: 700 }}>{p?.payload?.displayName || p?.name || p?.payload?.name}</div>
      <div style={{ color: 'var(--text-3)' }}>{formatNumber(p.value)} {isNe ? 'लेख' : 'articles'}</div>
    </div>
  );
}

export function AnalyticsPage({ articles = [], feedStatus = {}, archiveStats = null }) {
  const { effectiveLang, isNe, formatNumber, localizeArticle } = useLanguage();
  const [tab, setTab] = useState(readAnalyticsTab);

  // Overview filters
  const [ovSearch, setOvSearch] = useState('');
  const [ovCat, setOvCat] = useState('all');

  // Policy filters
  const [policyStatus, setPolicyStatus] = useState('all');

  // Officials filters
  const [offGroup, setOffGroup] = useState('all');
  const [offSearch, setOffSearch] = useState('');
  const [offSort, setOffSort] = useState('mentions');

  // Sources filters
  const [srcSearch, setSrcSearch] = useState('');
  const [srcType, setSrcType] = useState('all');
  const [srcHealth, setSrcHealth] = useState('all');

  const selectTab = useCallback((nextTab) => {
    setTab(nextTab);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#/analytics?tab=${encodeURIComponent(nextTab)}&lang=${encodeURIComponent(effectiveLang)}`);
    }
  }, [effectiveLang]);

  const hasArchive = Boolean(archiveStats?.total > 0);
  const totalCount = hasArchive ? archiveStats.total : articles.length;

  const catData = useMemo(() => {
    const m = {};
    if (hasArchive && archiveStats.byCategory) {
      Object.entries(archiveStats.byCategory).forEach(([k, v]) => { m[k] = Number(v || 0); });
    } else {
      articles.forEach((a) => { m[a.category] = (m[a.category] || 0) + 1; });
    }
    return Object.entries(m)
      .map(([name, value]) => {
        const label = localizeCategory(name, effectiveLang);
        return {
          rawName: name,
          name: label,
          displayName: label,
          value,
          fill: CAT_COLORS[name] || '#64748b',
        };
      })
      .sort((a, b) => b.value - a.value);
  }, [articles, archiveStats, hasArchive, effectiveLang]);

  const trendData = useMemo(() => {
    if (Array.isArray(archiveStats?.byDay) && archiveStats.byDay.length > 0) {
      return archiveStats.byDay.slice(-7).map((row) => ({
        name: row.day.slice(5),
        displayName: row.day,
        value: Number(row.count || 0),
        fill: '#2563eb',
      }));
    }
    const counts = new Map();
    const today = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today.getTime() - i * 86_400_000);
      const key = d.toISOString().slice(0, 10);
      counts.set(key, 0);
    }
    for (const a of articles) {
      const d = new Date(a.date || 0);
      if (Number.isNaN(d.getTime())) continue;
      const key = d.toISOString().slice(0, 10);
      if (counts.has(key)) counts.set(key, counts.get(key) + 1);
    }
    return [...counts.entries()].map(([day, value]) => ({
      name: day.slice(5),
      displayName: day,
      value,
      fill: '#2563eb',
    }));
  }, [articles, archiveStats]);

  const srcData = useMemo(() => {
    const m = {};
    articles.forEach((a) => { m[a.source] = (m[a.source] || 0) + 1; });
    return Object.entries(m).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [articles]);
  const maxSrcVal = Math.max(...srcData.map((x) => x.value), 1);

  const sourceMetrics = useMemo(() => {
    const total = RSS_FEEDS.length;
    const verified = RSS_FEEDS.filter((f) => f.verified).length;
    const facebookLinked = RSS_FEEDS.filter((f) => f.fb).length;
    const youtubeFeeds = RSS_FEEDS.filter((f) => String(f.url || '').includes('youtube.com/feeds/videos.xml')).length;
    const live = Object.values(feedStatus).filter((s) => s?.ok).length;
    const failed = Object.values(feedStatus).filter((s) => s && s.ok === false).length;
    const pending = Math.max(total - live - failed, 0);

    const byType = RSS_FEEDS.reduce((acc, f) => {
      acc[f.type] = (acc[f.type] || 0) + 1;
      return acc;
    }, {});

    const byProvince = RSS_FEEDS.reduce((acc, f) => {
      const key = f.province || 'National';
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});

    const provinceRows = PROVINCES.map((p) => ({
      name: p.name,
      count: byProvince[p.name] || 0,
      color: p.color,
    })).filter((p) => p.count > 0);

    return {
      total, verified, facebookLinked, youtubeFeeds, live, failed, pending, byType, provinceRows,
    };
  }, [feedStatus]);

  const latestFiltered = useMemo(() => {
    const q = ovSearch.trim().toLowerCase();
    return articles.filter((a) => {
      if (ovCat !== 'all' && a.category !== ovCat) return false;
      if (!q) return true;
      return (a.title || '').toLowerCase().includes(q) || (a.source || '').toLowerCase().includes(q);
    }).slice(0, 25);
  }, [articles, ovCat, ovSearch]);

  const activeFeedTypes = isNe ? FEED_TYPES_NE : FEED_TYPES;
  const activePolicies = useMemo(() => {
    const base = isNe ? POLICIES_NE : POLICIES;
    return base.map((p, idx) => {
      const keywords = POLICIES[idx]?.keywords || [];
      const linked = matchArticlesByPhrases(articles, keywords, 2);
      return { ...p, rawStatus: POLICIES[idx]?.status || p.status, linked };
    }).filter((p) => policyStatus === 'all' || p.rawStatus === policyStatus);
  }, [isNe, articles, policyStatus]);

  const officialRows = useMemo(() => {
    const q = offSearch.trim().toLowerCase();
    return OFFICIALS.map((o) => {
      const neOff = isNe ? OFFICIALS_NE[o.name] : null;
      const matches = matchArticlesByPhrases(articles, o.keywords, 5);
      return {
        ...o,
        dispName: neOff?.name || o.name,
        dispRole: neOff?.role || o.role,
        mentions: matches.length,
        latestArticle: matches[0] || null,
      };
    })
      .filter((o) => {
        if (offGroup === 'cabinet' && o.type !== 'Cabinet') return false;
        if (offGroup === 'constitutional' && o.type === 'Cabinet') return false;
        if (!q) return true;
        return o.name.toLowerCase().includes(q) || o.dispName.toLowerCase().includes(q) || o.role.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        if (offSort === 'mentions') return b.mentions - a.mentions || b.index - a.index;
        if (offSort === 'index') return b.index - a.index;
        return a.dispName.localeCompare(b.dispName);
      });
  }, [articles, isNe, offGroup, offSearch, offSort]);

  const sourceRows = useMemo(() => {
    const q = srcSearch.trim().toLowerCase();
    return RSS_FEEDS.map((f) => {
      const s = feedStatus[f.id];
      const count = articles.filter((a) => a.source === f.name).length;
      const health = s ? (s.ok ? 'live' : 'failed') : 'pending';
      return { feed: f, s, count, health };
    })
      .filter(({ feed, health }) => {
        if (srcType !== 'all' && feed.type !== srcType) return false;
        if (srcHealth !== 'all' && health !== srcHealth) return false;
        if (!q) return true;
        return feed.name.toLowerCase().includes(q) || localizeSourceName(feed.name, effectiveLang).toLowerCase().includes(q);
      })
      .sort((a, b) => b.count - a.count);
  }, [articles, feedStatus, srcSearch, srcType, srcHealth, effectiveLang]);

  return (
    <div className="page">
      <div className="page-title">📈 {isNe ? 'विश्लेषण तथा गुप्तचर सूचना' : 'Analytics & Intelligence'}</div>

      <nav className="dash-tabs-bar" aria-label={isNe ? 'विश्लेषण वर्गहरू' : 'Analytics views'}>
        {[
          { id: 'newsroom', label: isNe ? '📰 न्यूजरुम संक्षेप' : '📰 Newsroom Brief', color: '#dc143c' },
          { id: 'overview', label: isNe ? '📊 समग्र विवरण' : '📊 Overview', color: '#2563eb' },
          { id: 'stories', label: isNe ? '🧵 कथा शृङ्खला' : '🧵 Stories', color: '#7c3aed' },
          { id: 'policies', label: isNe ? '📋 नीतिहरू' : '📋 Policies', color: '#059669' },
          { id: 'officials', label: isNe ? '🏛️ पदाधिकारीहरू' : '🏛️ Officials', color: '#d97706' },
          { id: 'sources', label: isNe ? '📡 स्रोतहरू' : '📡 Sources', color: '#0891b2' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            className={`dash-tab-pill${tab === item.id ? ' active' : ''}`}
            style={{ '--tab-clr': item.color }}
            onClick={() => selectTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {tab === 'newsroom' && <NewsroomArticleView articles={articles} />}

      {tab === 'stories' && <StoriesTab articles={articles} />}

      {tab === 'overview' && (
        <>
          <div className="grid-2">
            <div className="card">
              <div className="card-head">
                <span className="card-title">{isNe ? '📊 वर्गअनुसार लेखहरू' : '📊 Articles by Category'}</span>
                <span className="card-sub">
                  {formatNumber(totalCount)} {hasArchive ? (isNe ? 'सङ्ग्रहित' : 'archived') : (isNe ? 'कुल' : 'total')}
                </span>
              </div>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={catData} margin={{ left: -12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(99,120,150,0.15)" />
                  <XAxis
                    dataKey="name"
                    stroke="var(--text-4)"
                    fontSize={10}
                    angle={-30}
                    textAnchor="end"
                    height={54}
                    tickFormatter={(v) => localizeCategory(v, effectiveLang)}
                  />
                  <YAxis stroke="var(--text-4)" fontSize={11} tickFormatter={(v) => formatNumber(v)} />
                  <Tooltip content={<TTip />} />
                  <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                    {catData.map((e, i) => <Cell key={i} fill={e.fill} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="card">
              <div className="card-head">
                <span className="card-title">{isNe ? '📅 पछिल्ला ७ दिनको समाचार प्रवाह' : '📅 7-Day Coverage Volume'}</span>
                <span className="card-sub">
                  {Array.isArray(archiveStats?.byDay) && archiveStats.byDay.length > 0
                    ? (isNe ? 'पूर्ण सङ्ग्रह' : 'Full archive')
                    : (isNe ? `पछिल्ला ${formatNumber(articles.length)} लेख` : `Latest ${articles.length.toLocaleString()} loaded`)}
                </span>
              </div>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={trendData} margin={{ left: -16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(99,120,150,0.15)" />
                  <XAxis dataKey="name" stroke="var(--text-4)" fontSize={11} />
                  <YAxis stroke="var(--text-4)" fontSize={11} tickFormatter={(v) => formatNumber(v)} />
                  <Tooltip content={<TTip />} />
                  <Bar dataKey="value" radius={[4, 4, 0, 0]} fill="#2563eb" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-head">
                <span className="card-title">{isNe ? '📡 स्रोत प्रदर्शन' : '📡 Source Performance'}</span>
                <span className="card-sub">{formatNumber(srcData.length)} {isNe ? 'सक्रिय' : 'active'}</span>
              </div>
              <div style={{ overflowY: 'auto', maxHeight: 240 }}>
                {srcData.map((s, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-2)', width: 140, flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {localizeSourceName(s.name, effectiveLang)}
                    </div>
                    <div style={{ flex: 1, height: 6, background: 'var(--bg-raised)', borderRadius: 3, overflow: 'hidden' }}>
                      <div style={{
                        width: `${(s.value / maxSrcVal) * 100}%`,
                        height: '100%', background: 'linear-gradient(90deg,#3b82f6,#10b981)',
                        borderRadius: 3, transition: 'width 0.8s ease',
                      }} />
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-1)', fontWeight: 700, minWidth: 36, textAlign: 'right' }}>
                      {formatNumber(s.value)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <div className="card-head"><span className="card-title">{isNe ? '📶 स्रोत स्वास्थ्य सारांश' : '📶 Source Health Summary'}</span></div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(115px,1fr))', gap: 10 }}>
                <div className="stat-card" style={{ borderTopColor: '#1a6aff' }}>
                  <div className="stat-icon">🧭</div>
                  <div className="stat-val">{formatNumber(sourceMetrics.total)}</div>
                  <div className="stat-lbl">{isNe ? 'कुल स्रोत' : 'Total Sources'}</div>
                </div>
                <div className="stat-card" style={{ borderTopColor: '#059669' }}>
                  <div className="stat-icon">✅</div>
                  <div className="stat-val">{formatNumber(sourceMetrics.verified)}</div>
                  <div className="stat-lbl">{isNe ? 'प्रमाणित' : 'Verified'}</div>
                </div>
                <div className="stat-card" style={{ borderTopColor: '#10b981' }}>
                  <div className="stat-icon">🟢</div>
                  <div className="stat-val">{formatNumber(sourceMetrics.live)}</div>
                  <div className="stat-lbl">{isNe ? 'सक्रिय' : 'Live'}</div>
                </div>
                <div className="stat-card" style={{ borderTopColor: '#ef4444' }}>
                  <div className="stat-icon">🔴</div>
                  <div className="stat-val">{formatNumber(sourceMetrics.failed)}</div>
                  <div className="stat-lbl">{isNe ? 'असफल' : 'Failed'}</div>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 12 }}>
                {sourceMetrics.provinceRows.map((p) => (
                  <div
                    key={p.name}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 7, padding: '5px 8px',
                      background: 'var(--bg-raised)', borderRadius: 7, border: '1px solid var(--border)',
                    }}
                  >
                    <div style={{ width: 8, height: 8, borderRadius: 2, background: p.color }} />
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-2)', fontWeight: 600 }}>
                      {localizeProvince(p.name, effectiveLang)}
                    </div>
                    <div style={{ marginLeft: 'auto', fontWeight: 800, color: 'var(--text-1)', fontSize: '0.72rem' }}>{formatNumber(p.count)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head" style={{ flexWrap: 'wrap', gap: 8 }}>
              <span className="card-title">{isNe ? '📰 पछिल्ला लेखहरू' : '📰 Latest Articles Explorer'}</span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  className="story-search-input"
                  style={{ width: 200 }}
                  value={ovSearch}
                  onChange={(e) => setOvSearch(e.target.value)}
                  placeholder={isNe ? 'शीर्षक वा स्रोत खोज्नुहोस्…' : 'Filter headline or source…'}
                />
                <select value={ovCat} onChange={(e) => setOvCat(e.target.value)} className="story-select">
                  <option value="all">{isNe ? 'सबै वर्ग' : 'All categories'}</option>
                  {catData.map((c) => (
                    <option key={c.rawName} value={c.rawName}>{localizeCategory(c.rawName, effectiveLang)}</option>
                  ))}
                </select>
              </div>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>{isNe ? 'शीर्षक' : 'Title'}</th>
                    <th>{isNe ? 'वर्ग' : 'Category'}</th>
                    <th>{isNe ? 'स्रोत' : 'Source'}</th>
                    <th>{isNe ? 'प्रदेश' : 'Province'}</th>
                    <th>{isNe ? 'समय' : 'Time'}</th>
                  </tr>
                </thead>
                <tbody>
                  {latestFiltered.map((raw, i) => {
                    const a = localizeArticle(raw);
                    const rawCat = a._rawCategory || raw.category;
                    return (
                      <tr key={raw.id || i}>
                        <td style={{ maxWidth: 320 }}>
                          <a href={a.link || '#'} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--royal-light)' }}>
                            {a.title.length > 72 ? `${a.title.slice(0, 72)}…` : a.title}
                          </a>
                        </td>
                        <td>
                          <span
                            className="badge"
                            style={{
                              background: `${CAT_COLORS[rawCat]}22`,
                              color: CAT_COLORS[rawCat],
                              border: `1px solid ${CAT_COLORS[rawCat]}44`,
                            }}
                          >
                            {CAT_ICONS[rawCat]} {localizeCategory(rawCat, effectiveLang)}
                          </span>
                        </td>
                        <td className="muted small">{a.source}</td>
                        <td className="muted small">{localizeProvince(a._rawProvince || raw.province, effectiveLang)}</td>
                        <td className="muted smaller">{a.timeAgo}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {tab === 'policies' && (
        <div className="card">
          <div className="card-head" style={{ flexWrap: 'wrap', gap: 8 }}>
            <span className="card-title">{isNe ? '📋 नीति अनुगमन तथा समाचार संकेत' : '📋 Policy Tracker & Live News Signals'}</span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {['all', 'implementing', 'approved', 'in committee', 'announced'].map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`chip ${policyStatus === st ? 'on' : ''}`}
                  onClick={() => setPolicyStatus(st)}
                  style={{ fontSize: '0.68rem', padding: '3px 9px' }}
                >
                  {st === 'all' ? (isNe ? 'सबै' : 'All') : (isNe ? (POLICY_STATUS_NE[st] || st) : st)}
                </button>
              ))}
            </div>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="tbl">
              <thead>
                <tr>
                  <th>{isNe ? 'नीति' : 'Policy'}</th>
                  <th>{isNe ? 'मन्त्रालय' : 'Ministry'}</th>
                  <th>{isNe ? 'अवस्था' : 'Status'}</th>
                  <th>{isNe ? 'प्रगति' : 'Progress'}</th>
                  <th>{isNe ? 'प्रत्यक्ष समाचार' : 'Recent News Signal'}</th>
                </tr>
              </thead>
              <tbody>
                {activePolicies.map((p, i) => (
                  <tr key={i}>
                    <td style={{ fontWeight: 600, minWidth: 180 }}>{p.title}</td>
                    <td className="muted small">{p.ministry}</td>
                    <td>
                      <span className={`badge ${p.rawStatus === 'implementing' || p.rawStatus === 'approved' ? 'badge-green' : p.rawStatus === 'announced' ? 'badge-blue' : 'badge-amber'}`}>
                        {isNe ? (POLICY_STATUS_NE[p.rawStatus] || p.status) : p.status}
                      </span>
                    </td>
                    <td style={{ minWidth: 140 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <div className="prog-bar" style={{ flex: 1 }}>
                          <div className="prog-fill" style={{ width: `${p.progress}%` }} />
                        </div>
                        <span className="smaller mono dim">{formatNumber(p.progress)}%</span>
                      </div>
                    </td>
                    <td style={{ minWidth: 220 }}>
                      {p.linked.length > 0 ? p.linked.map((raw) => {
                        const a = localizeArticle(raw);
                        return (
                          <a
                            key={raw.id}
                            href={a.link || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ display: 'block', fontSize: '0.72rem', color: 'var(--royal-light)', marginBottom: 2, textDecoration: 'none' }}
                          >
                            {a.title.length > 64 ? `${a.title.slice(0, 64)}…` : a.title}
                          </a>
                        );
                      }) : (
                        <span className="muted smaller">{isNe ? 'नयाँ समाचार प्रतीक्षामा' : 'No recent signal'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'officials' && (
        <div className="card">
          <div className="card-head" style={{ flexWrap: 'wrap', gap: 8 }}>
            <div>
              <span className="card-title">{isNe ? '🏛️ पदाधिकारी तथा समाचार उल्लेख' : '🏛️ Officials & Live News Mentions'}</span>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-4)', marginTop: 2 }}>
                {isNe
                  ? 'प्रत्यक्ष उल्लेख संख्या हाल लोड भएका समाचारबाट गणना गरिएको हो। सन्दर्भ सूचकाङ्क आधारभूत मूल्य हो।'
                  : 'Mention counts are computed live from loaded Nepal articles. Reference Index is a static baseline.'}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                className="story-search-input"
                style={{ width: 170 }}
                value={offSearch}
                onChange={(e) => setOffSearch(e.target.value)}
                placeholder={isNe ? 'नाम खोज्नुहोस्…' : 'Search official…'}
              />
              <select value={offGroup} onChange={(e) => setOffGroup(e.target.value)} className="story-select">
                <option value="all">{isNe ? 'सबै समूह' : 'All officials'}</option>
                <option value="cabinet">{isNe ? 'मन्त्रिपरिषद्' : 'Cabinet'}</option>
                <option value="constitutional">{isNe ? 'संवैधानिक / राष्ट्र प्रमुख' : 'Constitutional & State'}</option>
              </select>
              <select value={offSort} onChange={(e) => setOffSort(e.target.value)} className="story-select">
                <option value="mentions">{isNe ? 'क्रम: समाचार उल्लेख' : 'Sort: Mentions'}</option>
                <option value="index">{isNe ? 'क्रम: सन्दर्भ सूचकाङ्क' : 'Sort: Ref Index'}</option>
                <option value="name">{isNe ? 'क्रम: नाम' : 'Sort: Name'}</option>
              </select>
            </div>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="tbl">
              <thead>
                <tr>
                  <th>{isNe ? 'पदाधिकारी' : 'Official'}</th>
                  <th>{isNe ? 'जिम्मेवारी' : 'Role'}</th>
                  <th>{isNe ? 'प्रत्यक्ष उल्लेख' : 'Live Mentions'}</th>
                  <th>{isNe ? 'सन्दर्भ सूचकाङ्क' : 'Ref Index'}</th>
                  <th>{isNe ? 'पछिल्लो समाचार' : 'Latest Headline'}</th>
                </tr>
              </thead>
              <tbody>
                {officialRows.map((o) => {
                  const latest = o.latestArticle ? localizeArticle(o.latestArticle) : null;
                  return (
                    <tr key={o.name}>
                      <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{o.dispName}</td>
                      <td className="muted small">{o.dispRole}</td>
                      <td>
                        <span className={`badge ${o.mentions > 0 ? 'badge-green' : ''}`} style={o.mentions === 0 ? { background: 'var(--bg-raised)', color: 'var(--text-4)' } : undefined}>
                          {formatNumber(o.mentions)}
                        </span>
                      </td>
                      <td>
                        <span style={{ fontWeight: 700, fontFamily: 'var(--mono)', color: 'var(--text-2)' }}>
                          {formatNumber(o.index)}/{formatNumber(100)}
                        </span>
                      </td>
                      <td style={{ minWidth: 220 }}>
                        {latest ? (
                          <a href={latest.link || '#'} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.72rem', color: 'var(--royal-light)', textDecoration: 'none' }}>
                            {latest.title.length > 62 ? `${latest.title.slice(0, 62)}…` : latest.title}
                          </a>
                        ) : (
                          <span className="muted smaller">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'sources' && (
        <div className="card">
          <div className="card-head" style={{ flexWrap: 'wrap', gap: 8 }}>
            <span className="card-title">
              {isNe ? `📡 सबै समाचार स्रोतहरू (${formatNumber(sourceRows.length)}/${formatNumber(RSS_FEEDS.length)})` : `📡 All Feed Sources (${sourceRows.length}/${RSS_FEEDS.length})`}
            </span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                className="story-search-input"
                style={{ width: 170 }}
                value={srcSearch}
                onChange={(e) => setSrcSearch(e.target.value)}
                placeholder={isNe ? 'स्रोत खोज्नुहोस्…' : 'Search source…'}
              />
              <select value={srcType} onChange={(e) => setSrcType(e.target.value)} className="story-select">
                <option value="all">{isNe ? 'सबै प्रकार' : 'All types'}</option>
                {Object.keys(sourceMetrics.byType).map((type) => (
                  <option key={type} value={type}>{activeFeedTypes[type]?.label || type}</option>
                ))}
              </select>
              <select value={srcHealth} onChange={(e) => setSrcHealth(e.target.value)} className="story-select">
                <option value="all">{isNe ? 'सबै स्थिति' : 'All status'}</option>
                <option value="live">{isNe ? 'सक्रिय' : 'Live'}</option>
                <option value="failed">{isNe ? 'असफल' : 'Failed'}</option>
                <option value="pending">{isNe ? 'प्रतीक्षारत' : 'Pending'}</option>
              </select>
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table className="tbl">
              <thead>
                <tr>
                  <th>#</th>
                  <th>{isNe ? 'स्रोत' : 'Source'}</th>
                  <th>{isNe ? 'प्रकार' : 'Type'}</th>
                  <th>{isNe ? 'स्थिति' : 'Status'}</th>
                  <th>{isNe ? 'लेख' : 'Articles'}</th>
                  <th>{isNe ? 'प्रदेश' : 'Province'}</th>
                </tr>
              </thead>
              <tbody>
                {sourceRows.map(({ feed: f, s, count }, i) => {
                  const typeColors = { media: '#1a6aff', govt: '#DC143C', intl: '#7c3aed', regional: '#d97706', tv: '#ef4444' };
                  const typeIcons = { media: '📰', govt: '🏛️', intl: '🌐', regional: '📍', tv: '📺' };
                  return (
                    <tr key={f.id || i}>
                      <td className="muted smaller mono">{formatNumber(i + 1)}</td>
                      <td style={{ fontWeight: 600, maxWidth: 220 }}>{localizeSourceName(f.name, effectiveLang)}</td>
                      <td>
                        <span style={{
                          fontSize: '0.62rem', fontWeight: 700, padding: '2px 7px', borderRadius: 8,
                          background: `${typeColors[f.type] || '#666'}15`,
                          color: typeColors[f.type] || '#666',
                          border: `1px solid ${typeColors[f.type] || '#666'}30`,
                          whiteSpace: 'nowrap',
                        }}>
                          {typeIcons[f.type] || '📰'} {activeFeedTypes[f.type]?.label || f.type}
                        </span>
                      </td>
                      <td>
                        {s ? (
                          <span className={`badge ${s.ok ? 'badge-green' : 'badge-red'}`}>
                            {s.ok ? (isNe ? '✓ सक्रिय' : '✓ Live') : (isNe ? '✗ असफल' : '✗ Failed')}
                          </span>
                        ) : (
                          <span className="badge badge-amber">{isNe ? '⏳ प्रतीक्षारत' : '⏳ Pending'}</span>
                        )}
                      </td>
                      <td>
                        <span style={{ fontWeight: 700, color: count > 0 ? '#10b981' : 'var(--text-4)' }}>{formatNumber(count)}</span>
                      </td>
                      <td className="muted small">{localizeProvince(f.province || 'National', effectiveLang)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
