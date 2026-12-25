import React, { useMemo, useState as useStateInner, useCallback } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { CAT_COLORS, CAT_ICONS, RSS_FEEDS, FEED_TYPES, PROVINCES } from './data.js';
import { clusterArticles as buildStoryClusters } from './utils/clustering.js';
import NewsroomArticleView from './components/NewsroomArticleView.jsx';
import { useLanguage } from './context/LanguageContext.jsx';
import {
  FEED_TYPES_NE,
  OFFICIALS_NE,
  POLICIES_NE,
  POLICY_STATUS_NE,
} from './i18n/dictionaries.js';
import {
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

function StoryClusterCard({ cluster, idx }) {
  const { effectiveLang, isNe, formatNumber, formatDate, localizeArticle } = useLanguage();
  const [expanded, setExpanded] = useStateInner(false);
  const st = getStatusConfig(isNe)[cluster.status];
  const catColor = CAT_COLORS[cluster.category] || '#64748b';
  const catIcon = CAT_ICONS[cluster.category] || '📰';

  const locClusterHeadline = useMemo(() => {
    const leadLoc = cluster.lead ? localizeArticle(cluster.lead) : null;
    return leadLoc?.title || cluster.headline;
  }, [cluster.lead, cluster.headline, localizeArticle]);

  const shownRaw = expanded ? cluster.articles : cluster.articles.slice(-3);
  const shown = shownRaw.map((a) => localizeArticle(a));
  const hidden = cluster.articles.length - shown.length;

  const spanLabel = (() => {
    const d = Math.round(cluster.ageDays);
    if (d < 1) return isNe ? 'आज' : 'Today';
    if (d === 1) return isNe ? '१ दिनको अवधि' : '1 day span';
    return isNe ? `${formatNumber(d)}-दिने शृङ्खला` : `${d}-day story`;
  })();

  const locSources = cluster.sources.map((s) => localizeSourceName(s, effectiveLang));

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
              <span className="badge" style={{ background: `${catColor}18`, color: catColor, border: `1px solid ${catColor}30`, fontSize: '0.62rem' }}>
                {catIcon} {localizeCategory(cluster.category, effectiveLang)}
              </span>
              <span style={{ fontSize: '0.65rem', color: 'var(--text-4)', fontWeight: 600 }}>
                📡 {formatNumber(cluster.sources.length)} {isNe ? 'स्रोत' : `source${cluster.sources.length > 1 ? 's' : ''}`}
              </span>
              <span style={{ fontSize: '0.65rem', color: 'var(--text-4)', fontWeight: 600 }}>
                📰 {formatNumber(cluster.articles.length)} {isNe ? 'लेख' : 'articles'}
              </span>
              <span style={{ fontSize: '0.65rem', color: 'var(--text-4)', fontWeight: 600 }}>
                🕐 {spanLabel}
              </span>
            </div>
          </div>
        </div>

        <button className="story-expand-btn" onClick={() => setExpanded((e) => !e)}>
          {expanded
            ? (isNe ? '▲ संक्षेप गर्नुहोस्' : '▲ Collapse')
            : (isNe ? `▼ सबै ${formatNumber(cluster.articles.length)} देखाउनुहोस्` : `▼ Show all ${cluster.articles.length}`)}
        </button>
      </div>

      <div className="story-depth-wrap">
        <div className="story-depth-label">{isNe ? 'समाचार गहिराइ' : 'Story depth'}</div>
        <div className="story-depth-bar">
          <div
            className="story-depth-fill"
            style={{
              width: `${Math.min(100, cluster.articles.length * 14)}%`,
              background: `linear-gradient(90deg, ${catColor}80, ${catColor})`,
            }}
          />
        </div>
        <div className="story-depth-count">{formatNumber(cluster.articles.length)}</div>
      </div>

      <div className="story-timeline">
        {!expanded && cluster.articles.length > 3 && (
          <div className="timeline-gap-indicator">
            <span>
              {isNe
                ? `··· अघिल्ला ${formatNumber(hidden)} लेख लुकाइएका छन्`
                : `···  ${hidden} earlier article${hidden !== 1 ? 's' : ''} hidden`}
            </span>
            <button className="story-expand-btn-inline" onClick={() => setExpanded(true)}>
              {isNe ? 'सबै देखाउनुहोस्' : 'Show all'}
            </button>
          </div>
        )}
        {shown.map((article, aIdx) => {
          const isFirst = !expanded && cluster.articles.length > 3 ? false : aIdx === 0;
          const isLatest = aIdx === shown.length - 1;
          const timeStr = formatDate(article.date, effectiveLang, { month: 'short', year: false, includeTime: true });

          return (
            <div key={article.id || aIdx} className={`timeline-node ${isLatest ? 'present' : 'past'}`}>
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
                  {isFirst && cluster.articles.length > 1 && (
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
                  <div className="timeline-desc">{article.description.slice(0, 120)}{article.description.length > 120 ? '…' : ''}</div>
                )}
              </div>
            </div>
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
  const [filterCat, setFilterCat] = useStateInner('all');
  const [filterStatus, setFilterStatus] = useStateInner('all');
  const [sortBy, setSortBy] = useStateInner('status');
  const [search, setSearch] = useStateInner('');

  const clusters = useMemo(() => {
    const raw = buildStoryClusters(articles, { threshold: 0.32, maxItems: 300 });
    return raw.map((c) => ({
      ...c,
      articles: [...c.articles].reverse(),
      latestDate: c.latestMs || 0,
    }));
  }, [articles]);

  const allCats = useMemo(() => {
    const cats = new Set(clusters.map((c) => c.category));
    return ['all', ...cats];
  }, [clusters]);

  const filtered = useMemo(() => {
    let list = clusters;
    if (filterCat !== 'all') list = list.filter((c) => c.category === filterCat);
    if (filterStatus !== 'all') list = list.filter((c) => c.status === filterStatus);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter((c) => {
        const leadLoc = c.lead ? localizeArticle(c.lead) : null;
        return (
          c.headline.toLowerCase().includes(q) ||
          (leadLoc?.title || '').toLowerCase().includes(q) ||
          c.sources.some((s) => s.toLowerCase().includes(q) || localizeSourceName(s, effectiveLang).toLowerCase().includes(q))
        );
      });
    }
    if (sortBy === 'depth') list = [...list].sort((a, b) => b.articles.length - a.articles.length);
    if (sortBy === 'recency') list = [...list].sort((a, b) => b.latestDate - a.latestDate);
    return list;
  }, [clusters, filterCat, filterStatus, sortBy, search, localizeArticle, effectiveLang]);

  const stats = useMemo(() => ({
    total: clusters.length,
    developing: clusters.filter((c) => c.status === 'developing').length,
    maturing: clusters.filter((c) => c.status === 'maturing').length,
    archived: clusters.filter((c) => c.status === 'archived').length,
  }), [clusters]);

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
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(130px,1fr))', gap: 12, marginBottom: 16 }}>
        {[
          { label: isNe ? 'कथा शृङ्खला' : 'Story Threads', val: stats.total, icon: '🧵', color: '#7c3aed' },
          { label: isNe ? 'विकसित हुँदै' : 'Developing', val: stats.developing, icon: '🔴', color: '#ef4444' },
          { label: isNe ? 'परिपक्व' : 'Maturing', val: stats.maturing, icon: '🟡', color: '#f59e0b' },
          { label: isNe ? 'अभिलेखित' : 'Archived', val: stats.archived, icon: '⚫', color: '#64748b' },
        ].map((s, i) => (
          <div key={i} className="stat-card" style={{ borderTopColor: s.color }}>
            <div className="stat-icon">{s.icon}</div>
            <div className="stat-val">{formatNumber(s.val)}</div>
            <div className="stat-lbl">{s.label}</div>
          </div>
        ))}
      </div>

      <div className="story-filter-bar">
        <div style={{ position: 'relative', flex: 1, minWidth: 160 }}>
          <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-4)', fontSize: '0.85rem' }}>🔍</span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isNe ? 'कथा शृङ्खला खोज्नुहोस्…' : 'Search stories…'}
            className="story-search-input"
          />
        </div>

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
          <option value="status">{isNe ? 'क्रम: अवस्था' : 'Sort: Status'}</option>
          <option value="depth">{isNe ? 'क्रम: गहिराइ' : 'Sort: Depth'}</option>
          <option value="recency">{isNe ? 'क्रम: नवीनता' : 'Sort: Recency'}</option>
        </select>

        <span style={{ fontSize: '0.72rem', color: 'var(--text-4)', flexShrink: 0 }}>
          {formatNumber(filtered.length)} {isNe ? 'शृङ्खला' : `story thread${filtered.length !== 1 ? 's' : ''}`}
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 32, color: 'var(--text-3)' }}>
          <div style={{ fontSize: '2rem', marginBottom: 8 }}>🔍</div>
          <div>{isNe ? 'तपाईंको फिल्टरसँग मिल्ने कथा भेटिएन' : 'No story threads match your filters'}</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {filtered.map((cluster, idx) => (
            <StoryClusterCard key={idx} cluster={cluster} idx={idx} />
          ))}
        </div>
      )}
    </>
  );
}

const POLICIES = [
  { title: '100-Day Governance Reform Agenda', ministry: 'PMO', status: 'implementing', progress: 15 },
  { title: 'Ministry Restructuring (17 limit)', ministry: 'PMO', status: 'in committee', progress: 30 },
  { title: 'Digital Signature System Rollout', ministry: 'MoCIT', status: 'approved', progress: 40 },
  { title: 'Free Blue Bus for Women', ministry: 'MoPIT', status: 'announced', progress: 10 },
  { title: 'Anti-Corruption & Assets Probe', ministry: 'CIAA/Gov', status: 'implementing', progress: 25 },
  { title: 'Local Govt Pilot Projects Scaling', ministry: 'NPC', status: 'approved', progress: 45 },
];

const OFFICIALS = [
  { name: 'Balendra Shah', role: 'Prime Minister & Home Affairs', type: 'Cabinet', score: 92, trend: '+5', decisions: 45 },
  { name: 'Swarnim Wagle', role: 'Finance Minister', type: 'Cabinet', score: 88, trend: '+3', decisions: 32 },
  { name: 'Shishir Khanal', role: 'Foreign Affairs Minister', type: 'Cabinet', score: 85, trend: '+1', decisions: 28 },
  { name: 'Sobita Gautam', role: 'Law, Justice & Parl. Affairs', type: 'Cabinet', score: 82, trend: '+4', decisions: 19 },
  { name: 'Biraj Bhakta Shrestha', role: 'Energy, Water & Irrigation', type: 'Cabinet', score: 79, trend: '+2', decisions: 15 },
  { name: 'Sasmit Pokharel', role: 'Education, Science & Tech', type: 'Cabinet', score: 77, trend: '+3', decisions: 11 },
  { name: 'Sunil Lamsal', role: 'Physical Infra. & Transport', type: 'Cabinet', score: 75, trend: '+1', decisions: 9 },
  { name: 'Bikram Timilsina', role: 'Communication & IT', type: 'Cabinet', score: 74, trend: '+2', decisions: 8 },
  { name: 'Pratibha Rawal', role: 'Federal Affairs & Gen. Admin', type: 'Cabinet', score: 72, trend: '-1', decisions: 7 },
  { name: 'Sita Badi', role: 'Women, Children & Sr. Citizens', type: 'Cabinet', score: 70, trend: '0', decisions: 5 },
  { name: 'Nisha Mehta', role: 'Health & Population', type: 'Cabinet', score: 68, trend: '+1', decisions: 6 },
  { name: 'Gita Chaudhary', role: 'Agriculture & Livestock Dev.', type: 'Cabinet', score: 65, trend: '+2', decisions: 4 },
  { name: 'Khadka Raj Paudel', role: 'Culture, Tourism & Civil Aviation', type: 'Cabinet', score: 64, trend: '-2', decisions: 3 },
  { name: 'Ram Chandra Paudel', role: 'President', type: 'State Head', score: 80, trend: '0', decisions: 12 },
  { name: 'Ramsahay Prasad Yadav', role: 'Vice President', type: 'State Head', score: 75, trend: '0', decisions: 4 },
  { name: 'Sapana Pradhan Malla', role: 'Acting Chief Justice', type: 'Constitutional', score: 85, trend: '+2', decisions: 18 },
  { name: 'Dol Prasad Aryal', role: 'Speaker, House of Reps', type: 'State Head', score: 82, trend: '+3', decisions: 22 },
  { name: 'Prem Kumar Rai', role: 'Chief Commissioner, CIAA', type: 'Constitutional', score: 78, trend: '+1', decisions: 15 },
  { name: 'Toyam Raya', role: 'Auditor General', type: 'Constitutional', score: 81, trend: '+2', decisions: 10 },
  { name: 'Ram Prasad Bhandari', role: 'Acting Chief Election Comm.', type: 'Constitutional', score: 76, trend: '0', decisions: 8 },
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

export function AnalyticsPage({ articles = [], feedStatus = {} }) {
  const { effectiveLang, isNe, formatNumber, localizeArticle, t } = useLanguage();
  const [tab, setTab] = React.useState(readAnalyticsTab);

  const selectTab = useCallback((nextTab) => {
    setTab(nextTab);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#/analytics?tab=${encodeURIComponent(nextTab)}&lang=${encodeURIComponent(effectiveLang)}`);
    }
  }, [effectiveLang]);

  const catData = useMemo(() => {
    const m = {};
    articles.forEach((a) => { m[a.category] = (m[a.category] || 0) + 1; });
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
  }, [articles, effectiveLang]);

  const srcData = useMemo(() => {
    const m = {};
    articles.forEach((a) => { m[a.source] = (m[a.source] || 0) + 1; });
    return Object.entries(m).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [articles]);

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

  const activeFeedTypes = isNe ? FEED_TYPES_NE : FEED_TYPES;
  const activePolicies = isNe ? POLICIES_NE : POLICIES;

  return (
    <div className="page">
      <div className="page-title">📈 {isNe ? 'विश्लेषण तथा गुप्तचर सूचना' : 'Analytics & Intelligence'}</div>

      <div className="tabs">
        {[
          { id: 'newsroom', label: isNe ? '📰 न्यूजरुम संक्षेप' : '📰 Newsroom Brief' },
          { id: 'overview', label: isNe ? '📊 समग्र विवरण' : '📊 Overview' },
          { id: 'stories', label: isNe ? '🧵 कथा शृङ्खला' : '🧵 Stories' },
          { id: 'policies', label: isNe ? '📋 नीतिहरू' : '📋 Policies' },
          { id: 'officials', label: isNe ? '🏆 पदाधिकारीहरू' : '🏆 Officials' },
          { id: 'sources', label: isNe ? '📡 स्रोतहरू' : '📡 Sources' },
        ].map((item) => (
          <button key={item.id} className={`tab-btn ${tab === item.id ? 'active' : ''}`} onClick={() => selectTab(item.id)}>
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'newsroom' && <NewsroomArticleView articles={articles} />}

      {tab === 'stories' && <StoriesTab articles={articles} />}

      {tab === 'overview' && (
        <>
          <div className="grid-2">
            <div className="card">
              <div className="card-head">
                <span className="card-title">{isNe ? '📊 वर्गअनुसार लेखहरू' : '📊 Articles by Category'}</span>
                <span className="card-sub">{formatNumber(articles.length)} {isNe ? 'कुल' : 'total'}</span>
              </div>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={catData} margin={{ left: -15 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(99,120,150,0.15)" />
                  <XAxis
                    dataKey="name"
                    stroke="#64748b"
                    fontSize={10}
                    angle={-30}
                    textAnchor="end"
                    height={54}
                    tickFormatter={(v) => localizeCategory(v, effectiveLang)}
                  />
                  <YAxis stroke="#64748b" fontSize={11} tickFormatter={(v) => formatNumber(v)} />
                  <Tooltip content={<TTip />} />
                  <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                    {catData.map((e, i) => <Cell key={i} fill={e.fill} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="card">
              <div className="card-head"><span className="card-title">{isNe ? '📡 स्रोत प्रदर्शन' : '📡 Source Performance'}</span></div>
              <div style={{ overflowY: 'auto', maxHeight: 240 }}>
                {srcData.map((s, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                    <div style={{ fontSize: '0.75rem', color: '#94a3b8', width: 130, flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {localizeSourceName(s.name, effectiveLang)}
                    </div>
                    <div style={{ flex: 1, height: 6, background: '#1e2a3a', borderRadius: 3, overflow: 'hidden' }}>
                      <div style={{
                        width: `${(s.value / Math.max(...srcData.map((x) => x.value))) * 100}%`,
                        height: '100%', background: 'linear-gradient(90deg,#3b82f6,#10b981)',
                        borderRadius: 3, transition: 'width 1s',
                      }} />
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-1)', fontWeight: 700, width: 28, textAlign: 'right' }}>
                      {formatNumber(s.value)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-head"><span className="card-title">{isNe ? '📶 स्रोत ड्यासबोर्ड' : '📶 Source Dashboard'}</span></div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))', gap: 10 }}>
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
                <div className="stat-card" style={{ borderTopColor: '#f59e0b' }}>
                  <div className="stat-icon">⏳</div>
                  <div className="stat-val">{formatNumber(sourceMetrics.pending)}</div>
                  <div className="stat-lbl">{isNe ? 'प्रतीक्षारत' : 'Pending'}</div>
                </div>
                <div className="stat-card" style={{ borderTopColor: '#0ea5e9' }}>
                  <div className="stat-icon">📘</div>
                  <div className="stat-val">{formatNumber(sourceMetrics.facebookLinked)}</div>
                  <div className="stat-lbl">{isNe ? 'फेसबुक आबद्ध' : 'Facebook-Linked'}</div>
                </div>
                <div className="stat-card" style={{ borderTopColor: '#7c3aed' }}>
                  <div className="stat-icon">▶️</div>
                  <div className="stat-val">{formatNumber(sourceMetrics.youtubeFeeds)}</div>
                  <div className="stat-lbl">{isNe ? 'युट्युब फिड' : 'YouTube Feeds'}</div>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-head"><span className="card-title">{isNe ? '🧩 प्रदेश स्रोत कवरेज' : '🧩 Province Source Coverage'}</span></div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {sourceMetrics.provinceRows.map((p) => (
                  <div
                    key={p.name}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px',
                      background: 'var(--bg-raised)', borderRadius: 8, border: '1px solid var(--border)',
                    }}
                  >
                    <div style={{ width: 10, height: 10, borderRadius: 3, background: p.color }} />
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-2)', fontWeight: 600 }}>
                      {localizeProvince(p.name, effectiveLang)}
                    </div>
                    <div style={{ marginLeft: 'auto', fontWeight: 800, color: 'var(--text-3)' }}>{formatNumber(p.count)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <span className="card-title">{isNe ? '📰 पछिल्ला लेखहरू' : '📰 Latest Articles'}</span>
              <span className="card-sub">{formatNumber(articles.length)} {isNe ? 'संकलित' : 'fetched'}</span>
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
                  {articles.slice(0, 20).map((raw, i) => {
                    const a = localizeArticle(raw);
                    const rawCat = a._rawCategory || raw.category;
                    return (
                      <tr key={i}>
                        <td style={{ maxWidth: 300 }}>
                          <a href={a.link || '#'} target="_blank" rel="noopener noreferrer">
                            {a.title.length > 65 ? `${a.title.slice(0, 65)}…` : a.title}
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
          <div className="card-head"><span className="card-title">{isNe ? '📋 नीति अनुगमन' : '📋 Policy Tracker'}</span></div>
          <table className="tbl">
            <thead>
              <tr>
                <th>{isNe ? 'नीति' : 'Policy'}</th>
                <th>{isNe ? 'मन्त्रालय' : 'Ministry'}</th>
                <th>{isNe ? 'अवस्था' : 'Status'}</th>
                <th>{isNe ? 'प्रगति' : 'Progress'}</th>
              </tr>
            </thead>
            <tbody>
              {activePolicies.map((p, i) => (
                <tr key={i}>
                  <td style={{ fontWeight: 600 }}>{p.title}</td>
                  <td className="muted small">{p.ministry}</td>
                  <td>
                    <span className={`badge ${p.status === 'implementing' || p.status === 'approved' ? 'badge-green' : p.status === 'announced' ? 'badge-blue' : 'badge-amber'}`}>
                      {isNe ? (POLICY_STATUS_NE[p.status] || p.status) : p.status}
                    </span>
                  </td>
                  <td style={{ minWidth: 160 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div className="prog-bar" style={{ flex: 1 }}>
                        <div className="prog-fill" style={{ width: `${p.progress}%` }} />
                      </div>
                      <span className="smaller mono dim">{formatNumber(p.progress)}%</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'officials' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <div className="card-head"><span className="card-title">{isNe ? '🏛️ मन्त्रिपरिषद् सदस्यहरू' : '🏛️ Cabinet Ministers'}</span></div>
            <table className="tbl">
              <thead>
                <tr>
                  <th>{isNe ? 'पदाधिकारी' : 'Official'}</th>
                  <th>{isNe ? 'जिम्मेवारी' : 'Role'}</th>
                  <th>{isNe ? 'अङ्क' : 'Score'}</th>
                  <th>{isNe ? 'प्रवृत्ति' : 'Trend'}</th>
                  <th>{isNe ? 'निर्णय' : 'Decisions'}</th>
                </tr>
              </thead>
              <tbody>
                {OFFICIALS.filter((o) => o.type === 'Cabinet').map((o, i) => {
                  const neOff = isNe ? OFFICIALS_NE[o.name] : null;
                  return (
                    <tr key={i}>
                      <td style={{ fontWeight: 700 }}>{neOff?.name || o.name}</td>
                      <td className="muted small">{neOff?.role || o.role}</td>
                      <td>
                        <span style={{
                          fontWeight: 800, fontFamily: 'var(--mono)',
                          color: o.score >= 80 ? '#10b981' : o.score >= 65 ? '#f59e0b' : '#ef4444',
                        }}>
                          {formatNumber(o.score)}/{formatNumber(100)}
                        </span>
                      </td>
                      <td>
                        <span style={{
                          fontWeight: 700, fontSize: '0.78rem',
                          color: o.trend.startsWith('+') ? '#10b981' : o.trend.startsWith('-') ? '#ef4444' : 'var(--text-3)',
                        }}>
                          {o.trend.startsWith('+') ? '↑' : o.trend.startsWith('-') ? '↓' : '→'} {formatNumber(o.trend)}
                        </span>
                      </td>
                      <td className="muted small">{formatNumber(o.decisions)} {isNe ? 'निर्णय' : 'decisions'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="card">
            <div className="card-head"><span className="card-title">{isNe ? '⚖️ संवैधानिक तथा राष्ट्र प्रमुखहरू' : '⚖️ Constitutional & State Heads'}</span></div>
            <table className="tbl">
              <thead>
                <tr>
                  <th>{isNe ? 'पदाधिकारी' : 'Official'}</th>
                  <th>{isNe ? 'जिम्मेवारी' : 'Role'}</th>
                  <th>{isNe ? 'अङ्क' : 'Score'}</th>
                  <th>{isNe ? 'प्रवृत्ति' : 'Trend'}</th>
                  <th>{isNe ? 'निर्णय' : 'Decisions'}</th>
                </tr>
              </thead>
              <tbody>
                {OFFICIALS.filter((o) => o.type !== 'Cabinet').map((o, i) => {
                  const neOff = isNe ? OFFICIALS_NE[o.name] : null;
                  return (
                    <tr key={i}>
                      <td style={{ fontWeight: 700 }}>{neOff?.name || o.name}</td>
                      <td className="muted small">{neOff?.role || o.role}</td>
                      <td>
                        <span style={{
                          fontWeight: 800, fontFamily: 'var(--mono)',
                          color: o.score >= 80 ? '#10b981' : o.score >= 65 ? '#f59e0b' : '#ef4444',
                        }}>
                          {formatNumber(o.score)}/{formatNumber(100)}
                        </span>
                      </td>
                      <td>
                        <span style={{
                          fontWeight: 700, fontSize: '0.78rem',
                          color: o.trend.startsWith('+') ? '#10b981' : o.trend.startsWith('-') ? '#ef4444' : 'var(--text-3)',
                        }}>
                          {o.trend.startsWith('+') ? '↑' : o.trend.startsWith('-') ? '↓' : '→'} {formatNumber(o.trend)}
                        </span>
                      </td>
                      <td className="muted small">{formatNumber(o.decisions)} {isNe ? 'निर्णय' : 'decisions'}</td>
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
          <div className="card-head">
            <span className="card-title">
              {isNe ? `📡 सबै समाचार स्रोतहरू (${formatNumber(RSS_FEEDS.length)} कुल)` : `📡 All Feed Sources (${RSS_FEEDS.length} total)`}
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              {[
                { l: isNe ? 'मिडिया' : 'Media', c: '#1a6aff' },
                { l: isNe ? 'सरकारी' : 'Govt', c: '#DC143C' },
                { l: isNe ? 'अन्तर्राष्ट्रिय' : 'Intl', c: '#7c3aed' },
              ].map((pill, i) => (
                <span key={i} style={{ fontSize: '0.65rem', fontWeight: 700, padding: '2px 8px', borderRadius: 10, background: `${pill.c}12`, color: pill.c, border: `1px solid ${pill.c}30` }}>
                  {pill.l}
                </span>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
            {Object.entries(sourceMetrics.byType).map(([type, count]) => (
              <div
                key={type}
                style={{
                  padding: '6px 10px', borderRadius: 10,
                  background: `${activeFeedTypes[type]?.color || '#64748b'}15`,
                  border: `1px solid ${activeFeedTypes[type]?.color || '#64748b'}30`,
                  fontSize: '0.68rem', fontWeight: 700, color: activeFeedTypes[type]?.color || '#64748b',
                }}
              >
                {activeFeedTypes[type]?.icon || '📰'} {activeFeedTypes[type]?.label || type}: {formatNumber(count)}
              </div>
            ))}
            <div style={{ marginLeft: 'auto', fontSize: '0.7rem', color: 'var(--text-4)' }}>
              {isNe ? `फेसबुक आबद्ध: ${formatNumber(sourceMetrics.facebookLinked)}` : `Facebook-linked: ${sourceMetrics.facebookLinked}`}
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
                  <th>{isNe ? 'सामाजिक' : 'Social'}</th>
                  <th>{isNe ? 'प्रदेश' : 'Province'}</th>
                </tr>
              </thead>
              <tbody>
                {RSS_FEEDS.map((f, i) => {
                  const s = feedStatus[f.id];
                  const count = articles.filter((a) => a.source === f.name).length;
                  const typeColors = { media: '#1a6aff', govt: '#DC143C', intl: '#7c3aed', regional: '#d97706', tv: '#ef4444' };
                  const typeIcons = { media: '📰', govt: '🏛️', intl: '🌐', regional: '📍', tv: '📺' };
                  return (
                    <tr key={i}>
                      <td className="muted smaller mono">{formatNumber(i + 1)}</td>
                      <td style={{ fontWeight: 600, maxWidth: 200 }}>{localizeSourceName(f.name, effectiveLang)}</td>
                      <td>
                        <span style={{
                          fontSize: '0.62rem', fontWeight: 700, padding: '2px 7px', borderRadius: 8,
                          background: `${typeColors[f.type] || '#666'}15`,
                          color: typeColors[f.type] || '#666',
                          border: `1px solid ${typeColors[f.type] || '#666'}30`,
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
                        <span style={{ fontWeight: 700, color: count > 0 ? '#059669' : '#9ca3af' }}>{formatNumber(count)}</span>
                      </td>
                      <td className="muted small">{f.fb ? (isNe ? 'फेसबुक' : 'Facebook') : '—'}</td>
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
