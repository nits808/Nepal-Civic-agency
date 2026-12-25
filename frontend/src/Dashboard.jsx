import React, { useMemo, useState } from 'react';
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { CAT_COLORS, CAT_ICONS, PROVINCES, resolveArticleImage, isSourceVerified, articleLocation } from './data.js';
import { useModal } from './ModalContext.jsx';
import { SkeletonFeedItem } from './UIComponents.jsx';
import { useLanguage } from './context/LanguageContext.jsx';
import {
  localizeCategory,
  localizeProvince,
  localizeSourceInitials,
  localizeSourceName,
} from './i18n/translator.js';
import { isInternationalArticle } from './utils/articleFilters.js';

function readTime(text) {
  const words = (text || '').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}

export function StatCard({ icon, value, label, sub, color }) {
  return (
    <div className="stat-card" style={color ? { borderTop: `2px solid ${color}` } : {}}>
      <div className="stat-icon">{icon}</div>
      <div className="stat-val" style={color ? { color } : {}}>{value}</div>
      <div className="stat-lbl">{label}</div>
      {sub && <div className="stat-chg">{sub}</div>}
    </div>
  );
}

export function FeedItem({ article, compact = false }) {
  const { effectiveLang, isNe, localizeArticle, formatNumber, t } = useLanguage();
  const locArt = localizeArticle(article);
  const c = locArt._rawCategory || locArt.category || 'politics';
  const clr = CAT_COLORS[c] || '#6b7280';
  const summary = (locArt.description || '').trim();
  const loc = articleLocation(locArt, effectiveLang);
  const { openModal } = useModal();
  const img = resolveArticleImage(article);
  const mins = readTime(article.description || summary);

  const dateVal = article.date ? new Date(article.date).getTime() : Date.now();
  const ageMin = Math.floor((Date.now() - dateVal) / 60000);
  const urgentKw = /killed|arrest|earthquake|flood|crash|fire|protest|storm|dead|attack|shooting|explosion|भूकम्प|बाढी|पहिरो|मृत्यु|पक्राउ/i;
  const combinedText = (article.title || '') + ' ' + (article.description || '');
  const isBreaking = ageMin < 90 && urgentKw.test(combinedText);

  const hasImg = Boolean(img && img.url);
  const rawSource = locArt._rawSource || article.source;
  const verified = isSourceVerified(rawSource);
  const initials = localizeSourceInitials(rawSource, effectiveLang);
  const catLabel = localizeCategory(c, effectiveLang);

  if (compact) {
    return (
      <a
        className={`feed-compact cat-${c}`}
        href={article.link || '#'}
        onClick={(e) => { e.preventDefault(); openModal({ ...article, imageUrl: img.url }); }}
      >
        <div className="feed-compact-accent" style={{ background: clr }} />
        <div className="feed-compact-body">
          <div className="feed-compact-meta">
            <span className="feed-src-badge" style={{ background: `${clr}20`, color: clr }}>
              {initials}
              {verified && <span className="verified-tick" title={t('verifiedSource')}> &#10003;</span>}
            </span>
            {isBreaking && <span className="breaking-pill">{isNe ? 'तत्काल' : 'BREAKING'}</span>}
            <span className="feed-ct">{locArt.timeAgo}</span>
            <span className="feed-readtime"> | {formatNumber(mins)}{isNe ? ' मिनेट' : 'm'}</span>
          </div>
          <div className="feed-compact-title">{locArt.title || (isNe ? 'शीर्षक नभएको लेख' : 'Untitled Article')}</div>
        </div>
        {hasImg && (
          <div
            className="feed-compact-thumb"
            style={{ backgroundImage: `url(${img.url})` }}
          />
        )}
      </a>
    );
  }

  return (
    <a
      className={`feed-item cat-${c}`}
      href={article.link || '#'}
      onClick={(e) => { e.preventDefault(); openModal({ ...article, imageUrl: img.url }); }}
      target="_blank"
      rel="noopener noreferrer"
    >
      <div className="feed-accent" style={{ background: clr }} />

      <div className="feed-body">
        <div className="feed-top-row">
          <span className="feed-src-badge" style={{ background: `${clr}20`, color: clr }}>
            {initials}
          </span>
          <span className="feed-source-name">
            {locArt.source}
            {verified && <span className="verified-tick" title={t('verifiedSource')}> &#10003;</span>}
          </span>
          {isBreaking && <span className="breaking-pill">{isNe ? '🔴 तत्काल' : '🔴 BREAKING'}</span>}
          <span className="feed-time-right">{locArt.timeAgo}</span>
        </div>

        <div className="feed-title">{locArt.title}</div>

        {summary && (
          <div className="mini-summary">
            {summary.slice(0, 160)}{summary.length > 160 ? '...' : ''}
          </div>
        )}

        <div className="feed-footer-row">
          <span className="feed-loc-pin">📍 {loc}</span>
          <span className="feed-readtime">⏱ {formatNumber(mins)} {isNe ? 'मिनेट पठन' : 'min read'}</span>
        </div>
      </div>

      <div className="feed-thumb" style={{ backgroundImage: `url(${img.url || '/images/default-fallback.svg'})` }}>
        <div className="feed-img-cat-badge" style={{ background: clr }}>
          {CAT_ICONS[c]} {catLabel}
        </div>
        <div className="feed-thumb-overlay" />
      </div>
    </a>
  );
}

function TTip({ active, payload }) {
  const { isNe, formatNumber } = useLanguage();
  if (!active || !payload?.length) return null;
  const p = payload[0];
  const label = p.payload?.displayName || p.name || p.payload?.name;
  return (
    <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px', fontSize: 12, boxShadow: 'var(--shadow-md)' }}>
      <div style={{ color: 'var(--text-1)', fontWeight: 700 }}>{label}</div>
      <div style={{ color: 'var(--text-3)' }}>{formatNumber(p.value)} {isNe ? 'लेख' : 'articles'}</div>
    </div>
  );
}

function OverviewTab({ articles, loading, stats, totalArticlesCount, hasRealArchive }) {
  const { effectiveLang, isNe, formatNumber } = useLanguage();

  const catChartData = useMemo(
    () => stats.catData.map((d) => {
      const label = localizeCategory(d.name, effectiveLang);
      return {
        ...d,
        rawName: d.name,
        name: label,
        displayName: label,
      };
    }),
    [stats.catData, effectiveLang]
  );

  const provChartData = useMemo(
    () => stats.provData.map((d) => {
      const label = localizeProvince(d.rawName || d.name, effectiveLang, { short: true });
      return {
        ...d,
        name: label,
        displayName: label,
      };
    }),
    [stats.provData, effectiveLang]
  );

  return (
    <>
      <div className="grid-2 mb-4">
        <div className="card">
          <div className="card-head">
            <span className="card-title">{isNe ? '📊 वर्गअनुसार समाचार विवरण' : '📊 Category Breakdown'}</span>
            <span className="card-sub">
              {formatNumber(totalArticlesCount)} {isNe ? (hasRealArchive ? 'सङ्ग्रहित लेख' : 'लेख') : (hasRealArchive ? 'archived' : 'articles')}
            </span>
          </div>
          {loading ? <div className="skel" style={{ height: 220 }} /> : (
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie
                  data={catChartData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={85}
                  paddingAngle={3}
                >
                  {catChartData.map((e, i) => <Cell key={i} fill={e.color} stroke="transparent" />)}
                </Pie>
                <Tooltip content={<TTip />} />
                <Legend
                  iconType="circle"
                  iconSize={9}
                  formatter={(v, entry) => (
                    <span style={{ color: 'var(--text-2)', fontSize: 11 }}>
                      {entry?.payload?.displayName || localizeCategory(v, effectiveLang)}
                    </span>
                  )}
                />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <span className="card-title">{isNe ? '🗺️ प्रदेशअनुसार समाचार कवरेज' : '🗺️ Coverage by Province'}</span>
            <span className="card-sub">{isNe ? `${formatNumber(7)} प्रदेश` : '7 provinces'}</span>
          </div>
          {loading ? <div className="skel" style={{ height: 220 }} /> : (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={provChartData} margin={{ left: -16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(99,120,150,0.15)" />
                <XAxis
                  dataKey="name"
                  stroke="#64748b"
                  fontSize={10}
                  tickFormatter={(v) => localizeProvince(v, effectiveLang, { short: true })}
                />
                <YAxis stroke="#64748b" fontSize={11} tickFormatter={(v) => formatNumber(v)} />
                <Tooltip content={<TTip />} />
                <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                  {provChartData.map((e, i) => <Cell key={i} fill={e.fill} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="card mb-4">
        <div className="card-head">
          <span className="card-title">{isNe ? '📡 स्रोत प्रदर्शन' : '📡 Source Performance'}</span>
          <span className="card-sub">
            {formatNumber(Object.keys(stats.bySrc).length)}{' '}
            {hasRealArchive
              ? (isNe ? `सक्रिय स्रोत (पछिल्ला ${formatNumber(articles.length)})` : `active sources (latest ${articles.length.toLocaleString()})`)
              : (isNe ? 'सक्रिय स्रोत' : 'active sources')}
          </span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {Object.entries(stats.bySrc).sort((a, b) => b[1] - a[1]).map(([src, count], i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-2)', width: 140, flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {localizeSourceName(src, effectiveLang)}
              </div>
              <div style={{ flex: 1, height: 7, background: 'var(--bg-raised)', borderRadius: 4, overflow: 'hidden' }}>
                <div style={{
                  width: `${(count / Math.max(...Object.values(stats.bySrc))) * 100}%`,
                  height: '100%',
                  background: 'linear-gradient(90deg,#3b82f6,#10b981)',
                  borderRadius: 4,
                  transition: 'width 1.2s',
                }} />
              </div>
              <span style={{ fontSize: '0.72rem', color: 'var(--text-1)', fontWeight: 700, minWidth: 36, textAlign: 'right' }}>
                {formatNumber(count)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function CategoryNewsTab({ articles, loading, category, search, setSearch }) {
  const { effectiveLang, isNe, formatNumber, localizeArticle, t } = useLanguage();
  const [viewMode, setViewMode] = useState('feature');
  const [selectedSource, setSelectedSource] = useState('all');

  const catArticles = useMemo(() => {
    if (category === 'provincial') return articles.filter((a) => a.province && a.province !== 'National' && a.province !== 'International');
    if (category === 'all') return articles;
    return articles.filter((a) => a.category === category);
  }, [articles, category]);

  const sourceCounts = useMemo(() => {
    const m = {};
    catArticles.forEach((a) => {
      if (a.source) m[a.source] = (m[a.source] || 0) + 1;
    });
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [catArticles]);

  const filtered = useMemo(() => {
    let r = catArticles;
    if (selectedSource !== 'all') {
      r = r.filter((a) => a.source === selectedSource);
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      r = r.filter((a) => {
        const loc = localizeArticle(a);
        return (
          (a.title || '').toLowerCase().includes(q) ||
          (a.description || '').toLowerCase().includes(q) ||
          (a.source || '').toLowerCase().includes(q) ||
          (loc.title || '').toLowerCase().includes(q) ||
          (loc.description || '').toLowerCase().includes(q) ||
          (loc.source || '').toLowerCase().includes(q)
        );
      });
    }
    return r;
  }, [catArticles, selectedSource, search, localizeArticle]);

  const catColor = category === 'provincial' ? '#f59e0b' : (CAT_COLORS[category] || '#1a6aff');
  const catIcon = category === 'provincial' ? '📍' : (CAT_ICONS[category] || '📄');
  const catHeading = category === 'all'
    ? (isNe ? 'सम्पूर्ण नेपाल समाचार' : 'All Nepal News')
    : category === 'provincial'
      ? (isNe ? 'प्रादेशिक तथा स्थानीय समाचार' : 'Provincial & Local News')
      : localizeCategory(category, effectiveLang);

  const topProvince = useMemo(() => {
    const m = {};
    catArticles.forEach((a) => { m[a.province] = (m[a.province] || 0) + 1; });
    return Object.entries(m).sort((a, b) => b[1] - a[1])[0];
  }, [catArticles]);

  const topSource = useMemo(() => {
    const m = {};
    catArticles.forEach((a) => { m[a.source] = (m[a.source] || 0) + 1; });
    return Object.entries(m).sort((a, b) => b[1] - a[1])[0];
  }, [catArticles]);

  const latestRaw = catArticles.length ? catArticles.reduce((best, a) => {
    const tMs = new Date(a.date || 0).getTime();
    const btMs = new Date(best.date || 0).getTime();
    return tMs > btMs ? a : best;
  }, catArticles[0]) : null;
  const latest = latestRaw ? localizeArticle(latestRaw) : null;

  return (
    <>
      {!loading && catArticles.length > 0 && (
        <div className="card mb-4" style={{ borderTop: `3px solid ${catColor}`, background: `linear-gradient(135deg,${catColor}0a 0%,var(--bg-surface) 100%)` }}>
          <div className="card-head" style={{ flexWrap: 'wrap', gap: 8 }}>
            <span className="card-title">
              {catIcon} {catHeading} — {isNe ? 'सारांश' : 'Summary'}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '3px 10px', borderRadius: 12, background: `${catColor}15`, color: catColor, border: `1px solid ${catColor}30` }}>
                {formatNumber(catArticles.length)} {isNe ? 'लेख' : 'articles'}
              </span>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(180px,1fr))', gap: 12 }}>
            <div style={{ padding: '10px 14px', background: 'var(--bg-raised)', borderRadius: 8, borderLeft: `3px solid ${catColor}` }}>
              <div style={{ fontSize: '0.65rem', color: 'var(--text-4)', fontWeight: 600, marginBottom: 4 }}>
                {isNe ? 'जम्मा लेख' : 'TOTAL ARTICLES'}
              </div>
              <div style={{ fontSize: '1.4rem', fontWeight: 900, color: catColor }}>{formatNumber(catArticles.length)}</div>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-3)' }}>
                {isNe
                  ? `${formatNumber([...new Set(catArticles.map((a) => a.source))].length)} स्रोतबाट`
                  : `From ${[...new Set(catArticles.map((a) => a.source))].length} sources`}
              </div>
            </div>
            {topProvince && (
              <div style={{ padding: '10px 14px', background: 'var(--bg-raised)', borderRadius: 8, borderLeft: '3px solid #1a6aff' }}>
                <div style={{ fontSize: '0.65rem', color: 'var(--text-4)', fontWeight: 600, marginBottom: 4 }}>
                  {isNe ? 'प्रमुख प्रदेश' : 'TOP PROVINCE'}
                </div>
                <div style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--text-1)' }}>
                  📍 {localizeProvince(topProvince[0], effectiveLang)}
                </div>
                <div style={{ fontSize: '0.68rem', color: 'var(--text-3)' }}>
                  {formatNumber(topProvince[1])} {isNe ? 'लेख' : 'articles'}
                </div>
              </div>
            )}
            {topSource && (
              <div style={{ padding: '10px 14px', background: 'var(--bg-raised)', borderRadius: 8, borderLeft: '3px solid #7c3aed' }}>
                <div style={{ fontSize: '0.65rem', color: 'var(--text-4)', fontWeight: 600, marginBottom: 4 }}>
                  {isNe ? 'प्रमुख स्रोत' : 'TOP SOURCE'}
                </div>
                <div style={{ fontSize: '0.85rem', fontWeight: 800, color: 'var(--text-1)' }}>
                  📰 {localizeSourceName(topSource[0], effectiveLang)}
                </div>
                <div style={{ fontSize: '0.68rem', color: 'var(--text-3)' }}>
                  {formatNumber(topSource[1])} {isNe ? 'लेख' : 'articles'}
                </div>
              </div>
            )}
            {latest?.title && (
              <div style={{ padding: '10px 14px', background: 'var(--bg-raised)', borderRadius: 8, borderLeft: '3px solid #059669' }}>
                <div style={{ fontSize: '0.65rem', color: 'var(--text-4)', fontWeight: 600, marginBottom: 4 }}>
                  {isNe ? 'पछिल्लो ताजा' : 'LATEST'}
                </div>
                <div style={{ fontSize: '0.72rem', fontWeight: 600, color: 'var(--text-1)', lineHeight: 1.4 }}>
                  {latest.title.slice(0, 60)}{latest.title.length > 60 ? '...' : ''}
                </div>
                <div style={{ fontSize: '0.65rem', color: 'var(--text-4)', marginTop: 3 }}>{latest.timeAgo}</div>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-head">
          <span className="card-title">
            {catIcon} {category === 'all' ? t('nav.dashboard') : catHeading}
            <span style={{
              marginLeft: 8, fontSize: '0.7rem', padding: '2px 8px', borderRadius: 12,
              background: `${catColor}15`, color: catColor, border: `1px solid ${catColor}30`, fontWeight: 700,
            }}>
              {formatNumber(filtered.length)} {isNe ? 'लेख' : 'articles'}
            </span>
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="card-sub">
              {loading
                ? (isNe ? '⏳ तानिँदैछ…' : '⏳ Fetching...')
                : `${formatNumber(catArticles.length)} ${isNe ? 'कुल' : 'total'}`}
            </span>
            <div className="view-toggle" role="group" aria-label={isNe ? 'प्रदर्शन ढाँचा' : 'View layout switch'}>
              <button
                className={`view-toggle-btn${viewMode === 'feature' ? ' active' : ''}`}
                onClick={() => setViewMode('feature')}
                title={isNe ? 'तस्बिर र सारांशसहित कार्ड' : 'Feature cards - image + summary'}
              >
                <span className="view-toggle-icon">⊞</span> {isNe ? 'ग्रिड' : 'Grid'}
              </button>
              <button
                className={`view-toggle-btn${viewMode === 'compact' ? ' active' : ''}`}
                onClick={() => setViewMode('compact')}
                title={isNe ? 'सघन सूची' : 'Compact list - high density'}
              >
                <span className="view-toggle-icon">☰</span> {isNe ? 'सूची' : 'List'}
              </button>
            </div>
          </div>
        </div>

        <input
          className="search-input"
          placeholder={isNe ? `🔍 ${catHeading} भित्र खोज्नुहोस्…` : `🔍 Search ${category === 'all' ? 'all news' : `${category} news`}... (or search by outlet e.g. TechPana)`}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        {sourceCounts.length > 1 && (
          <div style={{
            display: 'flex', gap: 6, overflowX: 'auto', padding: '8px 0 10px',
            scrollbarWidth: 'none', borderBottom: '1px solid var(--border)', marginBottom: 10,
          }}>
            <button
              onClick={() => setSelectedSource('all')}
              style={{
                padding: '4px 10px', borderRadius: 14, fontSize: '0.72rem', fontWeight: 700,
                border: selectedSource === 'all' ? `1px solid ${catColor}` : '1px solid var(--border)',
                background: selectedSource === 'all' ? catColor : 'var(--bg-raised)',
                color: selectedSource === 'all' ? '#ffffff' : 'var(--text-2)',
                cursor: 'pointer', whiteSpace: 'nowrap', transition: 'all 0.12s',
              }}
            >
              {isNe ? `सबै स्रोत (${formatNumber(catArticles.length)})` : `All Sources (${catArticles.length})`}
            </button>
            {sourceCounts.map(([src, count]) => (
              <button
                key={src}
                onClick={() => setSelectedSource(selectedSource === src ? 'all' : src)}
                style={{
                  padding: '4px 10px', borderRadius: 14, fontSize: '0.72rem', fontWeight: 600,
                  border: selectedSource === src ? `1px solid ${catColor}` : '1px solid var(--border)',
                  background: selectedSource === src ? `${catColor}20` : 'var(--bg-raised)',
                  color: selectedSource === src ? catColor : 'var(--text-3)',
                  cursor: 'pointer', whiteSpace: 'nowrap', transition: 'all 0.12s',
                }}
              >
                {localizeSourceName(src, effectiveLang)} <span style={{ opacity: 0.7, fontSize: '0.65rem' }}>({formatNumber(count)})</span>
              </button>
            ))}
          </div>
        )}

        <div
          className={`feed${viewMode === 'compact' ? ' feed-compact-list' : ''}`}
          style={{ maxHeight: viewMode === 'compact' ? 700 : 580 }}
        >
          {loading
            ? Array.from({ length: 6 }).map((_, i) => <SkeletonFeedItem key={i} />)
            : filtered.length === 0
              ? (
                <div style={{ textAlign: 'center', padding: '50px 20px' }}>
                  <div style={{ fontSize: '2.5rem', marginBottom: 10 }}>{catIcon}</div>
                  <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-2)', marginBottom: 6 }}>
                    {isNe ? 'कुनै लेख भेटिएन' : (category === 'all' ? 'No articles found' : `No ${category} articles found`)}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-4)', lineHeight: 1.7 }}>
                    {search
                      ? (isNe ? `"${search}" का लागि नतिजा भेटिएन — फरक शब्द प्रयास गर्नुहोस्` : `No results for "${search}" - try different keywords`)
                      : articles.length === 0
                        ? (isNe ? 'फिड लोड हुँदैछ। माथिबाट ताजा गर्नुहोस् थिच्नुहोस्।' : 'Feeds are loading. Click 🔄 Refresh in the topbar.')
                        : (isNe ? `लोड भएका ${formatNumber(articles.length)} लेखमध्ये यस वर्गमा सामग्री भेटिएन।` : `None of the ${articles.length} loaded articles matched this category. Try the "All News" tab.`)}
                  </div>
                </div>
              )
              : filtered.map((a) => <FeedItem key={a.id} article={a} compact={viewMode === 'compact'} />)}
        </div>
      </div>
    </>
  );
}

const TAB_IDS = [
  { id: 'overview', icon: '📊' },
  { id: 'all', icon: '📰' },
  { id: 'provincial', icon: '📍' },
  { id: 'international', icon: '🌎' },
  { id: 'politics', icon: '🏛️' },
  { id: 'economy', icon: '💰' },
  { id: 'technology', icon: '💻' },
  { id: 'disaster', icon: '🚨' },
  { id: 'health', icon: '🏥' },
  { id: 'infrastructure', icon: '🏗️' },
  { id: 'education', icon: '🎓' },
  { id: 'sports', icon: '⚽' },
  { id: 'tourism', icon: '✈️' },
  { id: 'environment', icon: '🌍' },
  { id: 'law', icon: '⚖️' },
];

export function Dashboard({ articles = [], archiveStats = null, loading, lastUpdated, refetch }) {
  const { effectiveLang, isNe, formatNumber, formatTime, localizeArticle, t } = useLanguage();
  const [activeTab, setActiveTab] = useState('overview');
  const [search, setSearch] = useState('');
  const [dismissed, setDismissed] = useState(false);

  const hasRealArchive = Boolean(archiveStats?.total > 0);
  const totalArticlesCount = hasRealArchive ? archiveStats.total : articles.length;

  const stats = useMemo(() => {
    const byCatLive = {}, byProvLive = {}, bySrc = {};
    articles.forEach((a) => {
      byCatLive[a.category] = (byCatLive[a.category] || 0) + 1;
      byProvLive[a.province] = (byProvLive[a.province] || 0) + 1;
      bySrc[a.source] = (bySrc[a.source] || 0) + 1;
    });
    const byCat = hasRealArchive && archiveStats.byCategory ? archiveStats.byCategory : byCatLive;
    const byProv = hasRealArchive && archiveStats.byProvince ? archiveStats.byProvince : byProvLive;
    const catData = Object.entries(byCat)
      .map(([name, value]) => ({ name, value, color: CAT_COLORS[name] || '#64748b' }))
      .sort((a, b) => b.value - a.value);
    const provData = PROVINCES.map((p) => ({
      name: p.name.replace('Province No. ', 'P'),
      rawName: p.name,
      value: byProv[p.name] || 0,
      fill: p.color,
    }));
    const provincialCount = Object.entries(byProv)
      .filter(([k]) => k && k !== 'National' && k !== 'International')
      .reduce((sum, [, v]) => sum + Number(v || 0), 0);
    return { byCat, byProv, bySrc, catData, provData, provincialCount };
  }, [articles, archiveStats, hasRealArchive]);

  const disasterArticles = articles.filter((a) => a.category === 'disaster' && !isInternationalArticle(a));
  const topDisaster = disasterArticles[0] ? localizeArticle(disasterArticles[0]) : null;

  const handleTab = (id) => { setActiveTab(id); setSearch(''); };

  return (
    <div className="page">
      {!dismissed && topDisaster && (
        <div className="alert-strip">
          <span className="a-icon">🚨</span>
          <span className="a-text">{topDisaster.title}</span>
          <span className="a-time">{topDisaster.timeAgo}</span>
          <button className="a-close" onClick={() => setDismissed(true)}>✕</button>
        </div>
      )}

      <div className="stats-row">
        <StatCard
          icon="📰"
          value={loading ? '…' : formatNumber(totalArticlesCount)}
          label={isNe ? 'कुल लेखहरू' : 'Total Articles'}
          sub={hasRealArchive
            ? (isNe ? `पूर्ण सङ्ग्रह · ${formatNumber(articles.length)} प्रत्यक्ष` : `Full archive · ${articles.length.toLocaleString()} live`)
            : (isNe ? 'प्रत्यक्ष फिड' : 'Live feeds')}
        />
        <StatCard
          icon="🚨"
          value={loading ? '…' : formatNumber(stats.byCat.disaster || 0)}
          label={localizeCategory('disaster', effectiveLang)}
          sub={hasRealArchive ? (isNe ? 'कुल सङ्ग्रह' : 'Archive total') : (isNe ? 'स्वचालित पहिचान' : 'Auto-detected')}
          color="#ef4444"
        />
        <StatCard
          icon="🏛️"
          value={loading ? '…' : formatNumber(stats.byCat.politics || 0)}
          label={localizeCategory('politics', effectiveLang)}
          sub={hasRealArchive ? (isNe ? 'कुल सङ्ग्रह' : 'Archive total') : (isNe ? 'निगरानीमा' : 'Tracked')}
          color="#3b82f6"
        />
        <StatCard
          icon="💰"
          value={loading ? '…' : formatNumber(stats.byCat.economy || 0)}
          label={localizeCategory('economy', effectiveLang)}
          sub={hasRealArchive ? (isNe ? 'कुल सङ्ग्रह' : 'Archive total') : (isNe ? 'विश्लेषित' : 'Analyzed')}
          color="#f59e0b"
        />
        <StatCard
          icon="🏥"
          value={loading ? '…' : formatNumber(stats.byCat.health || 0)}
          label={localizeCategory('health', effectiveLang)}
          sub={hasRealArchive ? (isNe ? 'कुल सङ्ग्रह' : 'Archive total') : (isNe ? 'अनुगमन' : 'Monitored')}
          color="#ec4899"
        />
        <StatCard
          icon="🏗️"
          value={loading ? '…' : formatNumber(stats.byCat.infrastructure || 0)}
          label={localizeCategory('infrastructure', effectiveLang)}
          sub={hasRealArchive ? (isNe ? 'कुल सङ्ग्रह' : 'Archive total') : (isNe ? 'निगरानीमा' : 'Tracked')}
          color="#8b5cf6"
        />
      </div>

      <nav className="dash-tabs-bar" aria-label={isNe ? 'ड्यासबोर्ड वर्गहरू' : 'Dashboard categories'}>
        {TAB_IDS.map((tabItem) => {
          const count = tabItem.id === 'overview'
            ? null
            : tabItem.id === 'all'
              ? totalArticlesCount
              : tabItem.id === 'provincial'
                ? stats.provincialCount
                : (stats.byCat[tabItem.id] || 0);
          const isActive = activeTab === tabItem.id;
          const tColor = tabItem.id === 'provincial' ? '#f59e0b' : (CAT_COLORS[tabItem.id] || 'var(--royal)');
          const label = localizeCategory(tabItem.id, effectiveLang);
          return (
            <button
              key={tabItem.id}
              type="button"
              className={`dash-tab-pill${isActive ? ' active' : ''}`}
              style={{ '--tab-clr': tColor }}
              onClick={() => handleTab(tabItem.id)}
            >
              <span className="dash-tab-dot" aria-hidden="true" />
              <span>{label}</span>
              {count > 0 && (
                <span className="dash-tab-count">{formatNumber(count)}</span>
              )}
            </button>
          );
        })}
      </nav>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
        <div style={{ fontSize: '0.78rem', color: 'var(--text-4)' }}>
          {loading
            ? (isNe ? '⏳ प्रत्यक्ष समाचार तानिँदैछ…' : '⏳ Fetching live news...')
            : hasRealArchive
              ? (isNe
                  ? `✅ कुल ${formatNumber(totalArticlesCount)} सङ्ग्रहित लेखमध्ये पछिल्ला ${formatNumber(articles.length)} प्रत्यक्ष · ${formatNumber(Object.keys(stats.bySrc).length)} स्रोत`
                  : `✅ Showing latest ${articles.length.toLocaleString()} of ${totalArticlesCount.toLocaleString()} archived articles · ${Object.keys(stats.bySrc).length} live sources`)
              : (isNe
                  ? `✅ ${formatNumber(Object.keys(stats.bySrc).length)} स्रोतबाट ${formatNumber(articles.length)} लेख लोड भयो`
                  : `✅ ${articles.length} articles loaded from ${Object.keys(stats.bySrc).length} sources`)}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {lastUpdated && (
            <span style={{ fontSize: '0.68rem', color: 'var(--text-4)' }}>
              {t('updatedAt')} {formatTime(lastUpdated, { includeSeconds: true })}
            </span>
          )}
          <button
            onClick={refetch}
            style={{
              padding: '5px 13px', borderRadius: 6, fontSize: '0.72rem', fontWeight: 700,
              background: 'rgba(59,130,246,0.12)', border: '1px solid rgba(59,130,246,0.3)',
              color: 'var(--royal-light)', cursor: 'pointer',
            }}
          >
            🔄 {t('refresh')}
          </button>
        </div>
      </div>

      {activeTab === 'overview'
        ? (
          <OverviewTab
            articles={articles}
            loading={loading}
            stats={stats}
            totalArticlesCount={totalArticlesCount}
            hasRealArchive={hasRealArchive}
          />
        )
        : (
          <CategoryNewsTab
            key={activeTab}
            articles={articles}
            loading={loading}
            category={activeTab}
            search={search}
            setSearch={setSearch}
          />
        )}
    </div>
  );
}
