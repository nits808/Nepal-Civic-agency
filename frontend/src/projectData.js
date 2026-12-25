
const WORLD_BANK_PROJECTS_URL =
  'https://search.worldbank.org/api/v2/projects?format=json&countrycode_exact=NP&rows=25&os=0&sort=boardapprovaldate&order=desc';

export const PROJECT_SOURCE_REGISTRY = [
  {
    id: 'worldbank-nepal',
    name: 'World Bank Projects API',
    type: 'open-data',
    url: 'https://projects.worldbank.org/en/projects-operations/projects-list?countrycode_exact=NP',
    coverage: 'National',
    note: 'Live official World Bank Nepal projects feed (proxied via /api/rss).',
  },
  {
    id: 'ppmo-ocp',
    name: 'PPMO Procurement (OCP registry)',
    type: 'procurement',
    url: 'https://data.open-contracting.org/en/publication/36',
    coverage: 'National',
    note: 'Historic procurement dataset (2016-2018).',
  },
  {
    id: 'ppmo-ppip',
    name: 'PPMO PPTIN Portal',
    type: 'procurement',
    url: 'http://ppip.gov.np/downloads',
    coverage: 'National',
    note: 'Procurement downloads referenced by the OCP registry.',
  },
];

const REQUEST_TIMEOUT = 9000;

async function fetchJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonViaProxy(url) {
  return fetchJson(`/api/rss?url=${encodeURIComponent(url)}`);
}

function pickValue(row, keys) {
  for (const key of keys) {
    const val = row?.[key];
    if (val === undefined || val === null) continue;
    if (typeof val === 'string' && val.trim().length === 0) continue;
    return val;
  }
  return undefined;
}

function parseNumber(val) {
  if (val === undefined || val === null) return null;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val !== 'string') return null;
  const cleaned = val.replace(/[, ]/g, '').replace(/[^\d.\-]/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function inferCurrency(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const v = raw.toLowerCase();
  if (v.includes('$') || v.includes('usd')) return 'USD';
  if (v.includes('rs') || v.includes('npr') || v.includes('रु')) return 'NPR';
  return null;
}

function parseBudgetWithUnits(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const base = parseNumber(raw);
  if (!Number.isFinite(base)) return null;
  const lower = raw.toLowerCase();
  let scale = 1;
  if (lower.includes('b')) scale = 1_000_000_000;
  else if (lower.includes('m')) scale = 1_000_000;
  return { value: base * scale, currency: inferCurrency(raw) };
}

function formatBudget(value, currency) {
  if (!Number.isFinite(value)) return 'TBD';
  const unit = currency || '';
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) {
    return `${unit ? unit + ' ' : ''}${(value / 1_000_000_000).toFixed(1)}B`;
  }
  if (abs >= 1_000_000) {
    return `${unit ? unit + ' ' : ''}${(value / 1_000_000).toFixed(1)}M`;
  }
  return `${unit ? unit + ' ' : ''}${value.toLocaleString()}`;
}

function parseYear(val) {
  if (!val) return null;
  if (typeof val === 'number') return val;
  const match = String(val).match(/(19|20)\d{2}/);
  return match ? Number(match[0]) : null;
}

function mapStatus(raw) {
  if (!raw) return null;
  const v = String(raw).toLowerCase();
  if (v.includes('operat') || v.includes('complete') || v.includes('commission')) return 'operating';
  if (v.includes('construct') || v.includes('implement') || v.includes('work')) return 'construction';
  if (v.includes('plan') || v.includes('design') || v.includes('feasibility')) return 'planning';
  if (v.includes('stalled') || v.includes('delay') || v.includes('halt')) return 'stalled';
  if (v.includes('ongoing') || v.includes('active')) return 'ongoing';
  return null;
}

function normalizeProject(row, source, idx = 0) {
  const name = pickValue(row, [
    'project',
    'project_name',
    'project title',
    'project_title',
    'name',
    'title',
    'scheme',
    'program',
  ]);
  if (!name) return null;

  const budgetRaw = pickValue(row, [
    'budget',
    'total_cost',
    'project_cost',
    'estimated_cost',
    'cost',
    'amount',
    'allocation',
    'contract_value',
    'contract amount',
  ]);
  const currency = inferCurrency(typeof budgetRaw === 'string' ? budgetRaw : '');
  const budgetValue = parseNumber(budgetRaw);
  const budget = budgetValue ? formatBudget(budgetValue, currency || 'NPR') : 'TBD';

  const status = mapStatus(pickValue(row, ['status', 'stage', 'phase', 'progress_status'])) || 'ongoing';

  const sector = pickValue(row, ['sector', 'category', 'type', 'subsector', 'sub_sector']) || 'General';
  const province = pickValue(row, ['province', 'state', 'region']) || 'National';
  const district = pickValue(row, ['district', 'location', 'site', 'address']) || 'Multiple';
  const agency = pickValue(row, ['agency', 'ministry', 'department', 'office', 'implementing_agency', 'authority']) || 'Govt/Agency';

  const startYear = parseYear(pickValue(row, ['start', 'start_year', 'start_date', 'commencement']));
  const endYear = parseYear(pickValue(row, ['end', 'end_year', 'completion', 'end_date', 'target_year']));

  const capacity = pickValue(row, ['capacity', 'output', 'length', 'size']) || 'TBD';

  const spentRaw = pickValue(row, ['progress', 'completion', 'percent_complete', 'progress_percent', 'spent']);
  let spent = parseNumber(spentRaw);
  if (!Number.isFinite(spent)) spent = 0;
  if (spent > 100) spent = Math.min(100, spent);

  const description =
    pickValue(row, ['description', 'details', 'remarks', 'summary']) ||
    'Open data record. Refer to the source portal for full documentation.';

  const priority = pickValue(row, ['priority', 'classification']) || 'Standard';

  return {
    id: `${source.id}-${idx}`,
    name: String(name).trim(),
    sector: String(sector).trim(),
    capacity: String(capacity).trim(),
    budget,
    budgetValue,
    budgetCurrency: currency || (budgetValue ? 'NPR' : null),
    spent,
    status,
    priority: String(priority).trim(),
    province: String(province).trim(),
    district: String(district).trim(),
    startYear: startYear || 2000,
    endYear: endYear || 2030,
    agency: String(agency).trim(),
    description: String(description).trim(),
    timeline: [],
    source: source.name,
  };
}

function normalizeRows(rows, source) {
  if (!Array.isArray(rows)) return [];
  const projects = [];
  rows.forEach((row, idx) => {
    const proj = normalizeProject(row, source, idx);
    if (proj) projects.push(proj);
  });
  return projects;
}

function mapWorldBankStatus(raw) {
  const v = String(raw || '').toLowerCase();
  if (v.includes('closed') || v.includes('completed')) return 'operating';
  if (v.includes('pipeline')) return 'planning';
  if (v.includes('dropped') || v.includes('cancelled')) return 'stalled';
  return 'ongoing';
}

function inferWorldBankSector(name) {
  const n = String(name || '').toLowerCase();
  if (/hydro|power|electric|energy|grid|transmission/.test(n)) return 'Hydro Energy';
  if (/road|bridge|highway|transport|corridor|connectivity/.test(n)) return 'Roads';
  if (/rail|metro/.test(n)) return 'Rail';
  if (/airport|aviation/.test(n)) return 'Aviation';
  if (/water|irrigation|sanitation|drainage/.test(n)) return 'Water Supply';
  if (/urban|municipal|resilience|housing|city/.test(n)) return 'Urban Dev';
  if (/digital|telecom|broadband|ict|tech/.test(n)) return 'IT/Telecom';
  return 'Development';
}

function formatUsdShort(num) {
  if (!Number.isFinite(num) || num <= 0) return 'TBD';
  if (num >= 1_000_000_000) return `USD ${(num / 1_000_000_000).toFixed(2)}B`;
  if (num >= 1_000_000) return `USD ${(num / 1_000_000).toFixed(0)}M`;
  return `USD ${Math.round(num).toLocaleString()}`;
}

function normalizeWorldBankProject(p) {
  if (!p?.id || !p?.project_name) return null;
  const amtNum = parseNumber(p.totalamt || p.totalcommamt);
  const approvalDate = p.boardapprovaldate ? new Date(p.boardapprovaldate) : null;
  const closingDate = p.closingdate ? new Date(p.closingdate) : null;
  const startYear = approvalDate && !Number.isNaN(approvalDate.getTime()) ? approvalDate.getFullYear() : '—';
  const endYear = closingDate && !Number.isNaN(closingDate.getTime()) ? closingDate.getFullYear() : '—';
  const status = mapWorldBankStatus(p.status);
  const sector = inferWorldBankSector(p.project_name);
  const approvedLabel = approvalDate && !Number.isNaN(approvalDate.getTime())
    ? approvalDate.toISOString().slice(0, 10)
    : 'N/A';

  let spent = 45;
  if (status === 'operating') spent = 100;
  else if (status === 'planning') spent = 10;
  else if (status === 'stalled') spent = 0;
  else if (approvalDate && closingDate && closingDate > approvalDate) {
    const pct = ((Date.now() - approvalDate.getTime()) / (closingDate.getTime() - approvalDate.getTime())) * 100;
    spent = Math.round(Math.max(5, Math.min(95, pct)));
  }

  return {
    id: `wb-${p.id}`,
    name: p.project_name,
    sector,
    priority: amtNum && amtNum >= 100_000_000 ? 'Strategic' : 'Standard',
    capacity: p.prodlinetext || 'National',
    budget: formatUsdShort(amtNum),
    budgetValue: amtNum || null,
    budgetCurrency: 'USD',
    spent,
    status,
    province: 'National',
    district: 'National',
    startYear,
    endYear,
    agency: p.impagency || 'Govt of Nepal / World Bank',
    description: `World Bank Nepal project (${p.id}) — status: ${p.status || 'Active'}.`,
    source: 'World Bank Projects API',
    url: p.url || `https://projects.worldbank.org/en/projects-operations/project-detail/${p.id}`,
    timeline: [
      { date: approvedLabel, text: `Board approved (${formatUsdShort(amtNum)}) — ${p.status || 'Active'}.` },
      ...(closingDate && !Number.isNaN(closingDate.getTime())
        ? [{ date: closingDate.toISOString().slice(0, 10), text: 'Scheduled closing date.' }]
        : []),
    ],
  };
}

export function buildLocalProjectCoverage(projects = [], articles = []) {
  const byProject = {};
  const devMap = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9' };
  const toAscii = (s) => String(s || '').replace(/[०-९]/g, (d) => devMap[d] ?? d);
  const esc = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const mkRe = (p) => new RegExp(`(?<![\\p{L}\\p{N}])${esc(p)}(?![\\p{L}\\p{N}])`, 'iu');

  const extractPct = (t, d) => {
    const progCtx = /(?:progress|complete|completed|completion|physical|achieved|reached|reaches|stands at|nearly|प्रगति|सम्पन्न|पूरा|निर्माण)/i;
    const rejCtx = /(?<![\p{L}\p{N}])(?:tax|inflation|interest|rate|tariff|discount|equity|stake|share|royalty|subsidy|gdp|payment|payments|usage|users|riders|drivers|कर|ब्याज|सेयर|रोयल्टी|भुक्तानी)(?![\p{L}\p{N}])/iu;
    for (const raw of [t, d]) {
      if (!raw) continue;
      const txt = toAscii(raw);
      const re = /(\d{1,3}(?:\.\d{1,2})?)\s*(?:%|percent|per cent|प्रतिशत)/gi;
      let m;
      while ((m = re.exec(txt)) !== null) {
        const val = Number(m[1]);
        if (!Number.isFinite(val) || val < 1 || val > 100) continue;
        const win = txt.slice(Math.max(0, m.index - 45), Math.min(txt.length, m.index + m[0].length + 45));
        if (progCtx.test(win) && !rejCtx.test(win)) {
          return { percent: Math.round(val), raw: `${Math.round(val)}%` };
        }
      }
    }
    return null;
  };

  for (const proj of projects) {
    const phrases = Array.isArray(proj.matchPhrases) && proj.matchPhrases.length > 0
      ? proj.matchPhrases
      : [proj.name].filter(Boolean);
    const exRes = (Array.isArray(proj.excludeTerms) ? proj.excludeTerms : []).map(mkRe);
    const ctxRes = (Array.isArray(proj.requireContextTerms) ? proj.requireContextTerms : []).map((t) => new RegExp(`(?<![\\p{L}\\p{N}])${esc(t)}s?(?![\\p{L}\\p{N}])`, 'iu'));
    const pRes = phrases.map((p) => ({ phrase: p, re: mkRe(p), multi: /\s|-/.test(p) }));

    const hits = [];
    const seen = new Set();
    let reportedProgress = null;

    for (const a of articles) {
      if (!a || a.province === 'International') continue;
      const fullTitle = `${a.title || ''} ${a.title_ne || ''}`;
      const fullText = `${fullTitle} ${a.description || ''} ${a.description_ne || ''}`;
      if (exRes.some((re) => re.test(fullText))) continue;

      let score = 0;
      let titleHit = false;
      let multiHit = false;
      let matchedPhrase = null;
      for (const { phrase, re, multi } of pRes) {
        if (re.test(fullTitle)) {
          const s = multi ? 12 : 8;
          if (s > score) { score = s; matchedPhrase = phrase; }
          titleHit = true;
          if (multi) multiHit = true;
        } else if (re.test(fullText)) {
          const s = multi ? 6 : 3;
          if (s > score) { score = s; matchedPhrase = phrase; }
          if (multi) multiHit = true;
        }
      }
      if (score === 0) continue;
      if (ctxRes.length > 0 && !(titleHit && multiHit) && !ctxRes.some((re) => re.test(fullText))) continue;
      const hasNe = /[\u0900-\u097f]/.test(matchedPhrase || '');
      if (!titleHit && !multiHit && !hasNe && ctxRes.length === 0) continue;

      const key = String(a.title || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 80) || a.id;
      if (seen.has(key)) continue;
      seen.add(key);

      const pct = extractPct(a.title, a.description) || extractPct(a.title_ne, a.description_ne);
      hits.push({
        score,
        ts: new Date(a.date || 0).getTime() || 0,
        item: {
          ...a,
          matchedPhrase,
          reportedProgress: pct?.percent ?? null,
        },
        pct,
      });
    }

    hits.sort((x, y) => (y.ts !== x.ts ? y.ts - x.ts : y.score - x.score));
    const sliced = hits.slice(0, 6);
    for (const h of sliced) {
      if (!reportedProgress && h.pct) {
        reportedProgress = {
          percent: h.pct.percent,
          raw: h.pct.raw,
          articleId: h.item.id,
          source: h.item.source,
          date: h.item.date,
          link: h.item.link,
        };
        break;
      }
    }

    byProject[String(proj.id)] = {
      totalMatched: sliced.length,
      latestDate: sliced[0]?.item?.date || null,
      reportedProgress,
      articles: sliced.map((h) => h.item),
    };
  }
  return byProject;
}

export async function fetchProjectNewsCoverage(projects = []) {
  const specs = projects
    .filter((p) => p && (p.id !== undefined && p.id !== null) && (p.matchPhrases?.length || p.name))
    .slice(0, 45)
    .map((p) => ({
      id: String(p.id),
      name: p.name,
      phrases: Array.isArray(p.matchPhrases) && p.matchPhrases.length > 0 ? p.matchPhrases : [p.name],
      excludeTerms: Array.isArray(p.excludeTerms) ? p.excludeTerms : [],
      requireContextTerms: Array.isArray(p.requireContextTerms) ? p.requireContextTerms : [],
      district: p.district || '',
    }));
  if (specs.length === 0) return { ok: false, byProject: {} };

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT);
  try {
    const res = await fetch('/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'projects', projects: specs }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data?.ok || !data?.byProject) throw new Error('Invalid coverage payload');
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchProjectsFromSources() {
  const projects = [];
  const sourcesUsed = [];

  try {
    const data = await fetchJsonViaProxy(WORLD_BANK_PROJECTS_URL);
    const map = data?.projects;
    if (map && typeof map === 'object') {
      const items = Object.values(map).map(normalizeWorldBankProject).filter(Boolean);
      if (items.length > 0) {
        projects.push(...items);
        sourcesUsed.push('World Bank Projects API');
      }
    }
  } catch (err) {
    console.warn('[Projects] World Bank sync unavailable:', err?.message);
  }

  return { projects, sourcesUsed };
}

export function computeProjectStats(projects) {
  const totals = {
    total: projects.length,
    operating: 0,
    construction: 0,
    planning: 0,
    ongoing: 0,
    stalled: 0,
    budgetUsd: 0,
    budgetNpr: 0,
    hydroMw: 0,
    roadKm: 0,
  };

  projects.forEach((p) => {
    if (p.status === 'operating') totals.operating += 1;
    if (p.status === 'construction') totals.construction += 1;
    if (p.status === 'planning') totals.planning += 1;
    if (p.status === 'ongoing') totals.ongoing += 1;
    if (p.status === 'stalled') totals.stalled += 1;

    const parsedBudget = Number.isFinite(p.budgetValue) ? null : parseBudgetWithUnits(p.budget);
    const budgetValue = Number.isFinite(p.budgetValue)
      ? p.budgetValue
      : (parsedBudget?.value || null);
    const currency = p.budgetCurrency || parsedBudget?.currency || 'NPR';
    if (Number.isFinite(budgetValue)) {
      if (currency === 'USD') totals.budgetUsd += budgetValue;
      else totals.budgetNpr += budgetValue;
    }

    const cap = String(p.capacity || '').toLowerCase();
    const capNum = parseNumber(cap);
    if (capNum) {
      if (cap.includes('mw') || String(p.sector || '').toLowerCase().includes('hydro')) {
        totals.hydroMw += capNum;
      }
      if (cap.includes('km') && String(p.sector || '').toLowerCase().includes('road')) {
        totals.roadKm += capNum;
      }
    }
  });

  return totals;
}

export function mergeProjects(seed, incoming) {
  const indexByKey = new Map();
  const merged = seed.map((p, idx) => {
    const key = `${p.name}-${p.district}-${p.sector}`.toLowerCase();
    indexByKey.set(key, idx);
    return { ...p };
  });

  incoming.forEach((p) => {
    const key = `${p.name}-${p.district}-${p.sector}`.toLowerCase();
    if (indexByKey.has(key)) {
      const i = indexByKey.get(key);
      const prev = merged[i];
      merged[i] = {
        ...prev,
        ...p,
        // Preserve richer seed metadata when incoming fields are empty
        description: p.description || prev.description,
        agency: p.agency || prev.agency,
        capacity: p.capacity || prev.capacity,
        budget: p.budget || prev.budget,
        spent: Number.isFinite(p.spent) ? p.spent : prev.spent,
        timeline: Array.isArray(p.timeline) && p.timeline.length > 0
          ? [...p.timeline, ...(Array.isArray(prev.timeline) ? prev.timeline : [])].slice(0, 12)
          : prev.timeline,
      };
    } else {
      indexByKey.set(key, merged.length);
      merged.push(p);
    }
  });
  return merged;
}

export const SEED_PROJECTS = [
  // Hydro Energy
  {
    id: 1, name: 'Upper Tamakoshi Hydropower', sector: 'Hydro Energy', priority: 'National Pride', stage: 'operating', readinessStage: 4,
    capacity: '456 MW', budget: 'USD 1.6B', spent: 100, status: 'operating', province: 'Bagmati', district: 'Dolakha', startYear: 2011, endYear: 2021, agency: 'NTDC',
    description: 'Nepal\'s largest domestic hydropower plant, contributing significantly to electricity supply.',
    matchPhrases: ['Upper Tamakoshi', 'Tamakoshi Hydropower', 'माथिल्लो तामाकोशी', 'माथिल्लो तामाकोसी'],
    excludeTerms: ['Tamakoshi V', 'Tamakoshi-V', 'तामाकोशी पाँच'],
    timeline: [
      { date: '2026-04', text: 'Resumed full generation after extensive repairs following late 2024 flood damage.' },
      { date: '2024-09', text: 'Production halted temporarily due to severe flood and landslide damage.' },
      { date: '2021-09', text: 'Plant fully operational.' },
    ],
  },
  {
    id: 2, name: 'Budhigandaki Hydropower', sector: 'Hydro Energy', priority: 'National Pride', stage: 'active', readinessStage: 3,
    capacity: '1200 MW', budget: 'USD 2.5B', spent: 25, status: 'construction', province: 'Bagmati', district: 'Gorkha/Dhading', startYear: 2019, endYear: 2030, agency: 'BKHPC',
    description: 'Under-construction mega reservoir hydro project. Financial structure approved in early 2026.',
    matchPhrases: ['Budhigandaki', 'Budhi Gandaki', 'बूढीगण्डकी', 'बुढीगण्डकी'],
    timeline: [
      { date: '2026-03', text: 'Government approved financial investment structure (70:30 debt-to-equity).' },
      { date: '2025-11', text: 'Contractual disputes resolved; civil works resumed.' },
      { date: '2024-08', text: 'Land acquisition in primary zone finalized.' },
    ],
  },
  {
    id: 3, name: 'Arun III Hydropower', sector: 'Hydro Energy', priority: 'National Pride', stage: 'active', readinessStage: 3,
    capacity: '900 MW', budget: 'USD 1.04B', spent: 65, status: 'construction', province: 'Province No. 1', district: 'Sankhuwasabha', startYear: 2018, endYear: 2027, agency: 'SJVN',
    description: 'India-Nepal joint hydropower project in eastern Nepal.',
    matchPhrases: ['Arun III', 'Arun-III', 'Arun-3', 'Arun 3', 'अरुण तेस्रो', 'अरुण-३'],
    excludeTerms: ['Arunachal', 'Lower Arun', 'Upper Arun'],
    timeline: [
      { date: '2026-04', text: 'Substantial completion of dam, tunnel, and powerhouse structures.' },
      { date: '2026-02', text: 'Electromechanical equipment installation started at the powerhouse.' },
    ],
  },
  {
    id: 25, name: 'Upper Arun Hydropower', sector: 'Hydro Energy', priority: 'National Pride', stage: 'active', readinessStage: 3,
    capacity: '1,063 MW', budget: 'USD 1.3B', spent: 12, status: 'construction', province: 'Province No. 1', district: 'Sankhuwasabha', startYear: 2024, endYear: 2032, agency: 'NEA',
    description: 'Semi-reservoir project advancing with a domestic investment model.',
    matchPhrases: ['Upper Arun', 'माथिल्लो अरुण'],
    excludeTerms: ['Arunachal'],
    timeline: [
      { date: '2026-12', text: 'Six companies expressed interest in Upper Arun and Dudhkoshi hydropower packages.' },
      { date: '2026-03', text: 'Pre-construction 21km access road development underway.' },
      { date: '2026-01', text: 'Financing structure finalized utilizing domestic banks and public shares.' },
    ],
  },
  {
    id: 26, name: 'Lower Arun Hydropower', sector: 'Hydro Energy', priority: 'Strategic', stage: 'upcoming', readinessStage: 2,
    capacity: '669 MW', budget: 'USD 900M', spent: 6, status: 'planning', province: 'Province No. 1', district: 'Sankhuwasabha', startYear: 2026, endYear: 2033, agency: 'SJVN',
    description: 'Downstream cascade project of Arun III.',
    matchPhrases: ['Lower Arun', 'तल्लो अरुण'],
    excludeTerms: ['Arunachal'],
    timeline: [
      { date: '2026-04', text: 'Patel Engineering declared L1 bidder for major civil works.' },
    ],
  },
  {
    id: 41, name: 'Dudhkoshi Storage Hydropower', sector: 'Hydro Energy', priority: 'National Pride', stage: 'upcoming', readinessStage: 2,
    capacity: '670 MW', budget: 'USD 2.8B', spent: 12, status: 'planning', province: 'Province No. 1', district: 'Okhaldhunga/Khotang', startYear: 2026, endYear: 2034, agency: 'NEA',
    description: 'Flagship storage hydroelectric project across Okhaldhunga, Khotang, and Solukhumbu backed by ADB-led multilateral financing.',
    matchPhrases: ['Dudhkoshi', 'Dudh Koshi', 'दुधकोशी', 'दूधकोशी'],
    requireContextTerms: ['hydro', 'hydropower', 'storage', 'power', 'project', 'megawatt', 'MW', 'जलविद्युत', 'आयोजना'],
    timeline: [
      { date: '2026-12', text: 'Six companies expressed interest in Upper Arun and Dudhkoshi hydropower development.' },
      { date: '2026-06', text: 'Multilateral financing framework advancing with ADB, AIIB, and co-financiers.' },
    ],
  },
  {
    id: 42, name: 'West Seti Hydropower', sector: 'Hydro Energy', priority: 'National Pride', stage: 'upcoming', readinessStage: 2,
    capacity: '800 MW', budget: 'USD 1.4B', spent: 15, status: 'planning', province: 'Sudurpashchim', district: 'Doti/Bajhang', startYear: 2025, endYear: 2034, agency: 'NHPC/IBN',
    description: 'Major reservoir hydropower project in Sudurpashchim Province. DPR and EIA finalized; Project Development Agreement (PDA) pending.',
    matchPhrases: ['West Seti', 'पश्चिम सेती'],
    excludeTerms: ['election', 'hot seats', 'winners'],
    timeline: [
      { date: '2026-08', text: 'DPR and Environmental Impact Assessment finalized under NHPC survey license.' },
      { date: '2026-04', text: 'PDA and transmission line modalities under Investment Board Nepal review.' },
    ],
  },
  {
    id: 43, name: 'Upper Karnali Hydropower', sector: 'Hydro Energy', priority: 'Strategic', stage: 'stalled', readinessStage: 2,
    capacity: '900 MW', budget: 'USD 1.5B', spent: 10, status: 'stalled', province: 'Karnali', district: 'Surkhet/Dailekh', startYear: 2014, endYear: 2034, agency: 'GMR',
    description: 'Export-oriented hydropower project awaiting final financial closure and cross-border Power Purchase Agreements.',
    matchPhrases: ['Upper Karnali', 'माथिल्लो कर्णाली', 'माथिल्लो कर्णाली जलविद्युत'],
    timeline: [
      { date: '2026-05', text: 'Financial closure and cross-border PPA negotiations continue with prolonged delays.' },
    ],
  },
  {
    id: 44, name: 'Pancheshwar Multipurpose Project', sector: 'Hydro Energy', priority: 'National Pride', stage: 'upcoming', readinessStage: 1,
    capacity: '4,800 MW', budget: 'USD 5.0B', spent: 8, status: 'planning', province: 'Sudurpashchim', district: 'Baitadi/Dadeldhura', startYear: 2025, endYear: 2038, agency: 'PDA/IBN',
    description: 'Bi-national Mahakali River multipurpose hydropower and irrigation project between Nepal and India.',
    matchPhrases: ['Pancheshwar', 'पञ्चेश्वर', 'पंचेश्वर'],
    timeline: [
      { date: '2026-11', text: 'Nepal and India Prime Ministers agreed to finalize the Pancheshwar DPR.' },
    ],
  },
  {
    id: 45, name: 'Tamakoshi V Hydropower', sector: 'Hydro Energy', priority: 'Strategic', stage: 'active', readinessStage: 3,
    capacity: '99.8 MW', budget: 'USD 165M', spent: 30, status: 'construction', province: 'Bagmati', district: 'Dolakha', startYear: 2023, endYear: 2028, agency: 'NEA',
    description: 'Cascade hydropower project utilizing tailrace discharge from Upper Tamakoshi in Dolakha district.',
    matchPhrases: ['Tamakoshi V', 'Tamakoshi-V', 'Tamakoshi 5', 'तामाकोशी पाँच', 'तामाकोशी-५'],
    timeline: [
      { date: '2026-11', text: 'Overall project construction reached 30% completion.' },
    ],
  },
  {
    id: 46, name: 'Tamor Hydropower Station', sector: 'Hydro Energy', priority: 'Strategic', stage: 'active', readinessStage: 3,
    capacity: '285 MW', budget: 'USD 520M', spent: 22, status: 'construction', province: 'Province No. 1', district: 'Taplejung/Panchthar', startYear: 2024, endYear: 2029, agency: 'Tamor Energy',
    description: 'Peaking run-of-river project in Koshi Province using a Tunnel Boring Machine (TBM) for its 9.1 km headrace tunnel.',
    matchPhrases: ['Tamor Hydropower', 'Tamor Hydro', 'Tamor Reservoir', 'Super Tamor', 'तमोर जलविद्युत'],
    timeline: [
      { date: '2026-08', text: 'Tunnel Boring Machine launched ahead of schedule on 9.1 km headrace tunnel.' },
    ],
  },

  // Transport, Roads & Tunnels
  {
    id: 6, name: 'Kathmandu-Terai Fast Track', sector: 'Roads', priority: 'National Pride', stage: 'active', readinessStage: 3,
    capacity: '72.5 km', budget: 'USD 1.1B', spent: 45, status: 'construction', province: 'Bagmati', district: 'Lalitpur/Makwanpur', startYear: 2017, endYear: 2027, agency: 'Nepal Army',
    description: 'Expressway managed by Nepali Army. Deadline extended to mid-April 2027.',
    matchPhrases: ['Kathmandu-Terai Fast Track', 'Fast Track expressway', 'Terai Fast Track', 'काठमाडौँ-तराई फास्ट ट्र्याक', 'काठमाडौँ-तराई द्रुतमार्ग', 'तराई द्रुतमार्ग', 'नेपाली सेना द्रुतमार्ग'],
    excludeTerms: ['Santa', 'Christmas', 'नेम्वाङ', 'बालेन्द्र एक्सप्रेस'],
    timeline: [
      { date: '2026-04', text: 'Physical progress reached 45%. Over 54% work remaining.' },
      { date: '2026-03', text: 'Breakthrough achieved on Lendanda and Dhedre major tunnels.' },
    ],
  },
  {
    id: 8, name: 'Mid-Hill Highway', sector: 'Roads', priority: 'National Pride', stage: 'active', readinessStage: 3,
    capacity: '1,776 km', budget: 'USD 800M', spent: 82, status: 'construction', province: 'National', district: 'Multiple', startYear: 2013, endYear: 2027, agency: 'DoR',
    description: 'East-west highway connecting hilly districts.',
    matchPhrases: ['Mid-Hill Highway', 'Mid Hill Highway', 'Pushpalal Highway', 'मध्यपहाडी लोकमार्ग', 'पुष्पलाल लोकमार्ग'],
    timeline: [
      { date: '2026-04', text: 'Physical progress reported at 81.73%.' },
    ],
  },
  {
    id: 9, name: 'Postal Highway (Hulaki)', sector: 'Roads', priority: 'National Pride', stage: 'active', readinessStage: 3,
    capacity: '1,027 km', budget: 'USD 500M', spent: 74, status: 'construction', province: 'Madhesh', district: 'Multiple Terai', startYear: 2015, endYear: 2027, agency: 'DoR',
    description: 'Southern belt road improving Terai connectivity.',
    matchPhrases: ['Postal Highway', 'Hulaki Highway', 'Hulaki Road', 'हुलाकी राजमार्ग', 'हुलाकी सडक'],
    timeline: [
      { date: '2026-12', text: 'Road safety upgrades highlighted along newly widened Bardiya Postal Highway section.' },
      { date: '2026-04', text: 'Overall physical progress reported at 74.35%.' },
    ],
  },
  {
    id: 7, name: 'Nagdhunga Tunnel', sector: 'Roads', priority: 'Strategic', stage: 'active', readinessStage: 4,
    capacity: '2.68 km', budget: 'USD 108M', spent: 97, status: 'construction', province: 'Bagmati', district: 'Kathmandu', startYear: 2019, endYear: 2026, agency: 'DoR',
    description: 'Twin-tube highway tunnel entering final commissioning and operations.',
    matchPhrases: ['Nagdhunga Tunnel', 'Nagdhunga-Sisnekhola', 'Nagdhunga', 'नागढुङ्गा सुरुङ', 'सिस्नेखोला'],
    requireContextTerms: ['tunnel', 'road', 'toll', 'traffic', 'highway', 'सुरुङ', 'सडक', 'टोल'],
    timeline: [
      { date: '2026-05', text: 'Scheduled for trial operations in the second week of May.' },
      { date: '2026-04', text: 'Yusin-ART JV selected for tunnel management; toll rates published in Gazette.' },
    ],
  },
  {
    id: 40, name: 'Siddhababa Tunnel', sector: 'Roads', priority: 'National Pride', stage: 'active', readinessStage: 3,
    capacity: '1.13 km', budget: 'NPR 7.3B', spent: 70, status: 'construction', province: 'Lumbini', district: 'Palpa', startYear: 2022, endYear: 2027, agency: 'CSCEC/DoR',
    description: 'Twin-lane rockfall-bypass tunnel on the Siddhartha Highway (Butwal–Palpa section). Trial window pushed to early 2027 after monsoon disruptions.',
    matchPhrases: ['Siddhababa Tunnel', 'Siddhababa', 'सिद्धबाबा सुरुङ', 'सिद्धबाबा'],
    requireContextTerms: ['tunnel', 'highway', 'siddhartha', 'palpa', 'butwal', 'सुरुङ', 'राजमार्ग'],
    timeline: [
      { date: '2026-10', text: 'Physical progress crossed 70%; trial operations targeted for mid-January 2027.' },
      { date: '2025-01', text: 'Main tunnel breakthrough achieved along Siddhartha Highway.' },
    ],
  },
  {
    id: 49, name: 'Chandragiri–Chitlang–Palung–Chitwan Expressway', sector: 'Roads', priority: 'Strategic', stage: 'upcoming', readinessStage: 1,
    capacity: '~82 km', budget: 'NPR 221B', spent: 3, status: 'planning', province: 'Bagmati', district: 'Kathmandu/Chitwan', startYear: 2026, endYear: 2035, agency: 'DoR/PPP',
    description: 'Proposed strategic fast-track corridor showcased for PPP / Hybrid Annuity Model investment connecting Kathmandu and Chitwan.',
    matchPhrases: ['Chandragiri-Chitlang', 'Chitlang-Palung', 'Palung-Chitwan', 'चन्द्रागिरि-चित्लाङ'],
    timeline: [
      { date: '2026-09', text: 'Highlighted as a flagship PPP/HAM expressway proposal at Nepal Infrastructure Summit.' },
    ],
  },
  {
    id: 50, name: 'Butwal–Pokhara Expressway', sector: 'Roads', priority: 'Strategic', stage: 'upcoming', readinessStage: 1,
    capacity: '~120 km', budget: 'NPR 80B', spent: 3, status: 'planning', province: 'Gandaki', district: 'Rupandehi/Kaski', startYear: 2026, endYear: 2034, agency: 'DoR/PPP',
    description: 'Proposed expressway linking Lumbini economic corridor and Pokhara tourism hub.',
    matchPhrases: ['Butwal-Pokhara Expressway', 'Butwal Pokhara Expressway', 'बुटवल-पोखरा द्रुतमार्ग'],
    timeline: [
      { date: '2026-09', text: 'Pitched under Hybrid Annuity Model (HAM) for private-sector participation.' },
    ],
  },
  {
    id: 51, name: 'Daunne Tunnel Route', sector: 'Roads', priority: 'Strategic', stage: 'upcoming', readinessStage: 1,
    capacity: '~4 km', budget: 'NPR 10B', spent: 4, status: 'planning', province: 'Lumbini', district: 'Nawalparasi', startYear: 2026, endYear: 2031, agency: 'DoR',
    description: 'Proposed bottleneck-relief tunnel bypassing landslide-prone Daunne section along the East-West Highway.',
    matchPhrases: ['Daunne Tunnel', 'Daunne road', 'दाउन्ने सुरुङ'],
    timeline: [
      { date: '2026-09', text: 'Prioritized in national tunnel pipeline to ease East-West Highway congestion.' },
    ],
  },
  {
    id: 27, name: 'East-West Railway', sector: 'Rail', priority: 'National Pride', stage: 'stalled', readinessStage: 2,
    capacity: '945 km', budget: 'USD 3.8B', spent: 5, status: 'stalled', province: 'National', district: 'Multiple', startYear: 2010, endYear: 2040, agency: 'DoRW',
    description: 'Mega electric railway project facing major financial and land acquisition hurdles.',
    matchPhrases: ['East-West Railway', 'Mechi-Mahakali Railway', 'Bardibas-Nijgadh', 'पूर्व-पश्चिम रेलमार्ग'],
    timeline: [
      { date: '2026-04', text: 'Construction largely halted. Progress limited to Bardibas-Nijgadh section due to compensation disputes.' },
    ],
  },
  {
    id: 36, name: 'Kathmandu Valley Metro Rail', sector: 'Rail', priority: 'Strategic', stage: 'upcoming', readinessStage: 1,
    capacity: '62.5 km', budget: 'NPR 682B', spent: 2, status: 'planning', province: 'Bagmati', district: 'Kathmandu', startYear: 2026, endYear: 2035, agency: 'DoRW/NPC',
    description: 'Proposed urban metro rail network for Greater Kathmandu Valley.',
    matchPhrases: ['Kathmandu Valley Metro', 'Kathmandu Metro Rail', 'काठमाडौँ मेट्रो', 'उपत्यका मेट्रो रेल'],
    excludeTerms: ['Sub-Metropolitan', 'Metropolitan City'],
    timeline: [
      { date: '2026-09', text: 'Estimated 62.5 km network showcased for international transit investment.' },
      { date: '2026-04', text: 'NPC proposed funding for detailed feasibility study in the upcoming budget.' },
    ],
  },
  {
    id: 47, name: 'Raxaul–Nijgadh–Kathmandu Railway', sector: 'Rail', priority: 'Strategic', stage: 'upcoming', readinessStage: 2,
    capacity: '136 km', budget: 'USD 3.1B', spent: 6, status: 'planning', province: 'Madhesh', district: 'Parsa/Bara', startYear: 2025, endYear: 2036, agency: 'DoRW',
    description: 'Proposed broad-gauge cross-border railway linking Raxaul (India) with Kathmandu via Nijgadh.',
    matchPhrases: ['Raxaul-Nijgadh-Kathmandu', 'Raxaul-Kathmandu railway', 'Raxaul Kathmandu rail', 'रक्सौल-काठमाडौँ रेल'],
    timeline: [
      { date: '2026-12', text: 'Indian company expressed interest in Raxaul-Nijgadh-Kathmandu railway corridor.' },
    ],
  },
  {
    id: 48, name: 'Rasuwagadhi–Kathmandu Railway', sector: 'Rail', priority: 'Strategic', stage: 'upcoming', readinessStage: 1,
    capacity: '72 km', budget: 'USD 2.8B', spent: 5, status: 'planning', province: 'Bagmati', district: 'Rasuwa/Nuwakot', startYear: 2025, endYear: 2037, agency: 'DoRW',
    description: 'Proposed cross-border railway connecting Nepal with Kerung (China) via Rasuwagadhi.',
    matchPhrases: ['Rasuwagadhi-Kathmandu', 'Kerung-Kathmandu', 'Rasuwagadhi railway', 'रसुवागढी-काठमाडौँ रेल', 'केरुङ-काठमाडौँ रेल'],
    timeline: [
      { date: '2026-12', text: 'Department of Roads progressing on remaining access track connection to Rasuwagadhi.' },
    ],
  },

  // Aviation
  {
    id: 11, name: 'Nijgadh International Airport', sector: 'Aviation', priority: 'National Pride', stage: 'stalled', readinessStage: 1,
    capacity: '15M passengers', budget: 'USD 1.5B', spent: 5, status: 'stalled', province: 'Madhesh', district: 'Bara', startYear: 2015, endYear: 2035, agency: 'CAAN',
    description: 'Proposed massive international airport. Effectively on hold due to environmental and legal challenges.',
    matchPhrases: ['Nijgadh Airport', 'Nijgadh International Airport', 'निजगढ विमानस्थल', 'निजगढ अन्तर्राष्ट्रिय'],
    timeline: [
      { date: '2026-04', text: 'Project remains stalled following previous Supreme Court verdict halting construction.' },
    ],
  },
  {
    id: 28, name: 'Gautam Buddha Intl Airport', sector: 'Aviation', priority: 'National Pride', stage: 'operating', readinessStage: 4,
    capacity: '2M passengers', budget: 'USD 76M', spent: 100, status: 'operating', province: 'Lumbini', district: 'Rupandehi', startYear: 2015, endYear: 2022, agency: 'CAAN',
    description: 'Operational international airport in Bhairahawa.',
    matchPhrases: ['Gautam Buddha International Airport', 'Gautam Buddha Airport', 'Bhairahawa airport', 'गौतम बुद्ध अन्तर्राष्ट्रिय विमानस्थल'],
    excludeTerms: ['cricket', 'Gavaskar', 'T20', 'test match'],
    timeline: [
      { date: '2026-01', text: 'Operating and serving international flights.' },
    ],
  },
  {
    id: 29, name: 'Pokhara Regional Intl Airport', sector: 'Aviation', priority: 'National Pride', stage: 'operating', readinessStage: 4,
    capacity: '1M passengers', budget: 'USD 305M', spent: 100, status: 'operating', province: 'Gandaki', district: 'Kaski', startYear: 2016, endYear: 2023, agency: 'CAAN',
    description: 'Operational regional international airport.',
    matchPhrases: ['Pokhara International Airport', 'Pokhara Regional International Airport', 'Pokhara Airport', 'पोखरा अन्तर्राष्ट्रिय विमानस्थल'],
    excludeTerms: ['Street Festival', 'New Year', 'gold', 'arrested', 'smuggling', 'seized'],
    timeline: [
      { date: '2026-01', text: 'Operating and serving domestic and international flights.' },
    ],
  },

  // Water, Irrigation & Heritage
  {
    id: 13, name: 'Melamchi Water Supply Phase 1', sector: 'Water Supply', priority: 'National Pride', stage: 'operating', readinessStage: 4,
    capacity: '170 MLD', budget: 'USD 500M', spent: 95, status: 'operating', province: 'Bagmati', district: 'Sindhupalchok', startYear: 2000, endYear: 2021, agency: 'MWSDB',
    description: 'Key water supply project for Kathmandu. Faces seasonal closures due to flood risks.',
    matchPhrases: ['Melamchi Water Supply', 'Melamchi', 'मेलम्ची खानेपानी', 'मेलम्ची'],
    requireContextTerms: ['water', 'supply', 'tunnel', 'headworks', 'flood', 'structure', 'खानेपानी', 'सुरुङ', 'बाढी'],
    timeline: [
      { date: '2026-12', text: 'Government moved ahead with plans for additional protective structures at Melamchi.' },
      { date: '2026-04', text: 'Additional Rs 4.5 billion estimated to fully restore headworks for year-round operation.' },
      { date: '2025-07', text: 'Tunnel mouth closed during monsoon to prevent flood damage.' },
    ],
  },
  {
    id: 14, name: 'Bheri Babai Diversion', sector: 'Irrigation', priority: 'National Pride', stage: 'active', readinessStage: 3,
    capacity: '40 cumecs', budget: 'USD 130M', spent: 69, status: 'construction', province: 'Karnali', district: 'Surkhet/Dang', startYear: 2015, endYear: 2027, agency: 'DoI',
    description: 'Inter-basin water transfer project. Experiencing significant delays.',
    matchPhrases: ['Bheri Babai', 'Bheri-Babai', 'भेरी बबई', 'भेरी-बबई', 'भेरी बबइ'],
    excludeTerms: ['missing', 'drowned', 'body found'],
    timeline: [
      { date: '2026-04', text: 'Physical progress at 69%. Contractor requesting fourth deadline extension.' },
      { date: '2026-03', text: 'Discussions ongoing to potentially terminate current joint venture contract due to slow work.' },
    ],
  },
  {
    id: 15, name: 'Sikta Irrigation Project', sector: 'Irrigation', priority: 'National Pride', stage: 'active', readinessStage: 3,
    capacity: '42,766 ha', budget: 'USD 200M', spent: 46, status: 'construction', province: 'Lumbini', district: 'Banke', startYear: 2005, endYear: 2028, agency: 'DoI',
    description: 'Massive irrigation network. Slow progress over two decades.',
    matchPhrases: ['Sikta Irrigation', 'सिक्टा सिँचाइ', 'सिक्टा आयोजना'],
    timeline: [
      { date: '2026-04', text: 'Progress at 46%. Currently providing irrigation to 24,000 hectares.' },
    ],
  },
  {
    id: 30, name: 'Sunkoshi Marin Diversion', sector: 'Irrigation', priority: 'National Pride', stage: 'stalled', readinessStage: 3,
    capacity: '122,000 ha', budget: 'USD 350M', spent: 15, status: 'stalled', province: 'Bagmati', district: 'Sindhuli', startYear: 2021, endYear: 2028, agency: 'DoI',
    description: 'Major irrigation and hydropower diversion project. Civil works stalled pending fresh tenders.',
    matchPhrases: ['Sunkoshi Marin', 'Sunkoshi-Marin', 'सुनकोशी मरिण', 'सुनकोशी-मरिण'],
    excludeTerms: ['submarine'],
    timeline: [
      { date: '2026-04', text: 'Government preparing fresh tenders for headworks following Supreme Court clearance.' },
      { date: '2025-11', text: 'Contract with Patel-Raman JV terminated due to only 10% civil works completion.' },
      { date: '2024-05', text: 'Main 13.3 km tunnel successfully completed.' },
    ],
  },
  {
    id: 31, name: 'Rani Jamara Kulariya', sector: 'Irrigation', priority: 'National Pride', stage: 'active', readinessStage: 3,
    capacity: '38,300 ha', budget: 'USD 180M', spent: 72, status: 'construction', province: 'Sudurpashchim', district: 'Kailali', startYear: 2011, endYear: 2027, agency: 'DoI',
    description: 'Modernization of farmer-managed irrigation systems.',
    matchPhrases: ['Rani Jamara', 'Rani-Jamara', 'Kulariya', 'रानी जमरा', 'कुलरिया', 'रानीजमरा'],
    excludeTerms: ['Iranian', 'Macron'],
    timeline: [
      { date: '2026-02', text: 'Phase 3 underway to expand services to Bhajani, Joshipur, and Ghodaghodi.' },
      { date: '2025-06', text: 'Phase 2 completed, providing year-round irrigation to 14,300 hectares and 4.71 MW hydro power.' },
    ],
  },
  {
    id: 32, name: 'Lumbini Area Development', sector: 'Heritage', priority: 'National Pride', stage: 'active', readinessStage: 3,
    capacity: 'Masterplan', budget: 'USD 120M', spent: 88, status: 'construction', province: 'Lumbini', district: 'Rupandehi', startYear: 1978, endYear: 2026, agency: 'LDT',
    description: 'Development of the birthplace of Lord Buddha according to the Kenzo Tange masterplan.',
    matchPhrases: ['Lumbini Development Trust', 'Lumbini masterplan', 'Lumbini Area Development', 'लुम्बिनी विकास कोष', 'लुम्बिनी गुरुयोजना'],
    timeline: [
      { date: '2026-04', text: 'High-performing project with approximately 88% physical progress.' },
    ],
  },
  {
    id: 33, name: 'Pashupati Area Development', sector: 'Heritage', priority: 'National Pride', stage: 'active', readinessStage: 3,
    capacity: 'Masterplan', budget: 'USD 95M', spent: 82, status: 'construction', province: 'Bagmati', district: 'Kathmandu', startYear: 2000, endYear: 2027, agency: 'PADT',
    description: 'Conservation and development of the holy Pashupatinath area.',
    matchPhrases: ['Pashupati Area Development', 'PADT', 'पशुपति क्षेत्र विकास कोष'],
    timeline: [
      { date: '2026-04', text: 'Progress reported to be over 80% complete.' },
    ],
  },

  // Urban & IT
  {
    id: 16, name: 'Digital Nepal Framework', sector: 'Digital', priority: 'Strategic', stage: 'active', readinessStage: 3,
    capacity: '8 domains', budget: 'USD 250M', spent: 45, status: 'ongoing', province: 'National', district: 'National', startYear: 2019, endYear: 2028, agency: 'MoCIT',
    description: 'National digital transformation across 8 service domains.',
    matchPhrases: ['Digital Nepal Framework', 'Digital Nepal', 'डिजिटल नेपाल'],
    timeline: [
      { date: '2026-03', text: 'National ID linked to banking and taxation. Over 15M IDs issued.' },
    ],
  },

  // Governance & Policy
  {
    id: 20, name: '100-Day Plan: Ministry Restructuring', sector: 'Governance', priority: 'Standard', stage: 'active', readinessStage: 2,
    capacity: '17 Ministries', budget: 'Administrative', spent: 15, status: 'ongoing', province: 'National', district: 'Kathmandu', startYear: 2026, endYear: 2026, agency: 'PMO',
    description: 'Limit the number of federal ministries to 17 and amend work division regulations.',
    matchPhrases: ['ministry restructuring', '17 ministries', 'मन्त्रालय पुनर्संरचना', '१७ मन्त्रालय'],
    timeline: [
      { date: '2026-04', text: 'Targeted completion within the first 100 days. Currently under cabinet review.' },
    ],
  },
  {
    id: 21, name: '100-Day Plan: Anti-Corruption and Assets Probe', sector: 'Governance', priority: 'Standard', stage: 'active', readinessStage: 2,
    capacity: 'National Audit', budget: 'N/A', spent: 5, status: 'ongoing', province: 'National', district: 'National', startYear: 2026, endYear: 2026, agency: 'CIAA/Gov',
    description: 'Form empowered asset investigation committee and enforce zero-tolerance policy against corruption.',
    matchPhrases: ['asset investigation committee', 'assets probe', 'सम्पत्ति छानबिन समिति'],
    timeline: [
      { date: '2026-04', text: 'Asset investigation committee framework in progress.' },
    ],
  },
];
