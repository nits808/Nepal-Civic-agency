// ═══════════════════════════════════════════════════════════════
// NCIG Frontend - Nepal Civic Sentiment Dashboard
// Real-time structured sentiment analytics powered by /api/sentiment
// with genuine client-side lexicon scoring fallback
// ═══════════════════════════════════════════════════════════════
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine,
} from 'recharts';
import { CAT_ICONS, resolveArticleImage } from './data.js';
import { ANALYTICS_API_BASE_URL } from './config.js';
import { useLanguage } from './context/LanguageContext.jsx';
import { SENTIMENT_LABELS_NE, SENTIMENT_LEXICON_NE } from './i18n/dictionaries.js';
import {
  ensurePureNepaliText,
  localizeCategory,
  localizeProvince,
} from './i18n/translator.js';

const BACKEND = ANALYTICS_API_BASE_URL;

const CLIENT_LEXICON = {
  corruption: -4, bribery: -4, scandal: -3, protest: -2, strike: -2, bandh: -2,
  deadlock: -2, crisis: -4, inflation: -3, recession: -4, deficit: -2, debt: -2,
  unemployment: -3, poverty: -3, earthquake: -5, flood: -4, landslide: -4, killed: -5,
  dead: -5, injured: -4, casualty: -5, outbreak: -4, dengue: -3, pollution: -3,
  murder: -5, crime: -3, violence: -4, riot: -4, arrest: -1,
  'भ्रष्टाचार': -4, 'बाढी': -4, 'पहिरो': -4, 'भूकम्प': -5, 'विरोध': -2,
  reform: 2, transparency: 3, agreement: 2, peace: 3, growth: 3, remittance: 2,
  investment: 3, hydropower: 3, employment: 3, surplus: 3, vaccine: 3, rescue: 2,
  relief: 1, scholarship: 3, completed: 3, inaugurated: 3, launched: 2, approved: 2,
  milestone: 3, achievement: 3, breakthrough: 3, clean: 2, solar: 3,
  'विकास': 3, 'सुशासन': 4, 'सम्झौता': 3,
};

function labelForScore(score) {
  if (score >= 30)  return { label: 'Very Positive', emoji: '🟢', color: '#10b981' };
  if (score >= 10)  return { label: 'Positive',      emoji: '🟡', color: '#84cc16' };
  if (score >= -10) return { label: 'Neutral',       emoji: '⚪', color: '#94a3b8' };
  if (score >= -30) return { label: 'Negative',      emoji: '🟠', color: '#f59e0b' };
  return { label: 'Very Negative', emoji: '🔴', color: '#ef4444' };
}

function localizeSentimentLabel(rawLabel, isNe) {
  if (!isNe) return rawLabel || 'Analyzing';
  return SENTIMENT_LABELS_NE[rawLabel] || ensurePureNepaliText(rawLabel || 'विश्लेषण हुँदैछ');
}

function localizeKeywordPhrase(phrase, isNe) {
  if (!isNe) return phrase;
  const key = String(phrase || '').toLowerCase();
  if (SENTIMENT_LEXICON_NE[key]) return SENTIMENT_LEXICON_NE[key];
  return ensurePureNepaliText(phrase);
}

function computeClientSentiment(articles = []) {
  const now = Date.now();
  if (!articles.length) {
    return {
      overall: 0,
      label: { label: 'No Data', emoji: '⚪', color: '#94a3b8' },
      totalArticles: 0,
      byCategory: {},
      byProvince: {},
      trend: [],
      topNegative: [],
      topPositive: [],
      topKeywords: [],
      generatedAt: new Date(now).toISOString(),
    };
  }

  const phrases = Object.keys(CLIENT_LEXICON).sort((a, b) => b.length - a.length);
  const scored = articles.map((a) => {
    const text = `${a.title || ''} ${a.description || ''}`.toLowerCase();
    let raw = 0;
    let hits = 0;
    const topSignals = [];
    for (const phrase of phrases) {
      if (text.includes(phrase)) {
        const w = CLIENT_LEXICON[phrase];
        raw += w;
        hits++;
        topSignals.push({ phrase, weight: w });
      }
    }
    const score = Math.max(-100, Math.min(100, hits > 0 ? Math.round((raw / hits) * 25) : 0));
    const impact = Math.min(100, Math.abs(raw) * 10 + hits * 5);
    return {
      ...a,
      sentiment: { score, impact, ...labelForScore(score), topSignals: topSignals.slice(0, 5) },
    };
  });

  let wSum = 0;
  let wTot = 0;
  const byCategory = {};
  const byProvince = {};
  const buckets = Array.from({ length: 24 }, (_, i) => ({
    hour: new Date(now - (23 - i) * 3_600_000).toLocaleTimeString('en-US', { hour: '2-digit', hour12: true }),
    scores: [],
    count: 0,
  }));
  const keyFreq = {};

  for (const a of scored) {
    const tMs = new Date(a.date || 0).getTime();
    const ageH = Number.isFinite(tMs) ? Math.max(0, (now - tMs) / 3_600_000) : 72;
    const rw = Math.max(0.2, 1 - ageH / 72);
    wSum += a.sentiment.score * rw;
    wTot += rw;

    const cat = a.category || 'politics';
    if (!byCategory[cat]) byCategory[cat] = { scores: [], count: 0 };
    byCategory[cat].scores.push(a.sentiment.score);
    byCategory[cat].count++;

    const prov = a.province || 'National';
    if (!byProvince[prov]) byProvince[prov] = { scores: [], count: 0 };
    byProvince[prov].scores.push(a.sentiment.score);
    byProvince[prov].count++;

    const bucketAge = Math.floor(ageH);
    if (bucketAge < 24 && buckets[23 - bucketAge]) {
      buckets[23 - bucketAge].scores.push(a.sentiment.score);
      buckets[23 - bucketAge].count++;
    }

    for (const sig of a.sentiment.topSignals) {
      if (!keyFreq[sig.phrase]) keyFreq[sig.phrase] = { count: 0, weight: sig.weight };
      keyFreq[sig.phrase].count++;
    }
  }

  for (const group of [byCategory, byProvince]) {
    for (const k of Object.keys(group)) {
      const avg = group[k].scores.reduce((s, v) => s + v, 0) / group[k].scores.length;
      group[k] = { avg: Math.round(avg), count: group[k].count, sentiment: labelForScore(avg) };
    }
  }

  const overall = wTot > 0 ? Math.round(wSum / wTot) : 0;
  const sorted = [...scored].sort((a, b) => b.sentiment.impact - a.sentiment.impact);
  const topKeywords = Object.entries(keyFreq)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 20)
    .map(([phrase, { count, weight }]) => ({ phrase, count, weight, sentiment: labelForScore(weight * 25) }));

  return {
    overall,
    label: labelForScore(overall),
    totalArticles: articles.length,
    scoredArticles: scored.length,
    byCategory,
    byProvince,
    trend: buckets.map((b) => ({
      hour: b.hour,
      score: b.scores.length ? Math.round(b.scores.reduce((s, v) => s + v, 0) / b.scores.length) : null,
      count: b.count,
    })),
    topPositive: sorted.filter((a) => a.sentiment.score > 10).slice(0, 5),
    topNegative: sorted.filter((a) => a.sentiment.score < -10).slice(0, 5),
    topKeywords,
    generatedAt: new Date(now).toISOString(),
  };
}

function MoodGauge({ score, isNe, formatNumber }) {
  const clamped = Math.max(-100, Math.min(100, score));
  const pct = (clamped + 100) / 2;
  const { color, label } = labelForScore(clamped);
  const rotation = -90 + (pct / 100) * 180;
  const scoreDisplay = `${clamped > 0 ? '+' : ''}${formatNumber(clamped)}`;

  return (
    <div className="mood-gauge-wrap">
      <svg viewBox="0 0 200 110" width="200" height="110" className="mood-gauge-svg">
        <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke="var(--bg-raised)" strokeWidth="14" strokeLinecap="round" />
        {[
          { color: '#ef4444', pct: 0, len: 20 },
          { color: '#f59e0b', pct: 20, len: 20 },
          { color: '#94a3b8', pct: 40, len: 20 },
          { color: '#84cc16', pct: 60, len: 20 },
          { color: '#10b981', pct: 80, len: 20 },
        ].map(({ color: c, pct: start, len }, i) => {
          const startAngle = -90 + (start / 100) * 180;
          const endAngle = -90 + ((start + len) / 100) * 180;
          const startRad = (startAngle * Math.PI) / 180;
          const endRad = (endAngle * Math.PI) / 180;
          return (
            <path
              key={i}
              d={`M ${100 + 80 * Math.cos(startRad)} ${100 + 80 * Math.sin(startRad)} A 80 80 0 0 1 ${100 + 80 * Math.cos(endRad)} ${100 + 80 * Math.sin(endRad)}`}
              fill="none"
              stroke={c}
              strokeWidth="14"
              strokeLinecap="round"
              opacity={0.3}
            />
          );
        })}
        <path
          d="M 20 100 A 80 80 0 0 1 180 100"
          fill="none"
          stroke={color}
          strokeWidth="14"
          strokeLinecap="round"
          strokeDasharray={`${pct * 2.52} 252`}
          style={{ transition: 'stroke-dasharray 1s ease' }}
        />
        <g transform={`rotate(${rotation}, 100, 100)`} style={{ transition: 'transform 1s ease' }}>
          <line x1="100" y1="100" x2="100" y2="28" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="100" cy="100" r="5" fill={color} />
        </g>
        <text x="100" y="96" textAnchor="middle" fontSize="22" fontWeight="900" fill={color}>{scoreDisplay}</text>
      </svg>
      <div className="mood-gauge-label" style={{ color }}>{localizeSentimentLabel(label, isNe)}</div>
      <div className="mood-gauge-sub">{isNe ? 'नेपाल नागरिक जनमत सूचकाङ्क' : 'Nepal Civic Mood Index'}</div>
    </div>
  );
}

function SentimentBar({ label, score, count, formatNumber }) {
  const pct = Math.max(0, ((score + 100) / 200) * 100);
  const c = score >= 20 ? '#10b981' : score >= 5 ? '#84cc16' :
    score >= -5 ? '#94a3b8' : score >= -20 ? '#f59e0b' : '#ef4444';
  return (
    <div className="sent-bar-row">
      <div className="sent-bar-label">{label}</div>
      <div className="sent-bar-track">
        <div className="sent-bar-fill" style={{ width: `${pct}%`, background: c }} />
        <div className="sent-bar-center" />
      </div>
      <div className="sent-bar-score" style={{ color: c }}>
        {score > 0 ? '+' : ''}{formatNumber(score)}
      </div>
      <div className="sent-bar-count">{formatNumber(count)}</div>
    </div>
  );
}

function ArticleSignalCard({ article, type }) {
  const { isNe, formatNumber, localizeArticle } = useLanguage();
  const locArticle = localizeArticle(article);
  const img = resolveArticleImage(article);
  const hasImg = !!img.url;
  const s = article.sentiment || labelForScore(0);

  return (
    <a href={article.link || '#'} target="_blank" rel="noopener noreferrer" className="signal-card">
      <div
        className="signal-card-img"
        style={hasImg
          ? { backgroundImage: `url("${img.url}")` }
          : { background: 'linear-gradient(135deg, rgba(59,130,246,0.25), rgba(16,185,129,0.08))' }}
      />
      <div className="signal-card-body">
        <div className="signal-card-meta">
          <span
            className="signal-type-pill"
            style={{
              background: type === 'positive' ? '#10b98115' : '#ef444415',
              color: type === 'positive' ? '#10b981' : '#ef4444',
              border: `1px solid ${type === 'positive' ? '#10b98130' : '#ef444430'}`,
            }}
          >
            {s.emoji} {localizeSentimentLabel(s.label, isNe)}
          </span>
          <span className="signal-impact">
            ⚡{formatNumber(s.impact ?? 0)} {isNe ? 'प्रभाव' : 'impact'}
          </span>
        </div>
        <div className="signal-card-title">{locArticle.title}</div>
        <div className="signal-card-foot">
          <span>{locArticle.source}</span>
          <span>{locArticle.timeAgo}</span>
        </div>
        <div className="signal-keywords">
          {(s.topSignals || []).slice(0, 3).map((sig, i) => (
            <span
              key={i}
              className="kw-chip"
              style={{
                color: sig.weight > 0 ? '#10b981' : '#ef4444',
                background: sig.weight > 0 ? '#10b98112' : '#ef444412',
              }}
            >
              {sig.weight > 0 ? '+' : ''}{localizeKeywordPhrase(sig.phrase, isNe)}
            </span>
          ))}
        </div>
      </div>
    </a>
  );
}

export default function SentimentPage({ articles = [] }) {
  const { effectiveLang, isNe, formatNumber, formatTime } = useLanguage();
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState('overview');
  const hasLoadedRef = useRef(false);
  const articlesRef = useRef(articles);
  articlesRef.current = articles;

  const loadReport = useCallback(async () => {
    if (!hasLoadedRef.current) setLoading(true);
    try {
      const res = await fetch(`${BACKEND}/api/sentiment?limit=400`, { signal: AbortSignal.timeout(4000) });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const data = await res.json();
        if (data && data.byCategory) {
          hasLoadedRef.current = true;
          setReport(data);
          setLoading(false);
          return;
        }
      }
    } catch {
      // Fall through to client-side lexicon scorer
    }

    hasLoadedRef.current = true;
    setReport(computeClientSentiment(articlesRef.current));
    setLoading(false);
  }, []);

  useEffect(() => {
    loadReport();
  }, [loadReport, articles.length]);

  if (loading) {
    return (
      <div className="sent-loading">
        <div className="sent-loading-spinner" />
        <div>
          {isNe
            ? `नेपाल नागरिक जनमत मापनका लागि ${formatNumber(articles.length)} लेखको विश्लेषण हुँदैछ…`
            : `Analyzing ${articles.length} articles for Nepal civic sentiment...`}
        </div>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="sent-loading">
        {isNe ? 'जनमत प्रतिवेदन तयार गर्न सकिएन।' : 'Failed to compute sentiment report.'}
      </div>
    );
  }

  const catEntries = Object.entries(report.byCategory || {}).sort((a, b) => b[1].avg - a[1].avg);
  const provEntries = Object.entries(report.byProvince || {})
    .filter(([k]) => k !== 'International')
    .sort((a, b) => b[1].avg - a[1].avg);

  const gaugeLabelOverall = typeof report.label === 'object' ? report.label : labelForScore(report.overall || 0);
  const scoreColor = report.overall >= 20 ? '#10b981' : report.overall >= 5 ? '#84cc16' :
    report.overall >= -5 ? '#94a3b8' : report.overall >= -20 ? '#f59e0b' : '#ef4444';
  const genDate = report.generatedAt ? new Date(report.generatedAt) : null;
  const genTimeLabel = genDate && !Number.isNaN(genDate.getTime())
    ? formatTime(genDate, { includeSeconds: true })
    : (isNe ? 'भर्खरै' : 'Just now');

  const trendData = (report.trend || [])
    .filter((d) => d.score !== null)
    .map((d) => ({
      ...d,
      displayHour: formatTime(d.hour, effectiveLang),
    }));

  return (
    <div className="sent-page">
      <div className="sent-hero">
        <div className="sent-hero-left">
          <h1 className="sent-title">{isNe ? '🧠 नेपाल नागरिक जनमत विश्लेषण' : '🧠 Nepal Civic Mood Intelligence'}</h1>
          <p className="sent-subtitle">
            {isNe
              ? `${formatNumber(Object.keys(report.byCategory || {}).length)} क्षेत्रका ${formatNumber(report.totalArticles)} प्रत्यक्ष समाचारमा आधारित संरचित जनमत विश्लेषण`
              : `Structured sentiment analysis across ${report.totalArticles} live articles from ${Object.keys(report.byCategory || {}).length} sectors`}
          </p>
          <div className="sent-meta-pills">
            <span className="sent-meta-pill" style={{ color: scoreColor, borderColor: `${scoreColor}30`, background: `${scoreColor}12` }}>
              {gaugeLabelOverall?.emoji} {localizeSentimentLabel(gaugeLabelOverall?.label, isNe)}
            </span>
            <span className="sent-meta-pill">📅 {genTimeLabel}</span>
            <span className="sent-meta-pill">📰 {formatNumber(report.totalArticles)} {isNe ? 'लेख' : 'articles'}</span>
          </div>
        </div>
        <MoodGauge score={report.overall || 0} isNe={isNe} formatNumber={formatNumber} />
      </div>

      <div className="sent-tabs">
        {[
          { id: 'overview', label: isNe ? '📊 समग्र विवरण' : '📊 Overview' },
          { id: 'category', label: isNe ? '🗂️ वर्ग अनुसार' : '🗂️ By Category' },
          { id: 'province', label: isNe ? '🗺️ प्रदेश अनुसार' : '🗺️ By Province' },
          { id: 'signals', label: isNe ? '⚡ मुख्य संकेत' : '⚡ Top Signals' },
          { id: 'trend', label: isNe ? '📈 २४ घण्टे प्रवृत्ति' : '📈 24h Trend' },
        ].map((item) => (
          <button key={item.id} className={`sent-tab-btn ${view === item.id ? 'active' : ''}`} onClick={() => setView(item.id)}>
            {item.label}
          </button>
        ))}
        <button className="sent-refresh-btn" onClick={loadReport} title={isNe ? 'विश्लेषण ताजा गर्नुहोस्' : 'Refresh analysis'}>↻</button>
      </div>

      {view === 'overview' && (
        <div className="sent-grid">
          <div className="sent-score-cards">
            {[
              { label: isNe ? 'समग्र जनमत' : 'Overall Mood', val: `${report.overall > 0 ? '+' : ''}${formatNumber(report.overall)}`, color: scoreColor, icon: '🧭' },
              { label: isNe ? 'सकारात्मक लेख' : 'Positive Articles', val: formatNumber(report.topPositive?.length || 0), color: '#10b981', icon: '⬆️' },
              { label: isNe ? 'नकारात्मक लेख' : 'Negative Articles', val: formatNumber(report.topNegative?.length || 0), color: '#ef4444', icon: '⬇️' },
              { label: isNe ? 'निगरानी क्षेत्र' : 'Sectors Tracked', val: formatNumber(Object.keys(report.byCategory || {}).length), color: '#818cf8', icon: '📋' },
              { label: isNe ? 'निगरानी प्रदेश' : 'Provinces Tracked', val: formatNumber(Object.keys(report.byProvince || {}).length), color: '#f59e0b', icon: '🗺️' },
            ].map((c, i) => (
              <div key={i} className="sent-score-card" style={{ borderTop: `3px solid ${c.color}` }}>
                <div className="sent-score-icon">{c.icon}</div>
                <div className="sent-score-val" style={{ color: c.color }}>{c.val}</div>
                <div className="sent-score-lbl">{c.label}</div>
              </div>
            ))}
          </div>

          {report.topKeywords?.length > 0 && (
            <div className="card">
              <div className="card-head">
                <span className="card-title">{isNe ? '🔑 प्रमुख जनमत संकेत शब्दहरू' : '🔑 Dominant Sentiment Signals'}</span>
              </div>
              <div className="keyword-cloud">
                {report.topKeywords.slice(0, 16).map((kw, i) => {
                  const kc = kw.weight > 0 ? '#10b981' : '#ef4444';
                  const size = Math.max(0.7, Math.min(1.3, 0.7 + (kw.count / (report.topKeywords[0]?.count || 1)) * 0.6));
                  return (
                    <span
                      key={i}
                      className="kw-cloud-item"
                      style={{ fontSize: `${size}rem`, color: kc, border: `1px solid ${kc}30`, background: `${kc}10` }}
                    >
                      {localizeKeywordPhrase(kw.phrase, isNe)}
                      <sup style={{ fontSize: '0.55rem', opacity: 0.7 }}>{formatNumber(kw.count)}</sup>
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {view === 'category' && (
        <div className="card">
          <div className="card-head">
            <span className="card-title">{isNe ? '🗂️ समाचार वर्गअनुसार जनमत' : '🗂️ Sentiment by News Category'}</span>
            <span className="card-sub">{isNe ? 'जनमत अङ्कअनुसार क्रमबद्ध' : 'Ranked by mood score'}</span>
          </div>
          <div className="sent-bar-list">
            <div className="sent-bar-header">
              <span>{isNe ? 'वर्ग' : 'Category'}</span>
              <span>{isNe ? 'जनमत मापन (-१०० देखि +१००)' : 'Sentiment Scale (-100 to +100)'}</span>
              <span>{isNe ? 'अङ्क' : 'Score'}</span>
              <span>{isNe ? 'लेख' : 'Articles'}</span>
            </div>
            {catEntries.map(([cat, data]) => (
              <SentimentBar
                key={cat}
                label={`${CAT_ICONS[cat] || '📰'} ${localizeCategory(cat, effectiveLang)}`}
                score={data.avg}
                count={data.count}
                formatNumber={formatNumber}
              />
            ))}
          </div>
        </div>
      )}

      {view === 'province' && (
        <div className="card">
          <div className="card-head">
            <span className="card-title">{isNe ? '🗺️ प्रादेशिक नागरिक जनमत' : '🗺️ Provincial Civic Mood'}</span>
            <span className="card-sub">{isNe ? `सबै ${formatNumber(7)} प्रदेश` : 'All 7 provinces'}</span>
          </div>
          <div className="sent-bar-list">
            <div className="sent-bar-header">
              <span>{isNe ? 'प्रदेश' : 'Province'}</span>
              <span>{isNe ? 'जनमत मापन' : 'Sentiment Scale'}</span>
              <span>{isNe ? 'अङ्क' : 'Score'}</span>
              <span>{isNe ? 'लेख' : 'Articles'}</span>
            </div>
            {provEntries.map(([prov, data]) => (
              <SentimentBar
                key={prov}
                label={`📍 ${localizeProvince(prov, effectiveLang)}`}
                score={data.avg}
                count={data.count}
                formatNumber={formatNumber}
              />
            ))}
          </div>
        </div>
      )}

      {view === 'signals' && (
        <div className="sent-signals-grid">
          <div className="card" style={{ borderTop: '3px solid #10b981' }}>
            <div className="card-head"><span className="card-title">{isNe ? '⬆️ सर्वाधिक सकारात्मक समाचार' : '⬆️ Most Positive Articles'}</span></div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '0 16px 16px' }}>
              {(report.topPositive || []).length > 0
                ? report.topPositive.map((a, i) => <ArticleSignalCard key={i} article={a} type="positive" />)
                : <div style={{ color: 'var(--text-3)', fontSize: '0.82rem' }}>{isNe ? 'अहिलेसम्म अत्यन्त सकारात्मक समाचार भेटिएन।' : 'No strongly positive articles detected yet.'}</div>}
            </div>
          </div>
          <div className="card" style={{ borderTop: '3px solid #ef4444' }}>
            <div className="card-head"><span className="card-title">{isNe ? '⬇️ सर्वाधिक नकारात्मक समाचार' : '⬇️ Most Negative Articles'}</span></div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '0 16px 16px' }}>
              {(report.topNegative || []).length > 0
                ? report.topNegative.map((a, i) => <ArticleSignalCard key={i} article={a} type="negative" />)
                : <div style={{ color: 'var(--text-3)', fontSize: '0.82rem' }}>{isNe ? 'अहिलेसम्म अत्यन्त नकारात्मक समाचार भेटिएन।' : 'No strongly negative articles detected yet.'}</div>}
            </div>
          </div>
        </div>
      )}

      {view === 'trend' && (
        <div className="card">
          <div className="card-head">
            <span className="card-title">{isNe ? '📈 २४-घण्टे नेपाल जनमत प्रवृत्ति' : '📈 24-Hour Nepal Mood Trend'}</span>
            <span className="card-sub">{isNe ? 'घण्टागत नागरिक जनमत सूचकाङ्क' : 'Hourly civic sentiment index'}</span>
          </div>
          <div style={{ padding: '8px 0 16px' }}>
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={trendData} margin={{ left: -16, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis
                  dataKey="displayHour"
                  stroke="var(--text-3)"
                  fontSize={10}
                  interval={2}
                  tickFormatter={(v) => formatTime(v, effectiveLang)}
                />
                <YAxis stroke="var(--text-3)" fontSize={11} domain={[-100, 100]} tickFormatter={(v) => formatNumber(v)} />
                <ReferenceLine y={0} stroke="var(--border-hi)" strokeDasharray="4 4" label={{ value: isNe ? 'तटस्थ' : 'Neutral', fill: 'var(--text-3)', fontSize: 10 }} />
                <ReferenceLine y={20} stroke="#10b98130" />
                <ReferenceLine y={-20} stroke="#ef444430" />
                <Tooltip
                  contentStyle={{ background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 10, fontSize: 12 }}
                  formatter={(val) => [`${val > 0 ? '+' : ''}${formatNumber(val)}`, isNe ? 'जनमत अङ्क' : 'Mood Score']}
                />
                <Line
                  type="monotone"
                  dataKey="score"
                  stroke="#818cf8"
                  strokeWidth={2.5}
                  dot={{ r: 3, fill: '#818cf8' }}
                  activeDot={{ r: 6 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
