import React, { useEffect, useState, useMemo } from 'react';
import {
  SEED_PROJECTS,
  PROJECT_SOURCE_REGISTRY,
  fetchProjectsFromSources,
  computeProjectStats,
  mergeProjects,
} from './projectData.js';
import { useLanguage } from './context/LanguageContext.jsx';
import {
  PROJECT_AGENCIES_NE,
  PROJECT_PRIORITIES_NE,
  PROJECT_SECTORS_NE,
  SEED_PROJECTS_NE,
} from './i18n/dictionaries.js';
import {
  ensurePureNepaliText,
  localizeDistrict,
  localizeProvince,
} from './i18n/translator.js';
import { toDevanagariDigits } from './i18n/formatters.js';
import { isInternationalArticle } from './utils/articleFilters.js';

const STATUSES = ['all', 'operating', 'construction', 'planning', 'ongoing', 'stalled'];

function getStatusMeta(isNe) {
  return {
    operating:    { label: isNe ? 'सञ्चालनमा' : 'Operating', color: '#059669', bg: 'rgba(5,150,105,0.08)' },
    construction: { label: isNe ? 'निर्माणाधीन' : 'Under Construction', color: '#d97706', bg: 'rgba(217,119,6,0.08)' },
    planning:     { label: isNe ? 'योजना चरण' : 'Planning', color: '#1a6aff', bg: 'rgba(26,106,255,0.08)' },
    ongoing:      { label: isNe ? 'प्रगतिमा' : 'Ongoing', color: '#7c3aed', bg: 'rgba(124,58,237,0.08)' },
    stalled:      { label: isNe ? 'रोकिएको / ढिलाइ' : 'Stalled / Delayed', color: '#dc2626', bg: 'rgba(220,38,38,0.08)' },
  };
}

const PROJECT_STOPWORDS = new Set([
  'nepal', 'nepali', 'project', 'projects', 'hydropower', 'hydro', 'highway', 'road', 'roads',
  'international', 'airport', 'national', 'development', 'expansion', 'upgrade', 'upgrading',
  'phase', 'corridor', 'upper', 'lower', 'east', 'west', 'north', 'south', 'central', 'eastern',
  'western', 'northern', 'southern', 'valley', 'kathmandu', 'water', 'supply', 'sanitation',
  'urban', 'rural', 'climate', 'resilience', 'resilient', 'green', 'inclusive', 'power', 'energy',
  'transmission', 'distribution', 'line', 'lines', 'bridge', 'bridges', 'digital', 'health',
  'education', 'finance', 'financial', 'growth', 'support', 'strengthening', 'building',
  'accelerating', 'transforming', 'improving', 'improvement', 'first', 'second', 'third',
  'fourth', 'additional', 'financing', 'sector', 'program', 'programme', 'system', 'systems',
  'service', 'services', 'management', 'infrastructure', 'sustainable', 'economic', 'recovery',
  'disaster', 'emergency', 'response', 'food', 'security', 'agriculture', 'agricultural',
  'tourism', 'trade', 'forest', 'forestry', 'clean', 'cooking', 'quality', 'higher', 'school',
  'schools', 'hospital', 'hospitals', 'municipal', 'federal', 'provincial', 'local', 'governance',
  'modernization', 'connectivity', 'network', 'grid', 'river', 'basin', 'expressway', 'railway',
  'rail', 'tunnel', 'metro', 'ring', 'fast', 'track', 'postal', 'irrigation', 'drainage',
  'housing', 'reconstruction', 'rehabilitation', 'social', 'protection', 'jobs', 'employment',
  'skills', 'youth', 'women', 'micro', 'small', 'medium', 'enterprise', 'credit', 'fund',
  'grant', 'loan', 'initiative', 'integrated', 'strategic', 'regional', 'cross', 'border',
  'public', 'private', 'reform', 'policy', 'capacity', 'data', 'center', 'centre', 'park',
  'plan', 'study', 'feasibility', 'construction', 'maintenance', 'management', 'station',
  'plant', 'substation', 'facility', 'facilities', 'with', 'from', 'that', 'this', 'into',
]);

function escapeRegExp(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function makeWordRegex(term) {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(term)}(?![\\p{L}\\p{N}])`, 'iu');
}

function matchProjectArticles(project, articles = []) {
  if (!Array.isArray(articles) || articles.length === 0 || !project?.name) return [];

  // Build distinctive tokens from the project name (drop generic World Bank / infra words)
  const rawTokens = String(project.name || '')
    .toLowerCase()
    .split(/[^a-z0-9\u0900-\u097f]+/)
    .filter((w) => w.length >= 4 && !PROJECT_STOPWORDS.has(w));
  const uniqueTokens = [...new Set(rawTokens)];
  if (uniqueTokens.length === 0) return [];

  const tokenMatchers = uniqueTokens.map((t) => ({ term: t, re: makeWordRegex(t) }));
  // Check exact distinctive bigram when available (e.g. "budhi gandaki", "gautam buddha", "upper tamakoshi")
  const minRequiredHits = uniqueTokens.length >= 2 ? 2 : 1;
  const distLower = String(project.district || '').trim().toLowerCase();
  const hasSpecificDistrict = distLower && distLower !== 'national' && distLower !== 'multiple' && distLower !== 'kathmandu' && distLower.length >= 4;
  const distRe = hasSpecificDistrict ? makeWordRegex(distLower) : null;

  const scored = [];
  for (const a of articles) {
    if (!a || isInternationalArticle(a)) continue;
    const title = String(a.title || '');
    const desc = String(a.description || '');
    const combined = `${title} ${desc}`;

    let titleHits = 0;
    let totalHits = 0;
    let score = 0;
    for (const { re } of tokenMatchers) {
      if (re.test(title)) {
        titleHits += 1;
        totalHits += 1;
        score += 4;
      } else if (re.test(desc)) {
        totalHits += 1;
        score += 1.5;
      }
    }

    // Strict relevance gate:
    // - If project has 2+ distinctive words: require at least 2 distinct token hits (or 1 title hit + specific district)
    // - If project has only 1 distinctive word (e.g. "Melamchi", "Nagdhunga", "Nijgadh"): require it in the TITLE
    const isStrongMatch = uniqueTokens.length >= 2
      ? (totalHits >= minRequiredHits || (titleHits >= 1 && distRe && distRe.test(combined)))
      : (titleHits >= 1 && uniqueTokens[0].length >= 5);

    if (isStrongMatch && score >= 3) {
      scored.push({ article: a, score });
    }
  }

  return scored
    .sort((x, y) => {
      if (y.score !== x.score) return y.score - x.score;
      return new Date(y.article.date || 0) - new Date(x.article.date || 0);
    })
    .slice(0, 3)
    .map((x) => x.article);
}

function localizeProjectBudget(budget, isNe) {
  if (!isNe) return budget;
  const raw = String(budget || '').trim();
  if (!raw || raw === 'TBD') return 'तय हुन बाँकी';
  if (raw === 'N/A') return 'लागु नहुने';
  if (raw === 'Administrative') return 'प्रशासनिक';
  const mUsd = raw.match(/^USD\s*([\d.]+)\s*([BM])?$/i);
  if (mUsd) {
    const num = toDevanagariDigits(mUsd[1]);
    const unit = mUsd[2]?.toUpperCase() === 'B' ? 'अर्ब डलर' : mUsd[2]?.toUpperCase() === 'M' ? 'दश लाख डलर' : 'डलर';
    return `${num} ${unit}`;
  }
  const mNpr = raw.match(/^NPR\s*([\d.]+)\s*([BM])?$/i);
  if (mNpr) {
    const num = toDevanagariDigits(mNpr[1]);
    const unit = mNpr[2]?.toUpperCase() === 'B' ? 'अर्ब रु.' : mNpr[2]?.toUpperCase() === 'M' ? 'दश लाख रु.' : 'रु.';
    return `${num} ${unit}`;
  }
  return ensurePureNepaliText(raw);
}

function localizeProject(proj, isNe) {
  if (!isNe) return proj;
  const neSeed = SEED_PROJECTS_NE[proj.id];
  const locSector = PROJECT_SECTORS_NE[proj.sector] || ensurePureNepaliText(proj.sector);
  const locPriority = PROJECT_PRIORITIES_NE[proj.priority] || ensurePureNepaliText(proj.priority);
  const locAgency = PROJECT_AGENCIES_NE[proj.agency] || ensurePureNepaliText(proj.agency);
  const locProvince = localizeProvince(proj.province, 'ne');
  const locDistrict = localizeDistrict(proj.district, 'ne');
  const locSource = proj.source === 'World Bank Projects API'
    ? 'विश्व बैंक परियोजना एपीआई'
    : proj.source
      ? ensurePureNepaliText(proj.source)
      : '';

  if (neSeed) {
    return {
      ...proj,
      name: neSeed.name,
      sectorLabel: locSector,
      priorityLabel: locPriority,
      capacity: neSeed.capacity,
      budget: neSeed.budget,
      agency: locAgency,
      provinceLabel: locProvince,
      districtLabel: locDistrict,
      description: neSeed.description,
      sourceLabel: locSource,
      startYearLabel: toDevanagariDigits(proj.startYear),
      endYearLabel: toDevanagariDigits(proj.endYear),
      timeline: neSeed.timeline,
    };
  }

  return {
    ...proj,
    name: ensurePureNepaliText(proj.name),
    sectorLabel: locSector,
    priorityLabel: locPriority,
    capacity: proj.capacity === 'TBD' ? 'तय हुन बाँकी' : ensurePureNepaliText(proj.capacity),
    budget: localizeProjectBudget(proj.budget, true),
    agency: locAgency,
    provinceLabel: locProvince,
    districtLabel: locDistrict,
    description: ensurePureNepaliText(proj.description),
    sourceLabel: locSource,
    startYearLabel: toDevanagariDigits(proj.startYear),
    endYearLabel: toDevanagariDigits(proj.endYear),
    timeline: (Array.isArray(proj.timeline) ? proj.timeline : []).map((ev) => ({
      date: toDevanagariDigits(ev.date),
      text: ensurePureNepaliText(ev.text),
    })),
  };
}

export function ProjectsPage({ articles = [] }) {
  const { effectiveLang, isNe, formatNumber, formatDate, localizeArticle, t } = useLanguage();
  const [projects, setProjects] = useState(SEED_PROJECTS);
  const [sourcesUsed, setSourcesUsed] = useState([]);
  const [lastSync, setLastSync] = useState(null);
  const [syncError, setSyncError] = useState(false);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [sector, setSector] = useState('all');
  const [status, setStatus] = useState('all');
  const [priority, setPriority] = useState('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);

  const runSync = async () => {
    setLoadingProjects(true);
    setSyncError(false);
    try {
      const { projects: liveProjects, sourcesUsed: used } = await fetchProjectsFromSources();
      if (Array.isArray(liveProjects) && liveProjects.length) {
        setProjects(mergeProjects(SEED_PROJECTS, liveProjects));
        setSourcesUsed(used || []);
        setLastSync(new Date());
      } else {
        setSourcesUsed([]);
        setSyncError(true);
      }
    } catch {
      setSourcesUsed([]);
      setSyncError(true);
    } finally {
      setLoadingProjects(false);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { projects: liveProjects, sourcesUsed: used } = await fetchProjectsFromSources();
        if (!active) return;
        if (Array.isArray(liveProjects) && liveProjects.length) {
          setProjects(mergeProjects(SEED_PROJECTS, liveProjects));
          setSourcesUsed(used || []);
          setLastSync(new Date());
        } else {
          setSyncError(true);
        }
      } catch {
        if (active) setSyncError(true);
      } finally {
        if (active) setLoadingProjects(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const sectors = [...new Set(projects.map((p) => p.sector).filter(Boolean))];
  const stats = computeProjectStats(projects);
  const statusMeta = useMemo(() => getStatusMeta(isNe), [isNe]);

  const formatTotal = (value, currency) => {
    if (!Number.isFinite(value) || value <= 0) return isNe ? 'तय हुन बाँकी' : 'TBD';
    const amt = (value / 1_000_000_000).toFixed(1);
    if (isNe) {
      const currLabel = currency === 'USD' ? 'अर्ब डलर+' : 'अर्ब रु.+';
      return `${toDevanagariDigits(amt)} ${currLabel}`;
    }
    const label = currency ? `${currency} ` : '';
    return `${label}${amt}B+`;
  };

  const budgetPrimary = stats.budgetUsd > 0
    ? formatTotal(stats.budgetUsd, 'USD')
    : formatTotal(stats.budgetNpr, 'NPR');
  const budgetSecondary = stats.budgetUsd > 0 && stats.budgetNpr > 0
    ? formatTotal(stats.budgetNpr, 'NPR')
    : null;

  const hydroPipeline = stats.hydroMw > 0
    ? `${formatNumber(Math.round(stats.hydroMw))} ${isNe ? 'मेगावाट' : 'MW'}`
    : (isNe ? 'तय हुन बाँकी' : 'TBD');
  const roadsUnderway = stats.roadKm > 0
    ? `${formatNumber(Math.round(stats.roadKm))} ${isNe ? 'कि.मि.' : 'km'}`
    : (isNe ? 'तय हुन बाँकी' : 'TBD');

  const filtered = projects.filter((p) => {
    const lp = localizeProject(p, isNe);
    const matchSector = sector === 'all' || p.sector === sector;
    const matchStatus = status === 'all' || p.status === status;
    const matchPriority = priority === 'all' || p.priority === priority || (!p.priority && priority === 'Standard');
    const q = search.trim().toLowerCase();
    const matchSearch = !q ||
      p.name.toLowerCase().includes(q) ||
      p.district.toLowerCase().includes(q) ||
      p.province.toLowerCase().includes(q) ||
      (lp.name || '').toLowerCase().includes(q) ||
      (lp.districtLabel || '').toLowerCase().includes(q) ||
      (lp.provinceLabel || '').toLowerCase().includes(q);
    return matchSector && matchStatus && matchPriority && matchSearch;
  });

  const localizedSourcesUsed = sourcesUsed.map((s) => (isNe ? ensurePureNepaliText(s) : s));

  return (
    <div className="page">
      <div className="page-title">🏗️ {isNe ? 'नेपाल राष्ट्रिय परियोजना अनुगमन' : 'Nepal National Projects Tracker'}</div>
      <div style={{ fontSize: '0.72rem', color: 'var(--text-3)', marginTop: 4, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span>
          {isNe ? 'स्रोत:' : 'Sources:'} {formatNumber(PROJECT_SOURCE_REGISTRY.length)} | {isNe ? 'प्रत्यक्ष समक्रमण:' : 'Live sync:'} {formatNumber(sourcesUsed.length || 0)}
          {localizedSourcesUsed.length > 0 ? ` (${localizedSourcesUsed.join(', ')})` : ''} |{' '}
          {loadingProjects
            ? (isNe ? 'अहिले समक्रमण हुँदैछ…' : 'syncing now...')
            : lastSync
              ? (isNe ? `पछिल्लो समक्रमण ${formatDate(lastSync, 'ne', { includeTime: true })}` : `Last sync ${lastSync.toLocaleString()}`)
              : (isNe ? 'स्थिर आधारभूत विवरण — बाह्य समक्रमण उपलब्ध छैन' : 'Static baseline — external sync unavailable')}
          {syncError && articles.length > 0 ? (isNe ? ' · तल प्रत्यक्ष समाचार संकेत देखाइएको छ' : ' · Showing live news signals below') : ''}
        </span>
        <button
          type="button"
          className="chip"
          onClick={runSync}
          disabled={loadingProjects}
          style={{ fontSize: '0.68rem', padding: '2px 10px' }}
        >
          ↻ {t('refresh')}
        </button>
      </div>

      <div className="stats-row">
        <div className="stat-card" style={{ borderTopColor: '#1a6aff' }}>
          <div className="stat-icon">📋</div>
          <div className="stat-val">{formatNumber(stats.total)}</div>
          <div className="stat-lbl">{isNe ? 'कुल परियोजना' : 'Total Projects'}</div>
        </div>
        <div className="stat-card" style={{ borderTopColor: '#059669' }}>
          <div className="stat-icon">✅</div>
          <div className="stat-val">{formatNumber(stats.operating)}</div>
          <div className="stat-lbl">{isNe ? 'सञ्चालनमा' : 'Operational'}</div>
        </div>
        <div className="stat-card" style={{ borderTopColor: '#d97706' }}>
          <div className="stat-icon">🔨</div>
          <div className="stat-val">{formatNumber(stats.construction)}</div>
          <div className="stat-lbl">{isNe ? 'निर्माणाधीन' : 'Under Construction'}</div>
        </div>
        <div className="stat-card" style={{ borderTopColor: '#dc2626' }}>
          <div className="stat-icon">⚠️</div>
          <div className="stat-val">{formatNumber(stats.stalled || 0)}</div>
          <div className="stat-lbl">{isNe ? 'रोकिएका परियोजना' : 'Stalled Projects'}</div>
        </div>
        <div className="stat-card" style={{ borderTopColor: '#DC143C' }}>
          <div className="stat-icon">💵</div>
          <div className="stat-val">{budgetPrimary}</div>
          <div className="stat-lbl">{isNe ? 'कुल लगानी' : 'Total Investment'}</div>
          {budgetSecondary && (
            <div style={{ fontSize: '0.62rem', color: 'var(--text-4)', marginTop: 2 }}>
              {budgetSecondary} {isNe ? 'अभिलेखित' : 'tracked'}
            </div>
          )}
        </div>
        <div className="stat-card" style={{ borderTopColor: '#7c3aed' }}>
          <div className="stat-icon">⚡</div>
          <div className="stat-val">{hydroPipeline}</div>
          <div className="stat-lbl">{isNe ? 'जलविद्युत क्षमता' : 'Hydro Pipeline'}</div>
        </div>
        <div className="stat-card" style={{ borderTopColor: '#0891b2' }}>
          <div className="stat-icon">🛣️</div>
          <div className="stat-val">{roadsUnderway}</div>
          <div className="stat-lbl">{isNe ? 'निर्माणाधीन सडक' : 'Roads Underway'}</div>
        </div>
      </div>

      <div className="card mb-4">
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            className="search-input"
            style={{ maxWidth: 280, marginBottom: 0 }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={isNe ? '🔍 परियोजना, जिल्ला, प्रदेश खोज्नुहोस्…' : '🔍 Search projects, districts, provinces...'}
          />

          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {['all', ...sectors].map((s) => (
              <button
                key={s}
                className={`chip ${sector === s ? 'on' : ''}`}
                onClick={() => setSector(s)}
                style={{ fontSize: '0.68rem', padding: '4px 10px' }}
              >
                {s === 'all' ? (isNe ? 'सबै क्षेत्र' : 'All Sectors') : (isNe ? (PROJECT_SECTORS_NE[s] || ensurePureNepaliText(s)) : s)}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {['all', 'National Pride', 'Strategic', 'Standard'].map((pr) => (
              <button
                key={pr}
                className={`chip ${priority === pr ? 'on' : ''}`}
                onClick={() => setPriority(pr)}
                style={{
                  fontSize: '0.68rem', padding: '4px 10px',
                  ...(pr === 'National Pride' ? { color: '#DC143C', borderColor: priority === pr ? '#DC143C' : '#DC143C40' } : {}),
                }}
              >
                {pr === 'all' ? (isNe ? 'सबै प्राथमिकता' : 'All Priorities') : (isNe ? (PROJECT_PRIORITIES_NE[pr] || pr) : pr)}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {STATUSES.map((st) => (
              <button
                key={st}
                className={`chip ${status === st ? 'on' : ''}`}
                onClick={() => setStatus(st)}
                style={{
                  fontSize: '0.68rem', padding: '4px 10px',
                  ...(status === st && st !== 'all'
                    ? { background: statusMeta[st]?.bg, color: statusMeta[st]?.color, borderColor: `${statusMeta[st]?.color}55` }
                    : {}),
                }}
              >
                {st === 'all' ? (isNe ? 'सबै अवस्था' : 'All Status') : statusMeta[st]?.label || st}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="projects-grid">
        {filtered.map((rawProj) => {
          const proj = localizeProject(rawProj, isNe);
          const sm = statusMeta[rawProj.status] || statusMeta.ongoing;
          const isOpen = selected === rawProj.id;
          const timeline = Array.isArray(proj.timeline) ? proj.timeline : [];
          const relatedNews = matchProjectArticles(rawProj, articles).map((a) => localizeArticle(a));
          const provShort = isNe
            ? (proj.provinceLabel || localizeProvince(rawProj.province, 'ne'))
            : rawProj.province.replace('Province No. ', 'P');

          return (
            <div
              key={rawProj.id}
              className="card"
              style={{ borderTop: `3px solid ${sm.color}`, cursor: 'pointer', transition: 'all 0.2s' }}
              onClick={() => setSelected(isOpen ? null : rawProj.id)}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
                <div style={{ flex: 1, minWidth: 0, paddingRight: 8 }}>
                  <div style={{ fontWeight: 800, fontSize: '0.85rem', color: 'var(--text-1)', lineHeight: 1.4, marginBottom: 4 }}>
                    {proj.name}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{
                      fontSize: '0.62rem', fontWeight: 700, padding: '2px 7px', borderRadius: 8,
                      background: sm.bg, color: sm.color, border: `1px solid ${sm.color}30`,
                    }}>
                      ● {sm.label}
                    </span>
                    <span style={{
                      fontSize: '0.62rem', color: 'var(--text-4)', padding: '2px 6px',
                      background: 'var(--bg-raised)', borderRadius: 6, border: '1px solid var(--border)',
                    }}>
                      {proj.sectorLabel || proj.sector}
                    </span>
                    {rawProj.priority === 'National Pride' && (
                      <span style={{
                        fontSize: '0.62rem', fontWeight: 700, padding: '2px 6px',
                        background: 'linear-gradient(90deg, #DC143C15, #1a6aff15)', color: '#DC143C',
                        borderRadius: 6, border: '1px solid #DC143C40',
                      }}>
                        🇳🇵 {isNe ? 'राष्ट्रिय गौरव' : 'National Pride'}
                      </span>
                    )}
                    {relatedNews.length > 0 && (
                      <span style={{
                        fontSize: '0.62rem', fontWeight: 700, padding: '2px 6px',
                        background: 'rgba(16,185,129,0.12)', color: '#10b981',
                        borderRadius: 6, border: '1px solid rgba(16,185,129,0.35)',
                      }}>
                        📰 {formatNumber(relatedNews.length)} {isNe ? 'प्रत्यक्ष अद्यावधिक' : `live ${relatedNews.length === 1 ? 'update' : 'updates'}`}
                      </span>
                    )}
                    {rawProj.source === 'World Bank Projects API' && (
                      <span style={{
                        fontSize: '0.62rem', fontWeight: 700, padding: '2px 6px',
                        background: 'rgba(59,130,246,0.12)', color: '#3b82f6',
                        borderRadius: 6, border: '1px solid rgba(59,130,246,0.35)',
                      }}>
                        ● {isNe ? 'प्रत्यक्ष विश्व बैंक' : 'Live WB'}
                      </span>
                    )}
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontWeight: 900, fontSize: '1rem', color: 'var(--crimson)' }}>{proj.budget}</div>
                  <div style={{ fontSize: '0.6rem', color: 'var(--text-4)' }}>{isNe ? 'बजेट' : 'Budget'}</div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 16, fontSize: '0.7rem', color: 'var(--text-3)', marginBottom: 10, flexWrap: 'wrap' }}>
                <span>📍 {proj.districtLabel || proj.district}</span>
                <span>🏛️ {proj.agency}</span>
                <span>📅 {proj.startYearLabel || proj.startYear}-{proj.endYearLabel || proj.endYear}</span>
              </div>

              <div style={{ marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.68rem', marginBottom: 4 }}>
                  <span style={{ color: 'var(--text-3)' }}>{isNe ? 'प्रगति' : 'Progress'}</span>
                  <span style={{ fontWeight: 800, color: sm.color }}>{formatNumber(proj.spent)}%</span>
                </div>
                <div style={{ height: 7, background: 'var(--bg-raised)', borderRadius: 4, overflow: 'hidden' }}>
                  <div style={{
                    height: '100%', borderRadius: 4, transition: 'width 1.2s',
                    width: `${proj.spent}%`,
                    background: proj.spent >= 90 ? '#059669'
                      : proj.spent >= 50 ? sm.color
                      : `linear-gradient(90deg,${sm.color},${sm.color}99)`,
                  }} />
                </div>
              </div>

              <div style={{ fontSize: '0.72rem', color: 'var(--text-3)', marginBottom: isOpen ? 10 : 0 }}>
                <strong style={{ color: 'var(--text-2)' }}>{isNe ? 'क्षमता:' : 'Capacity:'}</strong> {proj.capacity} &nbsp;|&nbsp;
                <strong style={{ color: 'var(--text-2)' }}>{isNe ? 'प्रदेश:' : 'Province:'}</strong> {provShort}
              </div>

              {isOpen && (
                <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)', animation: 'msgIn 0.2s ease' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-2)', lineHeight: 1.7, marginBottom: 8 }}>
                    {proj.description}
                  </div>
                  {rawProj.source && (
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-3)', marginBottom: 8 }}>
                      {isNe ? 'स्रोत:' : 'Source:'} {proj.sourceLabel || proj.source}
                      {rawProj.url && (
                        <>
                          {' '}·{' '}
                          <a
                            href={rawProj.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            style={{ color: 'var(--royal-light)', textDecoration: 'none', fontWeight: 600 }}
                          >
                            {isNe ? 'आधिकारिक पृष्ठ ↗' : 'Official page ↗'}
                          </a>
                        </>
                      )}
                    </div>
                  )}
                  <div style={{
                    padding: '10px 12px', background: sm.bg,
                    borderRadius: 8, borderLeft: `3px solid ${sm.color}`,
                    fontSize: '0.75rem', color: 'var(--text-2)', lineHeight: 1.7,
                  }}>
                    <strong style={{ color: sm.color, marginBottom: 6, display: 'block' }}>
                      📅 {isNe ? 'प्रगति समयरेखा:' : 'Progress Timeline:'}
                    </strong>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {timeline.length ? timeline.map((event, idx) => (
                        <div key={idx} style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                          <span style={{ fontWeight: 800, color: 'var(--text-3)', fontSize: '0.65rem', padding: '1px 4px', background: 'var(--bg-surface)', borderRadius: 4, flexShrink: 0 }}>
                            {event.date}
                          </span>
                          <span style={{ color: idx === 0 ? 'var(--text-1)' : 'var(--text-3)', fontWeight: idx === 0 ? 600 : 400 }}>
                            {event.text}
                          </span>
                        </div>
                      )) : (
                        <div style={{ fontSize: '0.68rem', color: 'var(--text-4)' }}>
                          {isNe ? 'अहिलेसम्म समयरेखा अद्यावधिक उपलब्ध छैन।' : 'No timeline updates yet.'}
                        </div>
                      )}
                    </div>
                  </div>
                  {relatedNews.length > 0 && (
                    <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px dashed var(--border)' }}>
                      <div style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--text-2)', marginBottom: 4 }}>
                        📰 {isNe ? `प्रत्यक्ष सम्बन्धित समाचार (${formatNumber(relatedNews.length)})` : `Live Related Coverage (${relatedNews.length})`}
                      </div>
                      {relatedNews.map((a) => (
                        <a
                          key={a.id}
                          href={a.link || '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          style={{ display: 'block', fontSize: '0.72rem', color: 'var(--royal-light)', marginBottom: 3, textDecoration: 'none' }}
                        >
                          {a.title} <span style={{ color: 'var(--text-3)' }}>· {a.source}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div style={{ fontSize: '0.65rem', color: 'var(--text-4)', marginTop: 8, textAlign: 'right' }}>
                {isOpen ? (isNe ? 'कम देखाउनुहोस्' : 'Less') : (isNe ? 'थप विवरण' : 'More details')}
              </div>
            </div>
          );
        })}
      </div>

      {filtered.length === 0 && (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--text-4)' }}>
          <div style={{ fontSize: '2rem', marginBottom: 8 }}>🔍</div>
          <div style={{ fontWeight: 600 }}>{isNe ? 'तपाईंको फिल्टरसँग मिल्ने परियोजना भेटिएन' : 'No projects match your filter'}</div>
          <div style={{ fontSize: '0.8rem', marginTop: 4 }}>{isNe ? 'फिल्टर सफा गरी पुनः हेर्नुहोस्' : 'Try clearing filters'}</div>
        </div>
      )}
    </div>
  );
}
