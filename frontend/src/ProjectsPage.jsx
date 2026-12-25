import React, { useEffect, useState, useMemo, useCallback } from 'react';
import {
  SEED_PROJECTS,
  PROJECT_SOURCE_REGISTRY,
  fetchProjectsFromSources,
  fetchProjectNewsCoverage,
  buildLocalProjectCoverage,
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

const VIEW_TABS = ['all', 'upcoming', 'construction', 'operating', 'stalled', 'news'];

function getStatusMeta(isNe) {
  return {
    operating:    { label: isNe ? 'सञ्चालनमा' : 'Operating', color: '#059669', bg: 'rgba(5,150,105,0.12)' },
    construction: { label: isNe ? 'निर्माणाधीन' : 'Under Construction', color: '#d97706', bg: 'rgba(217,119,6,0.12)' },
    planning:     { label: isNe ? 'आगामी / योजना' : 'Upcoming / Planning', color: '#2563eb', bg: 'rgba(37,99,235,0.12)' },
    ongoing:      { label: isNe ? 'प्रगतिमा' : 'Ongoing', color: '#7c3aed', bg: 'rgba(124,58,237,0.12)' },
    stalled:      { label: isNe ? 'रोकिएको / ढिलाइ' : 'Stalled / Delayed', color: '#dc2626', bg: 'rgba(220,38,38,0.12)' },
  };
}

function getStageLabels(isNe) {
  return isNe
    ? ['अवधारणा', 'डीपीआर / ईआईए', 'लगानी', 'निर्माण']
    : ['Concept', 'DPR / EIA', 'Financing', 'Build'];
}

function normalizeHeadlineKey(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/\s*[-–|]\s*[^-–|]{2,40}$/, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .slice(0, 80);
}

function mergeCoverageEntry(localEntry, archiveEntry) {
  const localArts = Array.isArray(localEntry?.articles) ? localEntry.articles : [];
  const archArts = Array.isArray(archiveEntry?.articles) ? archiveEntry.articles : [];
  const merged = [];
  const seen = new Set();

  for (const a of [...archArts, ...localArts]) {
    if (!a) continue;
    const key = a.id || normalizeHeadlineKey(a.title);
    const titleKey = normalizeHeadlineKey(a.title);
    if (!key || seen.has(key) || (titleKey && seen.has(titleKey))) continue;
    seen.add(key);
    if (titleKey) seen.add(titleKey);
    merged.push(a);
  }

  merged.sort((x, y) => (new Date(y.date || 0).getTime() || 0) - (new Date(x.date || 0).getTime() || 0));
  const top = merged.slice(0, 6);
  const reportedProgress = archiveEntry?.reportedProgress || localEntry?.reportedProgress || null;

  return {
    totalMatched: top.length,
    latestDate: top[0]?.date || null,
    reportedProgress,
    articles: top,
  };
}

function inferReadinessStage(proj) {
  if (Number.isFinite(proj.readinessStage)) return proj.readinessStage;
  if (proj.status === 'operating') return 4;
  if (proj.status === 'construction') return 3;
  if (proj.status === 'planning') return proj.spent >= 10 ? 2 : 1;
  return 2;
}

function isUpcomingProject(proj) {
  return proj.stage === 'upcoming' || proj.status === 'planning';
}

function formatShortDate(dateStr, isNe) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) {
    return isNe ? toDevanagariDigits(String(dateStr).slice(0, 10)) : String(dateStr).slice(0, 10);
  }
  const iso = d.toISOString().slice(0, 10);
  return isNe ? toDevanagariDigits(iso) : iso;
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

function StageStepper({ stage, isNe, color }) {
  const labels = getStageLabels(isNe);
  const current = Math.max(1, Math.min(4, Number(stage) || 1));
  return (
    <div className="proj-stage-stepper" aria-label={isNe ? 'तयारी चरण' : 'Readiness stage'}>
      {labels.map((label, idx) => {
        const step = idx + 1;
        const done = step <= current;
        const active = step === current;
        return (
          <div key={label} className={`proj-stage-step${done ? ' done' : ''}${active ? ' active' : ''}`}>
            <span
              className="proj-stage-dot"
              style={done ? { background: color, borderColor: color } : undefined}
            />
            <span className="proj-stage-lbl">{label}</span>
          </div>
        );
      })}
    </div>
  );
}

export function ProjectsPage({ articles = [] }) {
  const { isNe, formatNumber, formatDate, localizeArticle, t } = useLanguage();
  const [projects, setProjects] = useState(SEED_PROJECTS);
  const [archiveCoverage, setArchiveCoverage] = useState({});
  const [archiveStatus, setArchiveStatus] = useState('idle'); // idle | loading | ready | offline
  const [sourcesUsed, setSourcesUsed] = useState([]);
  const [lastSync, setLastSync] = useState(null);
  const [syncError, setSyncError] = useState(false);
  const [loadingProjects, setLoadingProjects] = useState(true);

  const [viewTab, setViewTab] = useState('all');
  const [sector, setSector] = useState('all');
  const [priority, setPriority] = useState('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);

  const loadArchiveCoverage = useCallback(async (projectList) => {
    setArchiveStatus('loading');
    try {
      const res = await fetchProjectNewsCoverage(projectList);
      if (res?.byProject) {
        setArchiveCoverage(res.byProject);
        setArchiveStatus('ready');
      } else {
        setArchiveStatus('offline');
      }
    } catch {
      setArchiveStatus('offline');
    }
  }, []);

  const runSync = async () => {
    setLoadingProjects(true);
    setSyncError(false);
    let nextProjects = SEED_PROJECTS;
    try {
      const { projects: liveProjects, sourcesUsed: used } = await fetchProjectsFromSources();
      if (Array.isArray(liveProjects) && liveProjects.length) {
        nextProjects = mergeProjects(SEED_PROJECTS, liveProjects);
        setProjects(nextProjects);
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
    loadArchiveCoverage(nextProjects);
  };

  useEffect(() => {
    let active = true;
    (async () => {
      // Immediately fetch full-archive coverage for the curated baseline
      loadArchiveCoverage(SEED_PROJECTS);
      try {
        const { projects: liveProjects, sourcesUsed: used } = await fetchProjectsFromSources();
        if (!active) return;
        if (Array.isArray(liveProjects) && liveProjects.length) {
          const merged = mergeProjects(SEED_PROJECTS, liveProjects);
          setProjects(merged);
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
  }, [loadArchiveCoverage]);

  // Instant client-side coverage from the latest 1,000 in-memory articles
  const localCoverage = useMemo(
    () => buildLocalProjectCoverage(projects, articles),
    [projects, articles]
  );

  // Merge full Turso archive coverage + instant local coverage for every project
  const coverageById = useMemo(() => {
    const out = {};
    for (const p of projects) {
      const key = String(p.id);
      out[key] = mergeCoverageEntry(localCoverage[key], archiveCoverage[key]);
    }
    return out;
  }, [projects, localCoverage, archiveCoverage]);

  const projectsWithNewsCount = useMemo(
    () => projects.filter((p) => (coverageById[String(p.id)]?.totalMatched || 0) > 0).length,
    [projects, coverageById]
  );

  const upcomingProjects = useMemo(
    () => projects
      .filter(isUpcomingProject)
      .sort((a, b) => (inferReadinessStage(b) - inferReadinessStage(a)) || ((b.spent || 0) - (a.spent || 0))),
    [projects]
  );

  const sectors = useMemo(
    () => [...new Set(projects.map((p) => p.sector).filter(Boolean))],
    [projects]
  );
  const stats = useMemo(() => computeProjectStats(projects), [projects]);
  const statusMeta = useMemo(() => getStatusMeta(isNe), [isNe]);

  const tabCounts = useMemo(() => ({
    all: projects.length,
    upcoming: upcomingProjects.length,
    construction: projects.filter((p) => p.status === 'construction' || p.status === 'ongoing').length,
    operating: projects.filter((p) => p.status === 'operating').length,
    stalled: projects.filter((p) => p.status === 'stalled').length,
    news: projectsWithNewsCount,
  }), [projects, upcomingProjects, projectsWithNewsCount]);

  const tabLabels = useMemo(() => ({
    all: isNe ? 'सबै परियोजना' : 'All Projects',
    upcoming: isNe ? 'आगामी पाइपलाइन' : 'Upcoming Pipeline',
    construction: isNe ? 'सक्रिय / निर्माणाधीन' : 'Active / Building',
    operating: isNe ? 'सञ्चालनमा' : 'Operating',
    stalled: isNe ? 'रोकिएका' : 'Stalled',
    news: isNe ? 'समाचार अद्यावधिकसहित' : 'With News Updates',
  }), [isNe]);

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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects
      .filter((p) => {
        const cov = coverageById[String(p.id)];
        const matchTab = viewTab === 'all'
          ? true
          : viewTab === 'upcoming'
            ? isUpcomingProject(p)
            : viewTab === 'construction'
              ? (p.status === 'construction' || p.status === 'ongoing')
              : viewTab === 'news'
                ? (cov?.totalMatched || 0) > 0
                : p.status === viewTab;
        const matchSector = sector === 'all' || p.sector === sector;
        const matchPriority = priority === 'all' || p.priority === priority || (!p.priority && priority === 'Standard');
        const lp = localizeProject(p, isNe);
        const matchSearch = !q ||
          p.name.toLowerCase().includes(q) ||
          p.district.toLowerCase().includes(q) ||
          p.province.toLowerCase().includes(q) ||
          (lp.name || '').toLowerCase().includes(q) ||
          (lp.districtLabel || '').toLowerCase().includes(q) ||
          (lp.provinceLabel || '').toLowerCase().includes(q);
        return matchTab && matchSector && matchPriority && matchSearch;
      })
      .sort((a, b) => {
        // Bring projects with the freshest news coverage to the top on "With News Updates"
        if (viewTab === 'news') {
          const da = new Date(coverageById[String(a.id)]?.latestDate || 0).getTime() || 0;
          const db = new Date(coverageById[String(b.id)]?.latestDate || 0).getTime() || 0;
          return db - da;
        }
        return 0;
      });
  }, [projects, coverageById, viewTab, sector, priority, search, isNe]);

  const showPipelineSpotlight = (viewTab === 'all' || viewTab === 'upcoming') && !search.trim() && sector === 'all';
  const localizedSourcesUsed = sourcesUsed.map((s) => (isNe ? ensurePureNepaliText(s) : s));

  return (
    <div className="page">
      <div className="page-title">🏗️ {isNe ? 'नेपाल राष्ट्रिय परियोजना अनुगमन' : 'Nepal National Projects Tracker'}</div>
      <div style={{ fontSize: '0.73rem', color: 'var(--text-3)', marginTop: 2, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span>
          {archiveStatus === 'ready'
            ? (isNe
                ? `🟢 पूर्ण सङ्ग्रह समक्रमण · ${formatNumber(projectsWithNewsCount)}/${formatNumber(projects.length)} परियोजनामा हालका समाचार`
                : `🟢 Full archive synced · ${projectsWithNewsCount}/${projects.length} projects with recent coverage`)
            : archiveStatus === 'loading'
              ? (isNe ? '⏳ पूर्ण समाचार सङ्ग्रह जाँच हुँदैछ…' : '⏳ Checking full news archive...')
              : (isNe
                  ? `🟡 स्थानीय प्रत्यक्ष समाचार मिलान (${formatNumber(projectsWithNewsCount)} परियोजना)`
                  : `🟡 Matched from live feed (${projectsWithNewsCount} projects)`)}
          {' · '}
          {loadingProjects
            ? (isNe ? 'विश्व बैंक समक्रमण हुँदैछ…' : 'Syncing World Bank…')
            : lastSync
              ? (isNe ? `विश्व बैंक समक्रमण: ${formatDate(lastSync, 'ne', { includeTime: true })}` : `WB synced ${lastSync.toLocaleDateString()}`)
              : syncError
                ? (isNe ? `${formatNumber(PROJECT_SOURCE_REGISTRY.length)} आधारभूत स्रोत` : `${PROJECT_SOURCE_REGISTRY.length} baseline sources`)
                : ''}
          {localizedSourcesUsed.length > 0 ? ` (${localizedSourcesUsed.join(', ')})` : ''}
        </span>
        <button
          type="button"
          className="chip"
          onClick={runSync}
          disabled={loadingProjects || archiveStatus === 'loading'}
          style={{ fontSize: '0.68rem', padding: '3px 10px' }}
        >
          ↻ {t('refresh')}
        </button>
      </div>

      <div className="stats-row proj-stats-row">
        <div className="stat-card" style={{ borderTopColor: '#1a6aff' }}>
          <div className="stat-icon">📋</div>
          <div className="stat-val">{formatNumber(stats.total)}</div>
          <div className="stat-lbl">{isNe ? 'कुल परियोजना' : 'Total Projects'}</div>
        </div>
        <div className="stat-card" style={{ borderTopColor: '#2563eb' }}>
          <div className="stat-icon">🚀</div>
          <div className="stat-val">{formatNumber(upcomingProjects.length)}</div>
          <div className="stat-lbl">{isNe ? 'आगामी पाइपलाइन' : 'Upcoming Pipeline'}</div>
        </div>
        <div className="stat-card" style={{ borderTopColor: '#d97706' }}>
          <div className="stat-icon">🔨</div>
          <div className="stat-val">{formatNumber(tabCounts.construction)}</div>
          <div className="stat-lbl">{isNe ? 'सक्रिय / निर्माणाधीन' : 'Active / Building'}</div>
        </div>
        <div className="stat-card" style={{ borderTopColor: '#10b981' }}>
          <div className="stat-icon">📰</div>
          <div className="stat-val">{formatNumber(projectsWithNewsCount)}</div>
          <div className="stat-lbl">{isNe ? 'समाचार जोडिएका' : 'With Live News'}</div>
        </div>
        <div className="stat-card" style={{ borderTopColor: '#DC143C' }}>
          <div className="stat-icon">💵</div>
          <div className="stat-val" style={{ fontSize: 'clamp(1.05rem, 1.4vw, 1.38rem)', whiteSpace: 'nowrap' }}>{budgetPrimary}</div>
          <div className="stat-lbl">{isNe ? 'कुल लगानी' : 'Total Investment'}</div>
          {budgetSecondary && (
            <div style={{ fontSize: '0.62rem', color: 'var(--text-4)', marginTop: 2 }}>
              {budgetSecondary} {isNe ? 'अभिलेखित' : 'tracked'}
            </div>
          )}
        </div>
        <div className="stat-card" style={{ borderTopColor: '#7c3aed' }}>
          <div className="stat-icon">⚡</div>
          <div className="stat-val" style={{ fontSize: 'clamp(1.05rem, 1.4vw, 1.38rem)', whiteSpace: 'nowrap' }}>{hydroPipeline}</div>
          <div className="stat-lbl">{isNe ? 'जलविद्युत क्षमता' : 'Hydro Pipeline'}</div>
        </div>
      </div>

      {/* View Tab Pill Strip */}
      <nav className="proj-tabs-bar" aria-label={isNe ? 'परियोजना वर्गहरू' : 'Project views'}>
        {VIEW_TABS.map((id) => {
          const isActive = viewTab === id;
          return (
            <button
              key={id}
              type="button"
              className={`proj-tab-pill${isActive ? ' active' : ''}`}
              onClick={() => setViewTab(id)}
            >
              <span>{tabLabels[id]}</span>
              <span className="proj-tab-count">{formatNumber(tabCounts[id])}</span>
            </button>
          );
        })}
      </nav>

      {/* Upcoming Projects Pipeline Spotlight */}
      {showPipelineSpotlight && upcomingProjects.length > 0 && (
        <section className="proj-pipeline-section" aria-label={isNe ? 'आगामी परियोजना पाइपलाइन' : 'Upcoming projects pipeline'}>
          <div className="proj-pipeline-head">
            <div>
              <div className="proj-pipeline-title">
                🚀 {isNe ? 'आगामी परियोजना पाइपलाइन र प्रगति' : 'Upcoming Projects Pipeline & Progress'}
              </div>
              <div className="proj-pipeline-sub">
                {isNe
                  ? 'प्रस्तावित तथा तयारी चरणका राष्ट्रिय गौरव र रणनीतिक परियोजनाहरू'
                  : 'Planned flagship national pride & strategic projects across Nepal with readiness stage and latest news.'}
              </div>
            </div>
            {viewTab !== 'upcoming' && (
              <button
                type="button"
                className="chip"
                onClick={() => setViewTab('upcoming')}
                style={{ fontSize: '0.7rem', padding: '4px 10px', whiteSpace: 'nowrap' }}
              >
                {isNe ? `सबै ${formatNumber(upcomingProjects.length)} हेर्नुहोस् →` : `View all ${upcomingProjects.length} →`}
              </button>
            )}
          </div>
          <div className="proj-pipeline-strip">
            {upcomingProjects.slice(0, viewTab === 'upcoming' ? 12 : 6).map((rawProj) => {
              const proj = localizeProject(rawProj, isNe);
              const cov = coverageById[String(rawProj.id)];
              const latestHit = cov?.articles?.[0] ? localizeArticle(cov.articles[0]) : null;
              return (
                <div
                  key={`pipe-${rawProj.id}`}
                  className="proj-pipeline-card"
                  onClick={() => setSelected(rawProj.id)}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                    <div className="proj-pipeline-name">{proj.name}</div>
                    <span className="proj-pipeline-pct">{formatNumber(rawProj.spent || 0)}%</span>
                  </div>
                  <div className="proj-pipeline-meta">
                    <span>{proj.capacity}</span>
                    <span>·</span>
                    <span>{proj.budget}</span>
                    <span>·</span>
                    <span>{proj.startYearLabel || rawProj.startYear}–{proj.endYearLabel || rawProj.endYear}</span>
                  </div>
                  <StageStepper stage={inferReadinessStage(rawProj)} isNe={isNe} color="#2563eb" />
                  {latestHit ? (
                    <a
                      href={latestHit.link || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="proj-pipeline-news"
                    >
                      📰 {latestHit.title}
                    </a>
                  ) : (
                    <div className="proj-pipeline-none">
                      {isNe ? 'नयाँ समाचार प्रतीक्षामा' : 'Awaiting fresh news coverage'}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Search + Sector + Priority Filters */}
      <div className="card mb-4">
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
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
                type="button"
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
                type="button"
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
        </div>
      </div>

      {/* Main Projects Grid */}
      <div className="projects-grid">
        {filtered.map((rawProj) => {
          const proj = localizeProject(rawProj, isNe);
          const sm = statusMeta[rawProj.status] || statusMeta.ongoing;
          const isOpen = selected === rawProj.id;
          const cov = coverageById[String(rawProj.id)];
          const matchedArticles = (cov?.articles || []).map((a) => localizeArticle(a));
          const previewNews = matchedArticles.slice(0, 2);
          const reported = cov?.reportedProgress || null;
          const timeline = Array.isArray(proj.timeline) ? proj.timeline : [];
          const provShort = isNe
            ? (proj.provinceLabel || localizeProvince(rawProj.province, 'ne'))
            : rawProj.province.replace('Province No. ', 'P');

          return (
            <div
              key={rawProj.id}
              className="card"
              style={{ borderTop: `3px solid ${sm.color}`, cursor: 'pointer', transition: 'all 0.2s', display: 'flex', flexDirection: 'column' }}
              onClick={() => setSelected(isOpen ? null : rawProj.id)}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 }}>
                <div style={{ flex: 1, minWidth: 0, paddingRight: 8 }}>
                  <div style={{ fontWeight: 800, fontSize: '0.88rem', color: 'var(--text-1)', lineHeight: 1.38, marginBottom: 5 }}>
                    {proj.name}
                  </div>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    <span style={{
                      fontSize: '0.62rem', fontWeight: 700, padding: '2px 7px', borderRadius: 8,
                      background: sm.bg, color: sm.color, border: `1px solid ${sm.color}35`,
                    }}>
                      ● {sm.label}
                    </span>
                    <span style={{
                      fontSize: '0.62rem', color: 'var(--text-3)', padding: '2px 6px',
                      background: 'var(--bg-raised)', borderRadius: 6, border: '1px solid var(--border)',
                    }}>
                      {proj.sectorLabel || proj.sector}
                    </span>
                    {rawProj.priority === 'National Pride' && (
                      <span style={{
                        fontSize: '0.62rem', fontWeight: 700, padding: '2px 6px',
                        background: 'rgba(220,20,60,0.09)', color: '#DC143C',
                        borderRadius: 6, border: '1px solid rgba(220,20,60,0.3)',
                      }}>
                        ★ {isNe ? 'राष्ट्रिय गौरव' : 'National Pride'}
                      </span>
                    )}
                    {matchedArticles.length > 0 && (
                      <span className="proj-news-pill">
                        📰 {formatNumber(matchedArticles.length)} {isNe ? 'समाचार' : `${matchedArticles.length === 1 ? 'article' : 'articles'}`}
                      </span>
                    )}
                    {reported && (
                      <a
                        href={reported.link || '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="proj-reported-badge"
                        title={isNe ? 'समाचारमा उल्लेखित प्रगति' : 'Completion reported in news article'}
                      >
                        📈 {isNe ? `समाचार: ${formatNumber(reported.percent)}%` : `News reports ${reported.percent}%`}
                      </a>
                    )}
                    {rawProj.source === 'World Bank Projects API' && (
                      <span style={{
                        fontSize: '0.62rem', fontWeight: 700, padding: '2px 6px',
                        background: 'rgba(59,130,246,0.12)', color: 'var(--royal-light)',
                        borderRadius: 6, border: '1px solid rgba(59,130,246,0.35)',
                      }}>
                        ● {isNe ? 'प्रत्यक्ष विश्व बैंक' : 'Live WB'}
                      </span>
                    )}
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontWeight: 900, fontSize: '0.96rem', color: 'var(--crimson)' }}>{proj.budget}</div>
                  <div style={{ fontSize: '0.6rem', color: 'var(--text-4)' }}>{isNe ? 'बजेट' : 'Budget'}</div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 14, fontSize: '0.7rem', color: 'var(--text-3)', marginBottom: 10, flexWrap: 'wrap' }}>
                <span>📍 {proj.districtLabel || proj.district}</span>
                <span>🏛️ {proj.agency}</span>
                <span>📅 {proj.startYearLabel || proj.startYear}–{proj.endYearLabel || proj.endYear}</span>
              </div>

              <div style={{ marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.68rem', marginBottom: 4 }}>
                  <span style={{ color: 'var(--text-3)' }}>
                    {isUpcomingProject(rawProj) ? (isNe ? 'तयारी प्रगति' : 'Readiness Progress') : (isNe ? 'प्रगति' : 'Progress')}
                  </span>
                  <span style={{ fontWeight: 800, color: sm.color }}>{formatNumber(proj.spent)}%</span>
                </div>
                <div style={{ height: 7, background: 'var(--bg-raised)', borderRadius: 4, overflow: 'hidden' }}>
                  <div style={{
                    height: '100%', borderRadius: 4, transition: 'width 0.8s ease',
                    width: `${proj.spent}%`,
                    background: proj.spent >= 90 ? '#059669' : sm.color,
                  }} />
                </div>
              </div>

              <div style={{ fontSize: '0.72rem', color: 'var(--text-3)', marginBottom: 10 }}>
                <strong style={{ color: 'var(--text-2)' }}>{isNe ? 'क्षमता:' : 'Capacity:'}</strong> {proj.capacity} &nbsp;|&nbsp;
                <strong style={{ color: 'var(--text-2)' }}>{isNe ? 'प्रदेश:' : 'Province:'}</strong> {provShort}
              </div>

              {/* Direct Latest Coverage preview on EVERY card */}
              <div className="proj-news-preview">
                <div className="proj-news-preview-head">
                  <span>📰 {isNe ? 'हालका समाचार अद्यावधिक' : 'Latest Coverage'}</span>
                  {cov?.latestDate && (
                    <span style={{ color: 'var(--text-4)', fontWeight: 600 }}>
                      {formatShortDate(cov.latestDate, isNe)}
                    </span>
                  )}
                </div>
                {previewNews.length > 0 ? (
                  previewNews.map((a) => (
                    <a
                      key={a.id}
                      href={a.link || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="proj-news-link"
                    >
                      <span className="proj-news-title">{a.title}</span>
                      <span className="proj-news-meta">{a.source} · {formatShortDate(a.date, isNe)}</span>
                    </a>
                  ))
                ) : (
                  <div className="proj-news-empty">
                    {isNe ? 'हालसम्म मिल्दो समाचार भेटिएको छैन।' : 'No recent news matched yet.'}
                  </div>
                )}
              </div>

              {isOpen && (
                <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border)', animation: 'msgIn 0.2s ease' }}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-2)', lineHeight: 1.65, marginBottom: 8 }}>
                    {proj.description}
                  </div>
                  {isUpcomingProject(rawProj) && (
                    <div style={{ marginBottom: 10 }}>
                      <StageStepper stage={inferReadinessStage(rawProj)} isNe={isNe} color={sm.color} />
                    </div>
                  )}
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
                    fontSize: '0.74rem', color: 'var(--text-2)', lineHeight: 1.65,
                  }}>
                    <strong style={{ color: sm.color, marginBottom: 6, display: 'block' }}>
                      📅 {isNe ? 'प्रगति समयरेखा:' : 'Milestones & Timeline:'}
                    </strong>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {timeline.length ? timeline.map((event, idx) => (
                        <div key={idx} style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                          <span style={{ fontWeight: 800, color: 'var(--text-3)', fontSize: '0.65rem', padding: '1px 5px', background: 'var(--bg-surface)', borderRadius: 4, flexShrink: 0 }}>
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

                  {matchedArticles.length > 0 && (
                    <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px dashed var(--border)' }}>
                      <div style={{ fontSize: '0.69rem', fontWeight: 700, color: 'var(--text-2)', marginBottom: 6 }}>
                        📰 {isNe ? `सबै सम्बन्धित समाचार (${formatNumber(matchedArticles.length)})` : `All Related Archive Coverage (${matchedArticles.length})`}
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {matchedArticles.map((a) => (
                          <a
                            key={a.id}
                            href={a.link || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="proj-drawer-news-row"
                          >
                            <span className="proj-news-tag">{isNe ? 'समाचार' : 'NEWS'}</span>
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontSize: '0.74rem', color: 'var(--royal-light)', fontWeight: 600, lineHeight: 1.38 }}>
                                {a.title}
                              </div>
                              <div style={{ fontSize: '0.63rem', color: 'var(--text-4)' }}>
                                {a.source} · {formatShortDate(a.date, isNe)}
                              </div>
                            </div>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div style={{ fontSize: '0.65rem', color: 'var(--text-4)', marginTop: 8, textAlign: 'right' }}>
                {isOpen ? (isNe ? 'कम देखाउनुहोस्' : 'Less') : (isNe ? 'थप विवरण र समाचार' : 'More details & news')}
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
