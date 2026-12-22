// ═══════════════════════════════════════════════════════════════
// Investigated Cases Intelligence Engine (pure ESM, zero deps)
// Weighted matching (EN + Nepali), entity/amount extraction,
// deduplicated timeline merging, and emerging case discovery.
// ═══════════════════════════════════════════════════════════════

import { tokenizeTitle, jaccard } from './clustering.js';
import { AGENCIES_NE, EXPLORER_CASES_NE } from '../i18n/dictionaries.js';
import { formatDate, formatTimeAgo, toDevanagariDigits } from '../i18n/formatters.js';
import {
  ensurePureNepaliText,
  localizeArticle,
  localizeDistrict,
  localizeProvince,
  localizeSourceName,
} from '../i18n/translator.js';

const AGENCIES = [
  'Supreme Court', 'Patan High Court', 'Special Court', 'District Court',
  'Parliament', 'House of Representatives', 'National Assembly',
  'CIB', 'DRI', 'CIAA', 'Nepal Police', 'APF', 'Home Ministry',
  'Attorney General', 'Interpol', 'NRB', 'Rastra Bank', 'ED',
  'अख्तियार', 'सर्वोच्च अदालत', 'उच्च अदालत', 'विशेष अदालत', 'प्रहरी', 'संसद',
];

const AMOUNT_RE = /(?:Rs\.?|NPR|USD|\$)\s?[\d,]+(?:\.\d+)?\s?(?:billion|million|crore|lakh|arab|trillion|B|M)?|\b\d+(?:\.\d+)?\s?kg\b/gi;

const EMERGING_RE = /(scam|smuggl|corrupt|embezzl|probe|indict|verdict|hearing|money laundering|bribe|fraud|ciaa|cib|arrested|भ्रष्टाचार|घोटाला|ठगी|पक्राउ|अख्तियार|सुन\s*काण्ड|छानबिन)/iu;

function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function makeBoundaryRegex(phrase) {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(phrase)}(?![\\p{L}\\p{N}])`, 'iu');
}

export function matchCaseArticles(caseDef, articles = []) {
  if (!caseDef || !Array.isArray(articles) || articles.length === 0) return [];

  const primaryKws = [...(caseDef.keywords || []), ...(caseDef.nepaliKeywords || [])]
    .map((k) => String(k || '').trim())
    .filter(Boolean)
    .map((k) => ({ raw: k, re: makeBoundaryRegex(k) }));

  if (primaryKws.length === 0) return [];

  const entityKws = (caseDef.entities || [])
    .map((k) => String(k || '').trim())
    .filter(Boolean)
    .map((k) => ({ raw: k, re: makeBoundaryRegex(k) }));

  const minScore = Number.isFinite(caseDef.minScore) ? caseDef.minScore : 2;
  const seenIds = new Set();
  const matches = [];

  for (const a of articles) {
    if (!a || (a.id && seenIds.has(a.id))) continue;
    const title = String(a.title || '');
    const desc = String(a.description || '');

    let primaryHits = 0;
    let score = 0;
    const matchedTerms = [];

    for (const kw of primaryKws) {
      let hit = false;
      if (kw.re.test(title)) {
        score += 3;
        hit = true;
      } else if (kw.re.test(desc)) {
        score += 1.5;
        hit = true;
      }
      if (hit) {
        primaryHits += 1;
        matchedTerms.push(kw.raw);
      }
    }

    if (primaryHits > 0) {
      for (const ent of entityKws) {
        if (ent.re.test(title) || ent.re.test(desc)) {
          score += 1;
        }
      }
    }

    if (primaryHits > 0 && score >= minScore) {
      if (a.id) seenIds.add(a.id);
      matches.push({ ...a, _matchScore: score, _matchedTerms: matchedTerms });
    }
  }

  return matches.sort((a, b) => {
    const dt = (new Date(b.date || 0).getTime() || 0) - (new Date(a.date || 0).getTime() || 0);
    return dt !== 0 ? dt : b._matchScore - a._matchScore;
  });
}

export function extractCaseFacts(matchedArticles = [], lang = 'en') {
  const isNe = lang === 'ne';
  const agenciesSet = new Set();
  const amountsSet = new Set();
  const locCounts = new Map();
  let latestMs = 0;

  for (const a of matchedArticles) {
    const text = `${a.title || ''} ${a.description || ''}`;
    for (const ag of AGENCIES) {
      if (makeBoundaryRegex(ag).test(text)) {
        agenciesSet.add(isNe ? (AGENCIES_NE[ag] || ensurePureNepaliText(ag)) : ag);
      }
    }
    const amtMatches = text.match(AMOUNT_RE) || [];
    for (const m of amtMatches) {
      const cleaned = m.replace(/\s+/g, ' ').trim();
      if (cleaned.length >= 4 && amountsSet.size < 6) {
        amountsSet.add(isNe ? ensurePureNepaliText(cleaned) : cleaned);
      }
    }
    const dist = isNe ? localizeDistrict(a.district, 'ne') : a.district;
    const prov = isNe && a.province ? localizeProvince(a.province, 'ne') : a.province;
    const loc = [dist, prov].filter(Boolean).join(', ');
    if (loc) locCounts.set(loc, (locCounts.get(loc) || 0) + 1);

    const ms = new Date(a.date || 0).getTime();
    if (Number.isFinite(ms) && ms > latestMs) latestMs = ms;
  }

  const locations = [...locCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([loc]) => loc);

  const ageHours = latestMs > 0 ? Math.max(0, (Date.now() - latestMs) / 3_600_000) : Infinity;
  let activityStatus = {
    key: 'monitoring',
    label: isNe ? 'निगरानीमा' : 'Monitoring',
    color: '#64748b',
  };
  if (matchedArticles.length > 0 && ageHours < 48) {
    activityStatus = {
      key: 'active',
      label: isNe ? 'सक्रिय विकासक्रम' : 'Active Development',
      color: '#ef4444',
    };
  } else if (matchedArticles.length > 0 && ageHours < 24 * 14) {
    activityStatus = {
      key: 'recent',
      label: isNe ? 'ताजा अद्यावधिक' : 'Recent Update',
      color: '#f59e0b',
    };
  }

  return {
    agencies: [...agenciesSet].slice(0, 8),
    amounts: [...amountsSet],
    locations,
    latestMs,
    activityStatus,
  };
}

export function buildMergedCaseTimeline(caseDef, matchedArticles = [], { lang = 'en', translationCache = {} } = {}) {
  const isNe = lang === 'ne';
  const neCase = isNe ? EXPLORER_CASES_NE[caseDef?.id] : null;

  const archiveNodes = (Array.isArray(caseDef?.timeline) ? caseDef.timeline : []).map((evt, idx) => {
    const ms = new Date(evt.date || 0).getTime();
    const neEvt = neCase?.timeline?.[idx];
    return {
      id: `arch-${caseDef.id}-${idx}`,
      date: isNe ? (neEvt?.date || toDevanagariDigits(evt.date || 'अभिलेख')) : (evt.date || 'Archive'),
      timestamp: Number.isFinite(ms) ? ms : 0,
      text: isNe ? (neEvt?.text || ensurePureNepaliText(evt.text)) : evt.text,
      summary: '',
      origin: 'archive',
      sources: [],
      links: [],
    };
  });

  const byDay = new Map();
  for (const a of matchedArticles) {
    const dt = new Date(a.date || 0);
    const day = Number.isNaN(dt.getTime()) ? 'Recent' : dt.toISOString().slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(a);
  }

  const liveNodes = [];
  for (const [day, dayArticles] of byDay.entries()) {
    const used = new Uint8Array(dayArticles.length);
    const tokenSets = dayArticles.map((a) => new Set(tokenizeTitle(a.title)));

    for (let i = 0; i < dayArticles.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      const group = [dayArticles[i]];
      for (let j = i + 1; j < dayArticles.length; j++) {
        if (used[j]) continue;
        if (jaccard(tokenSets[i], tokenSets[j]) >= 0.40) {
          used[j] = 1;
          group.push(dayArticles[j]);
        }
      }
      group.sort((a, b) => (new Date(b.date || 0).getTime() || 0) - (new Date(a.date || 0).getTime() || 0));
      const leadRaw = group[0];
      const lead = isNe ? localizeArticle(leadRaw, 'ne', translationCache) : leadRaw;
      const ms = new Date(leadRaw.date || 0).getTime();
      liveNodes.push({
        id: `live-${lead.id || `${day}-${i}`}`,
        date: isNe
          ? (day === 'Recent' ? 'हालै' : formatDate(day, 'ne'))
          : day,
        timestamp: Number.isFinite(ms) ? ms : Date.now(),
        text: lead.title,
        summary: (lead.description || '').slice(0, 180),
        origin: 'live',
        sources: [...new Set(group.map((g) => localizeSourceName(g.source, lang)).filter(Boolean))],
        links: group.map((g) => {
          const lg = isNe ? localizeArticle(g, 'ne', translationCache) : g;
          return {
            id: lg.id,
            title: lg.title,
            source: lg.source,
            url: lg.link,
            timeAgo: formatTimeAgo(g.timeAgo || g.date, lang),
          };
        }),
      });
    }
  }

  const all = [...archiveNodes, ...liveNodes];
  return {
    newestFirst: [...all].sort((a, b) => b.timestamp - a.timestamp),
    chronological: [...all].sort((a, b) => a.timestamp - b.timestamp),
    liveEventCount: liveNodes.length,
    archiveEventCount: archiveNodes.length,
  };
}

export function enrichCase(caseDef, articles = [], { lang = 'en', translationCache = {} } = {}) {
  const isNe = lang === 'ne';
  const matchedArticles = matchCaseArticles(caseDef, articles);
  const facts = extractCaseFacts(matchedArticles, lang);
  const timelineData = buildMergedCaseTimeline(caseDef, matchedArticles, { lang, translationCache });
  const uniqueSources = [...new Set(matchedArticles.map((a) => a.source).filter(Boolean))];
  const neCase = isNe ? EXPLORER_CASES_NE[caseDef?.id] : null;

  let autoSummaryLine = isNe
    ? 'हालको फिड अवधिमा नयाँ प्रत्यक्ष लेख छैन; प्रमाणित अभिलेख समयरेखा देखाइएको छ।'
    : 'No new live articles in the current feed window; showing verified archive timeline.';
  if (matchedArticles.length > 0) {
    const newest = matchedArticles[0];
    const newestSrc = localizeSourceName(newest.source, lang);
    const newestAgo = formatTimeAgo(newest.timeAgo || newest.date, lang);
    const agencyPart = facts.agencies.length > 0
      ? (isNe
          ? ` सम्बद्ध निकाय: ${facts.agencies.slice(0, 3).join(', ')}।`
          : ` Key bodies: ${facts.agencies.slice(0, 3).join(', ')}.`)
      : '';
    autoSummaryLine = isNe
      ? `पछिल्लो: ${newestSrc} (${newestAgo}) — ${toDevanagariDigits(uniqueSources.length)} स्रोतबाट ${toDevanagariDigits(matchedArticles.length)} प्रत्यक्ष रिपोर्ट।${agencyPart}`
      : `Latest: ${newestSrc} (${newestAgo}) — ${matchedArticles.length} live report${matchedArticles.length === 1 ? '' : 's'} from ${uniqueSources.length} source${uniqueSources.length === 1 ? '' : 's'}.${agencyPart}`;
  }

  return {
    ...caseDef,
    title: isNe ? (neCase?.title || ensurePureNepaliText(caseDef.title)) : caseDef.title,
    summary: isNe ? (neCase?.summary || ensurePureNepaliText(caseDef.summary)) : caseDef.summary,
    matchedArticles,
    sourceCount: uniqueSources.length,
    facts,
    timelineData,
    autoSummaryLine,
  };
}

export function discoverEmergingCases(articles = [], clusters = [], existingCases = []) {
  const existingTokenSet = new Set();
  for (const c of existingCases) {
    for (const kw of [...(c.keywords || []), ...(c.nepaliKeywords || [])]) {
      for (const tok of tokenizeTitle(kw)) existingTokenSet.add(tok);
    }
  }

  const candidates = [];
  for (const cl of clusters) {
    if (cl.sourceCount < 2) continue;
    if (!EMERGING_RE.test(cl.headline)) continue;
    const toks = tokenizeTitle(cl.headline);
    const overlapExisting = toks.filter((t) => existingTokenSet.has(t)).length;
    if (overlapExisting >= 2) continue;

    const topKeywords = toks.slice(0, 4);
    if (topKeywords.length < 2) continue;

    candidates.push({
      id: `em-${cl.id}`,
      title: cl.headline,
      summary: (cl.lead?.description || cl.headline).slice(0, 260),
      keywords: topKeywords,
      nepaliKeywords: [],
      entities: [],
      minScore: 2,
      isEmerging: true,
      sourceCount: cl.sourceCount,
      articleCount: cl.articles.length,
      timeline: cl.articles.slice(0, 3).map((a) => ({
        date: (new Date(a.date || Date.now())).toISOString().slice(0, 10),
        text: `${a.source}: ${a.title}`,
      })),
    });
    if (candidates.length >= 5) break;
  }
  return candidates;
}
