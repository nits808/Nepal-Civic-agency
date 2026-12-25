// ═══════════════════════════════════════════════════════════════
// Nepal Civic Agency — Full-Corpus Bilingual RAG & Grounded Q&A
// - Full-corpus SQL aggregate stats across ALL stored articles
// - Bilingual EN <-> NE token expansion (77 districts, 7 provinces, 12 categories, civic terms)
// - Two-stage SQL retrieval (Stage 1 AND specificity -> Stage 2 OR recall + recency)
// - BM25 + recency ranking
// - Grounded AI reply + deterministic multi-paragraph fallback
// - Complete Nepali localization for BOTH reply and citations[]
// ═══════════════════════════════════════════════════════════════

import { PROVINCES, DIST_MAP, normalizeProvinceName } from '../../frontend/src/config/geography.js';
import { ensureTranslationSchema } from './turso.js';
import * as defaultAiClient from './aiClient.js';
import {
  CATEGORY_NE,
  PROVINCE_NE,
  DISTRICT_NE,
  computeSourceHash,
  toDevanagariDigits,
  hasLatinLetters,
  translateFallbackEnToNe,
  localizeCategoryNe,
  localizeProvinceNe,
  localizeDistrictNe,
  localizeSourceNe,
  translateTimeAgoNe,
  translateArticlesBatch,
} from './translator.js';

const EN_STOPWORDS = new Set([
  'nepal', 'nepali', 'news', 'article', 'articles', 'latest', 'recent', 'show', 'tell',
  'what', 'which', 'where', 'when', 'who', 'whom', 'whose', 'how', 'why', 'about',
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'these', 'those', 'are', 'was',
  'were', 'has', 'have', 'had', 'can', 'could', 'would', 'should', 'will', 'shall',
  'there', 'their', 'into', 'over', 'under', 'more', 'most', 'some', 'many', 'all',
  'any', 'give', 'list', 'find', 'search', 'summary', 'summarize', 'overview', 'please',
  'explain', 'describe', 'detail', 'details', 'brief', 'briefly', 'meaning', 'mean',
  'government', 'update', 'updates', 'report', 'reports', 'happening', 'going', 'today',
]);

const NE_STOPWORDS = new Set([
  'नेपाल', 'नेपाली', 'समाचार', 'सरकार', 'र', 'को', 'का', 'की', 'मा', 'बाट', 'लाई',
  'ले', 'छ', 'छन्', 'थियो', 'थिए', 'हुन्', 'हो', 'यो', 'त्यो', 'यी', 'ती',
  'के', 'कुन', 'कहाँ', 'कहिले', 'को', 'कसरी', 'किन', 'बारे', 'बारेमा', 'ताजा',
  'हालको', 'हालै', 'देखाउनुहोस्', 'बताउनुहोस्', 'भन्नुहोस्', 'दिनुहोस्', 'जानकारी',
  'सबै', 'अनि', 'तथा', 'वा', 'रहेको', 'भएको', 'गरेको', 'सम्बन्धी', 'कृपया',
]);

// Build comprehensive bilingual synonym groups (EN <-> NE)
const BILINGUAL_PAIRS = [
  // Civic terms
  ['earthquake', 'भूकम्प', 'भुइँचालो', 'seismic', 'tremor', 'aftershock', 'पराकम्प'],
  ['flood', 'बाढी', 'डुबान', 'inundation', 'monsoon', 'मनसुन'],
  ['landslide', 'पहिरो', 'भूस्खलन'],
  ['disaster', 'विपद्', 'प्रकोप', 'ndrr', 'ndrrma', 'rescue', 'उद्धार', 'relief', 'राहत'],
  ['fire', 'आगलागी', 'डढेलो', 'wildfire'],
  ['corruption', 'भ्रष्टाचार', 'ciaa', 'अख्तियार', 'graft', 'bribe', 'घुस'],
  ['economy', 'अर्थतन्त्र', 'आर्थिक', 'economic', 'gdp', 'growth', 'वृद्धि'],
  ['budget', 'बजेट', 'fiscal', 'आर्थिक वर्ष', 'tax', 'कर', 'revenue', 'राजस्व'],
  ['inflation', 'मुद्रास्फीति', 'महँगी', 'price', 'मूल्य'],
  ['remittance', 'विप्रेषण', 'रेमिट्यान्स', 'foreign employment', 'वैदेशिक रोजगार'],
  ['bank', 'बैंक', 'banking', 'nrb', 'नेपाल राष्ट्र बैंक', 'rastra bank', 'loan', 'ऋण', 'interest', 'ब्याज'],
  ['hydropower', 'जलविद्युत', 'जलविद्युत्', 'hydro', 'electricity', 'विद्युत', 'विद्युत्', 'energy', 'ऊर्जा', 'nea'],
  ['health', 'स्वास्थ्य', 'hospital', 'अस्पताल', 'doctor', 'चिकित्सक', 'dengue', 'डेङ्गु', 'disease', 'रोग', 'vaccine', 'खोप'],
  ['election', 'निर्वाचन', 'चुनाव', 'vote', 'मतदान', 'voter', 'मतदाता', 'commission', 'आयोग'],
  ['parliament', 'संसद', 'संसद्', 'house', 'प्रतिनिधिसभा', 'national assembly', 'राष्ट्रिय सभा', 'bill', 'विधेयक'],
  ['supreme court', 'सर्वोच्च अदालत', 'court', 'अदालत', 'judge', 'न्यायाधीश', 'verdict', 'फैसला', 'law', 'कानुन', 'justice', 'न्याय'],
  ['prime minister', 'प्रधानमन्त्री', 'cabinet', 'मन्त्रिपरिषद्', 'minister', 'मन्त्री', 'ministry', 'मन्त्रालय'],
  ['politics', 'राजनीति', 'political', 'राजनीतिक', 'party', 'दल', 'coalition', 'गठबन्धन', 'opposition', 'विपक्ष'],
  ['infrastructure', 'पूर्वाधार', 'road', 'सडक', 'bridge', 'पुल', 'highway', 'राजमार्ग', 'airport', 'विमानस्थल', 'tunnel', 'सुरुङ'],
  ['education', 'शिक्षा', 'school', 'विद्यालय', 'university', 'विश्वविद्यालय', 'student', 'विद्यार्थी', 'teacher', 'शिक्षक', 'exam', 'परीक्षा'],
  ['tourism', 'पर्यटन', 'tourist', 'पर्यटक', 'everest', 'सगरमाथा', 'trekking', 'पदयात्रा', 'mountain', 'हिमाल', 'hotel', 'होटल'],
  ['environment', 'वातावरण', 'pollution', 'प्रदूषण', 'air quality', 'वायु गुणस्तर', 'climate', 'जलवायु', 'forest', 'वन', 'wildlife', 'वन्यजन्तु'],
  ['technology', 'प्रविधि', 'digital', 'डिजिटल', 'internet', 'इन्टरनेट', 'telecom', 'दूरसञ्चार', 'cyber', 'साइबर', 'ai', 'startup'],
  ['sports', 'खेलकुद', 'cricket', 'क्रिकेट', 'football', 'फुटबल', 'match', 'खेल', 'tournament', 'प्रतियोगिता'],
  ['international', 'अन्तर्राष्ट्रिय', 'india', 'भारत', 'china', 'चीन', 'border', 'सीमा', 'treaty', 'सन्धि', 'diplomacy', 'कूटनीति'],
  ['police', 'प्रहरी', 'nepal police', 'नेपाल प्रहरी', 'arrest', 'पक्राउ', 'crime', 'अपराध', 'investigation', 'अनुसन्धान'],
  ['weather', 'मौसम', 'rainfall', 'वर्षा', 'dhm', 'मौसम विभाग'],
  ['kathmandu valley', 'काठमाडौँ उपत्यका', 'melamchi', 'मेलम्ची', 'drinking water', 'खानेपानी'],
  // Provinces
  ['koshi', 'province no. 1', 'province 1', 'कोशी', 'कोशी प्रदेश'],
  ['madhesh', 'province 2', 'मधेश', 'मधेश प्रदेश'],
  ['bagmati', 'province 3', 'बागमती', 'बागमती प्रदेश'],
  ['gandaki', 'province 4', 'गण्डकी', 'गण्डकी प्रदेश'],
  ['lumbini', 'province 5', 'लुम्बिनी', 'लुम्बिनी प्रदेश'],
  ['karnali', 'province 6', 'कर्णाली', 'कर्णाली प्रदेश'],
  ['sudurpashchim', 'far west', 'province 7', 'सुदूरपश्चिम', 'सुदूरपश्चिम प्रदेश'],
];

// Add all 77 districts + all 12 categories dynamically
for (const districtEn of Object.keys(DIST_MAP)) {
  const ne = DISTRICT_NE[districtEn];
  if (ne) {
    BILINGUAL_PAIRS.push([districtEn.toLowerCase(), ne]);
  }
}
for (const [catEn, catNe] of Object.entries(CATEGORY_NE)) {
  if (catEn !== 'all' && catEn !== 'overview') {
    BILINGUAL_PAIRS.push([catEn.toLowerCase(), catNe]);
  }
}
for (const p of PROVINCES) {
  BILINGUAL_PAIRS.push([p.name.toLowerCase(), p.ne, p.capital.toLowerCase()]);
}

const SYNONYM_INDEX = new Map();
for (const group of BILINGUAL_PAIRS) {
  const cleanGroup = [...new Set(group.map(t => String(t).trim().toLowerCase()).filter(Boolean))];
  for (const term of cleanGroup) {
    const existing = SYNONYM_INDEX.get(term) || new Set();
    for (const peer of cleanGroup) {
      existing.add(peer);
    }
    SYNONYM_INDEX.set(term, existing);
  }
}

function cleanSnippet(rawDesc, title = '', source = '') {
  let cleanDesc = String(rawDesc || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanDesc || cleanDesc === source || cleanDesc.includes('news.google.com') || cleanDesc.length < 15) {
    cleanDesc = `${String(title || '').split(' - ')[0].trim()} — ${source || 'Nepal Civic Agency'}.`;
  }
  return cleanDesc.slice(0, 320);
}

function computeTimeAgo(dateStr) {
  if (!dateStr) return 'recently';
  const ts = new Date(dateStr).getTime();
  if (Number.isNaN(ts)) return 'recently';
  const mins = Math.floor((Date.now() - ts) / 60000);
  if (mins < 0) return 'just now';
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h ago`;
  return `${Math.floor(mins / 1440)}d ago`;
}

function safeHttpLink(link) {
  if (typeof link !== 'string') return '';
  const trimmed = link.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return '';
}

function isMissingTranslationsTableError(err) {
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('article_translations') || msg.includes('no such table');
}

export function extractSearchGroups(message = '', history = []) {
  const recentHistory = Array.isArray(history)
    ? history.slice(-4).map(h => String(h?.text ?? h?.content ?? '')).join(' ')
    : '';
  const combinedText = `${String(message || '')} ${recentHistory}`.toLowerCase();

  // First detect multi-word phrases from SYNONYM_INDEX
  const matchedPhrases = [];
  for (const key of SYNONYM_INDEX.keys()) {
    if (key.includes(' ') && combinedText.includes(key)) {
      matchedPhrases.push(key);
    }
  }

  // Tokenize words (both Latin and Devanagari Unicode letters/numbers)
  const rawTokens = combinedText.match(/[\p{L}\p{N}]{2,}/gu) || [];
  const specificTokens = [];
  const fallbackTokens = [];

  for (const tok of rawTokens) {
    if (EN_STOPWORDS.has(tok) || NE_STOPWORDS.has(tok)) {
      fallbackTokens.push(tok);
    } else {
      specificTokens.push(tok);
    }
  }

  const baseTokens = specificTokens.length > 0
    ? [...new Set([...matchedPhrases, ...specificTokens])]
    : [...new Set([...matchedPhrases, ...fallbackTokens])];

  const groups = [];
  const seenKeys = new Set();

  for (const tok of baseTokens) {
    if (groups.length >= 8) break;
    const expanded = SYNONYM_INDEX.get(tok);
    const terms = expanded ? [...expanded] : [tok];
    const sig = [...terms].sort().join('|');
    if (seenKeys.has(sig)) continue;
    seenKeys.add(sig);
    groups.push({
      primary: tok,
      terms: terms.slice(0, 8),
    });
  }

  return groups;
}

function buildFilterSql(filters = {}, alias = 'a') {
  const clauses = [];
  const args = [];
  if (filters?.category && String(filters.category).trim() && filters.category !== 'all') {
    clauses.push(`LOWER(${alias}.category) = LOWER(?)`);
    args.push(String(filters.category).trim());
  }
  if (filters?.province && String(filters.province).trim() && filters.province !== 'all') {
    const normProv = normalizeProvinceName(filters.province);
    if (normProv === 'Province No. 1') {
      clauses.push(`(${alias}.province IN ('Province No. 1', 'Koshi', 'Koshi Province'))`);
    } else {
      clauses.push(`LOWER(${alias}.province) = LOWER(?)`);
      args.push(normProv);
    }
  }
  return {
    whereSql: clauses.length > 0 ? clauses.join(' AND ') : '1=1',
    args,
  };
}

function buildGroupMatchClause(group, withTranslationJoin) {
  const subClauses = [];
  const subArgs = [];
  for (const term of group.terms) {
    const pat = `%${term}%`;
    if (withTranslationJoin) {
      subClauses.push(
        "(LOWER(COALESCE(a.title,'')) LIKE ? OR LOWER(COALESCE(a.description,'')) LIKE ? OR LOWER(COALESCE(a.source,'')) LIKE ? OR LOWER(COALESCE(a.category,'')) LIKE ? OR LOWER(COALESCE(a.province,'')) LIKE ? OR LOWER(COALESCE(a.district,'')) LIKE ? OR LOWER(COALESCE(t.title_ne,'')) LIKE ? OR LOWER(COALESCE(t.description_ne,'')) LIKE ?)"
      );
      subArgs.push(pat, pat, pat, pat, pat, pat, pat, pat);
    } else {
      subClauses.push(
        "(LOWER(COALESCE(a.title,'')) LIKE ? OR LOWER(COALESCE(a.description,'')) LIKE ? OR LOWER(COALESCE(a.source,'')) LIKE ? OR LOWER(COALESCE(a.category,'')) LIKE ? OR LOWER(COALESCE(a.province,'')) LIKE ? OR LOWER(COALESCE(a.district,'')) LIKE ?)"
      );
      subArgs.push(pat, pat, pat, pat, pat, pat);
    }
  }
  return {
    sql: `(${subClauses.join(' OR ')})`,
    args: subArgs,
  };
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsTerm(haystack, term) {
  if (!haystack || !term) return false;
  // Use strict word boundaries for short Latin terms (<= 4 chars) so e.g.
  // "us" never matches "business"/"virus" and "war" never matches "award".
  if (/^[a-z0-9]{1,4}$/i.test(term)) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(term)}(?![\\p{L}\\p{N}])`, 'iu');
    return re.test(haystack);
  }
  return haystack.includes(term);
}

function scoreArticleBm25Recency(article, groups, messageLower) {
  const titleL = `${article.title || ''} ${article.title_ne || ''}`.toLowerCase();
  const descL = `${article.description || ''} ${article.description_ne || ''}`.toLowerCase();
  const metaL = `${article.category || ''} ${article.province || ''} ${article.district || ''} ${article.source || ''}`.toLowerCase();

  let score = 0;
  let matchedGroups = 0;

  for (const g of groups) {
    let groupHit = false;
    let groupScore = 0;
    const isDirectMessageTerm = containsTerm(messageLower, g.primary);
    const queryBoost = isDirectMessageTerm ? 1.4 : 0.9;

    for (const term of g.terms) {
      if (containsTerm(titleL, term)) {
        groupScore = Math.max(groupScore, 3.0 * queryBoost);
        groupHit = true;
      }
      if (containsTerm(descL, term)) {
        groupScore = Math.max(groupScore, 1.5 * queryBoost);
        groupHit = true;
      }
      if (containsTerm(metaL, term)) {
        groupScore = Math.max(groupScore, 1.5 * queryBoost);
        groupHit = true;
      }
    }

    if (groupHit) {
      matchedGroups += 1;
      score += groupScore;
    }
  }

  // Multi-token coverage bonus so articles matching multiple query concepts outrank recency alone
  if (groups.length >= 2 && matchedGroups > 1) {
    score += matchedGroups * 2.5;
  }

  // Recency decay bonus (0.0 to 1.2 max so relevance clearly dominates)
  const ts = new Date(article.date || 0).getTime();
  if (!Number.isNaN(ts) && ts > 0) {
    const ageDays = Math.max(0, (Date.now() - ts) / 86_400_000);
    score += 1.2 / (1 + ageDays / 7);
  }

  return { score, matchedGroups };
}

function hydrateDbRow(row) {
  const title = String(row.title || '').trim();
  const rawDesc = String(row.description || '').trim();
  const expectedHash = computeSourceHash(title, rawDesc);
  const validTranslation = Boolean(
    row._t_title_ne &&
    (!row._t_source_hash || row._t_source_hash === expectedHash)
  );

  return {
    id: row.id,
    title,
    description: cleanSnippet(rawDesc, title, row.source),
    rawDescription: rawDesc,
    category: row.category || 'politics',
    province: row.province || 'Bagmati',
    district: row.district || 'Kathmandu',
    source: row.source || 'Nepal Civic Agency',
    date: row.date || '',
    timeAgo: row.time_ago || computeTimeAgo(row.date),
    link: safeHttpLink(row.link),
    title_ne: validTranslation ? String(row._t_title_ne) : null,
    description_ne: validTranslation && row._t_description_ne ? String(row._t_description_ne) : null,
  };
}

const STATS_CACHE_TTL_MS = 5 * 60 * 1000;
const statsCache = new Map();

async function queryFullCorpusStats(db, filters = {}) {
  const filterInfo = buildFilterSql(filters, 'a');
  const hasFilter = filterInfo.whereSql !== '1=1';
  const tursoKey = process.env.TURSO_DATABASE_URL?.trim();
  const cacheKey = tursoKey ? `${tursoKey}|${filterInfo.whereSql}|${filterInfo.args.join(',')}` : '';

  if (cacheKey) {
    const cached = statsCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < STATS_CACHE_TTL_MS) {
      return cached.data;
    }
  }

  const queries = [
    db.execute('SELECT COUNT(*) AS total, MIN(date) AS oldest, MAX(date) AS newest FROM articles'),
    db.execute('SELECT category, COUNT(*) AS count FROM articles GROUP BY category ORDER BY count DESC'),
    db.execute('SELECT province, COUNT(*) AS count FROM articles GROUP BY province ORDER BY count DESC'),
    db.execute('SELECT source, COUNT(*) AS count FROM articles GROUP BY source ORDER BY count DESC LIMIT 15'),
  ];

  if (hasFilter) {
    queries.push(
      db.execute({
        sql: `SELECT COUNT(*) AS total FROM articles a WHERE ${filterInfo.whereSql}`,
        args: filterInfo.args,
      })
    );
  }

  const results = await Promise.all(queries);
  const overallRow = results[0]?.rows?.[0] || {};
  const byCategory = (results[1]?.rows || []).map(r => ({
    category: r.category || 'politics',
    count: Number(r.count || 0),
  }));
  const byProvince = (results[2]?.rows || []).map(r => ({
    province: r.province || 'Bagmati',
    count: Number(r.count || 0),
  }));
  const topSources = (results[3]?.rows || []).map(r => ({
    source: r.source || 'Unknown',
    count: Number(r.count || 0),
  }));

  const totalArticlesInDb = Number(overallRow.total || 0);
  const filteredTotal = hasFilter ? Number(results[4]?.rows?.[0]?.total || 0) : totalArticlesInDb;

  const data = {
    totalArticlesInDb,
    filteredTotal,
    oldestDate: overallRow.oldest || null,
    newestDate: overallRow.newest || null,
    byCategory,
    byProvince,
    topSources,
  };

  if (cacheKey && totalArticlesInDb > 0) {
    if (statsCache.size > 40) statsCache.clear();
    statsCache.set(cacheKey, { ts: Date.now(), data });
  }
  return data;
}

async function retrieveFromDatabase(db, { message, history, filters }) {
  try {
    await ensureTranslationSchema(db);
  } catch {
    // Non-fatal if DB doesn't support DDL
  }

  const groups = extractSearchGroups(message, history);
  const filterInfo = buildFilterSql(filters, 'a');

  const queryStage = async (withTranslationJoin) => {
    const selectCols = withTranslationJoin
      ? 'a.*, t.title_ne AS _t_title_ne, t.description_ne AS _t_description_ne, t.source_hash AS _t_source_hash'
      : 'a.*';
    const joinSql = withTranslationJoin
      ? 'LEFT JOIN article_translations t ON a.id = t.article_id'
      : '';

    const candidateRows = [];

    // Stage 1: Multi-token AND specificity (up to 80 rows)
    let s1Count = 0;
    if (groups.length >= 2) {
      const topGroups = groups.slice(0, 4);
      const clauses = topGroups.map(g => buildGroupMatchClause(g, withTranslationJoin));
      const andSql = clauses.map(c => c.sql).join(' AND ');
      const andArgs = clauses.flatMap(c => c.args);
      const stage1Sql = `SELECT ${selectCols} FROM articles a ${joinSql} WHERE (${filterInfo.whereSql}) AND (${andSql}) ORDER BY a.date DESC LIMIT 80`;
      const s1Res = await db.execute({ sql: stage1Sql, args: [...filterInfo.args, ...andArgs] });
      const rows = s1Res?.rows || [];
      s1Count = rows.length;
      candidateRows.push(...rows);
    }

    // Stage 2a: Broad OR recall (skip when Stage 1 already yielded >= 25 specific matches)
    if (groups.length >= 1 && s1Count < 25) {
      const clauses = groups.map(g => buildGroupMatchClause(g, withTranslationJoin));
      const orSql = clauses.map(c => c.sql).join(' OR ');
      const orArgs = clauses.flatMap(c => c.args);
      const stage2Sql = `SELECT ${selectCols} FROM articles a ${joinSql} WHERE (${filterInfo.whereSql}) AND (${orSql}) ORDER BY a.date DESC LIMIT 120`;
      const s2Res = await db.execute({ sql: stage2Sql, args: [...filterInfo.args, ...orArgs] });
      candidateRows.push(...(s2Res?.rows || []));
    }

    // Stage 2b: 60 most recent rows (always included for overview/recent queries)
    const recentSql = `SELECT ${selectCols} FROM articles a ${joinSql} WHERE ${filterInfo.whereSql} ORDER BY a.date DESC LIMIT 60`;
    const recentRes = await db.execute({ sql: recentSql, args: [...filterInfo.args] });
    candidateRows.push(...(recentRes?.rows || []));

    return candidateRows;
  };

  // Run corpus stats in parallel with article retrieval to save latency budget
  const statsPromise = queryFullCorpusStats(db, filters);
  const candidatesPromise = (async () => {
    try {
      return await queryStage(true);
    } catch (err) {
      if (isMissingTranslationsTableError(err)) {
        return await queryStage(false);
      }
      throw err;
    }
  })();

  const [stats, rawCandidates] = await Promise.all([statsPromise, candidatesPromise]);

  // Deduplicate by id
  const dedupedMap = new Map();
  for (const row of rawCandidates) {
    if (row?.id && !dedupedMap.has(row.id)) {
      dedupedMap.set(row.id, hydrateDbRow(row));
    }
  }

  const messageLower = String(message || '').toLowerCase();
  const scored = [...dedupedMap.values()].map(article => {
    const { score, matchedGroups } = scoreArticleBm25Recency(article, groups, messageLower);
    return { article, score, matchedGroups };
  });

  const matchedOnly = groups.length > 0 ? scored.filter(s => s.matchedGroups > 0) : scored;
  const rankPool = matchedOnly.length > 0 ? matchedOnly : scored;

  rankPool.sort((a, b) => {
    if (b.matchedGroups !== a.matchedGroups) return b.matchedGroups - a.matchedGroups;
    if (b.score !== a.score) return b.score - a.score;
    return String(b.article.date || '').localeCompare(String(a.article.date || ''));
  });

  const evidence = rankPool.slice(0, 14).map(s => s.article);
  const matchedCount = groups.length > 0
    ? matchedOnly.length
    : evidence.length;

  return { stats, evidence, matchedCount, groups };
}

function retrieveFromClientArticles(clientArticles = [], { message, history, filters }) {
  const normFilterProv = filters?.province ? normalizeProvinceName(filters.province).toLowerCase() : '';
  const filterCat = filters?.category && filters.category !== 'all' ? String(filters.category).toLowerCase() : '';

  const allNormalized = (Array.isArray(clientArticles) ? clientArticles : [])
    .filter(a => a && a.title)
    .slice(0, 30)
    .map((a, idx) => ({
      id: String(a.id || `client-${idx + 1}`),
      title: String(a.title || '').trim().slice(0, 300),
      description: cleanSnippet(a.description, a.title, a.source),
      rawDescription: String(a.description || '').trim().slice(0, 1200),
      category: String(a.category || 'politics'),
      province: String(a.province || 'Bagmati'),
      district: String(a.district || 'Kathmandu'),
      source: String(a.source || 'Nepal Civic Agency'),
      date: String(a.date || new Date().toISOString()),
      timeAgo: String(a.timeAgo || computeTimeAgo(a.date)),
      link: safeHttpLink(a.link),
      title_ne: a.title_ne || null,
      description_ne: a.description_ne || null,
    }));

  const filtered = allNormalized.filter(a => {
    if (filterCat && a.category.toLowerCase() !== filterCat) return false;
    if (normFilterProv && normalizeProvinceName(a.province).toLowerCase() !== normFilterProv) return false;
    return true;
  });

  const catCounts = new Map();
  const provCounts = new Map();
  const srcCounts = new Map();
  let oldest = null;
  let newest = null;

  for (const a of allNormalized) {
    catCounts.set(a.category, (catCounts.get(a.category) || 0) + 1);
    provCounts.set(a.province, (provCounts.get(a.province) || 0) + 1);
    srcCounts.set(a.source, (srcCounts.get(a.source) || 0) + 1);
    if (a.date) {
      if (!oldest || a.date < oldest) oldest = a.date;
      if (!newest || a.date > newest) newest = a.date;
    }
  }

  const stats = {
    totalArticlesInDb: allNormalized.length,
    filteredTotal: filtered.length,
    oldestDate: oldest,
    newestDate: newest,
    byCategory: [...catCounts.entries()].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count),
    byProvince: [...provCounts.entries()].map(([province, count]) => ({ province, count })).sort((a, b) => b.count - a.count),
    topSources: [...srcCounts.entries()].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count).slice(0, 15),
  };

  const groups = extractSearchGroups(message, history);
  const messageLower = String(message || '').toLowerCase();
  const scored = filtered.map(article => {
    const { score, matchedGroups } = scoreArticleBm25Recency(article, groups, messageLower);
    return { article, score, matchedGroups };
  });

  scored.sort((a, b) => b.score - a.score);
  const evidence = scored.slice(0, 14).map(s => s.article);
  const matchedCount = groups.length > 0
    ? scored.filter(s => s.matchedGroups > 0).length
    : evidence.length;

  return { stats, evidence, matchedCount, groups };
}

function formatDateLabel(isoDate, lang) {
  if (!isoDate) return lang === 'ne' ? 'अज्ञात मिति' : 'Unknown date';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) {
    return lang === 'ne' ? translateFallbackEnToNe(isoDate) : String(isoDate);
  }
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  if (lang === 'ne') {
    const NE_MONTHS = [
      'जनवरी', 'फेब्रुअरी', 'मार्च', 'अप्रिल', 'मे', 'जुन',
      'जुलाई', 'अगस्ट', 'सेप्टेम्बर', 'अक्टोबर', 'नोभेम्बर', 'डिसेम्बर',
    ];
    return `${toDevanagariDigits(yyyy)} ${NE_MONTHS[d.getUTCMonth()]} ${toDevanagariDigits(d.getUTCDate())}`;
  }
  return `${yyyy}-${mm}-${dd}`;
}

export async function localizeEvidenceForCitations(
  db,
  evidence = [],
  lang = 'en',
  { aiClient = defaultAiClient, remainingBudgetMs = 0, allowAiTranslate = false } = {}
) {
  if (lang !== 'ne') {
    return evidence.map((a, idx) => ({
      num: idx + 1,
      id: a.id,
      title: a.title,
      source: a.source,
      category: a.category,
      categoryLabel: a.category,
      province: a.province,
      provinceLabel: a.province,
      district: a.district,
      date: a.date,
      timeAgo: a.timeAgo,
      link: a.link || '',
      snippet: a.description,
    }));
  }

  // Collect articles missing cached pure-Devanagari translations
  const needsTrans = evidence.filter(
    a =>
      !a.title_ne ||
      hasLatinLetters(a.title_ne) ||
      (a.description_ne && hasLatinLetters(a.description_ne))
  );

  let translatedMap = {};
  if (needsTrans.length > 0) {
    const effectiveAi = allowAiTranslate && remainingBudgetMs >= 1500 ? aiClient : null;
    const res = await translateArticlesBatch(
      db,
      needsTrans.map(a => ({ id: a.id, title: a.title, description: a.description })),
      'ne',
      { aiClient: effectiveAi, totalBudgetMs: Math.max(remainingBudgetMs, 500) }
    );
    translatedMap = res.translations || {};
  }

  return evidence.map((a, idx) => {
    const cachedTitle = a.title_ne && !hasLatinLetters(a.title_ne) ? toDevanagariDigits(a.title_ne) : null;
    const cachedDesc = a.description_ne && !hasLatinLetters(a.description_ne) ? toDevanagariDigits(a.description_ne) : null;
    const batchEntry = translatedMap[a.id];

    let titleNe = cachedTitle || batchEntry?.title_ne || translateFallbackEnToNe(a.title);
    let snippetNe = cachedDesc || batchEntry?.description_ne || translateFallbackEnToNe(a.description);

    if (hasLatinLetters(titleNe)) titleNe = translateFallbackEnToNe(titleNe);
    if (hasLatinLetters(snippetNe)) snippetNe = translateFallbackEnToNe(snippetNe);

    return {
      num: idx + 1,
      id: a.id,
      title: toDevanagariDigits(titleNe),
      source: localizeSourceNe(a.source),
      category: a.category,
      categoryLabel: localizeCategoryNe(a.category),
      province: a.province,
      provinceLabel: localizeProvinceNe(a.province),
      district: localizeDistrictNe(a.district),
      date: a.date,
      timeAgo: translateTimeAgoNe(a.timeAgo),
      link: a.link || '',
      snippet: toDevanagariDigits(snippetNe),
    };
  });
}

export function buildFallbackReply({ message = '', lang = 'en', stats, citations = [], filters = {} }) {
  const total = stats?.totalArticlesInDb || 0;
  const topCats = (stats?.byCategory || []).slice(0, 4);
  const topProvs = (stats?.byProvince || []).slice(0, 4);

  if (lang === 'ne') {
    const totalNe = toDevanagariDigits(total);
    if (total === 0 && citations.length === 0) {
      return 'हाल डाटाबेसमा कुनै सङ्ग्रहित समाचार उपलब्ध छैन। कृपया पछि पुनः प्रयास गर्नुहोस् वा फिड अद्यावधिक गर्नुहोस्।';
    }

    const paragraphs = [];
    const catSummary = topCats
      .map(c => `${localizeCategoryNe(c.category)} (${toDevanagariDigits(c.count)})`)
      .join(', ');
    const provSummary = topProvs
      .map(p => `${localizeProvinceNe(p.province)} (${toDevanagariDigits(p.count)})`)
      .join(', ');

    const dateSpan = stats?.oldestDate && stats?.newestDate
      ? `${formatDateLabel(stats.oldestDate, 'ne')} देखि ${formatDateLabel(stats.newestDate, 'ne')} सम्म`
      : 'हालसम्म';

    paragraphs.push(
      `नेपाल नागरिक सूचना भण्डारमा रहेका कुल ${totalNe} लेखहरूको विश्लेषण (${dateSpan}) अनुसार सान्दर्भिक समाचार विवरण तल प्रस्तुत गरिएको छ।` +
      (catSummary ? ` प्रमुख विषयहरूमा ${catSummary} समावेश छन्।` : '') +
      (provSummary ? ` प्रदेशगत रूपमा ${provSummary} बाट उच्च समाचार समेटिएका छन्।` : '')
    );

    if (citations.length > 0) {
      const topCites = citations.slice(0, 5);
      const bulletLines = topCites.map(c => {
        const idxNe = toDevanagariDigits(c.num);
        const snippetPart = c.snippet && c.snippet !== c.title ? ` — ${c.snippet}` : '';
        return `• [${idxNe}] ${c.title} (${c.source}, ${c.provinceLabel}, ${c.timeAgo})${snippetPart}`;
      });
      paragraphs.push(`तपाईंको प्रश्नसँग सम्बन्धित मुख्य प्रमाणित समाचारहरू:\n${bulletLines.join('\n')}`);
    } else {
      paragraphs.push('तपाईंको विशिष्ट प्रश्नसँग प्रत्यक्ष मेल खाने लेख भेटिएन, तर माथिको समग्र तथ्याङ्कले हालको नागरिक अवस्थाको सारांश दिन्छ।');
    }

    if (filters?.category || filters?.province) {
      const fParts = [];
      if (filters.category && filters.category !== 'all') fParts.push(`श्रेणी: ${localizeCategoryNe(filters.category)}`);
      if (filters.province && filters.province !== 'all') fParts.push(`प्रदेश: ${localizeProvinceNe(filters.province)}`);
      if (fParts.length > 0) {
        paragraphs.push(`लागू गरिएको छनोट (${fParts.join(', ')}) अन्तर्गत कुल ${toDevanagariDigits(stats?.filteredTotal ?? citations.length)} लेखहरू उपलब्ध छन्।`);
      }
    }

    const out = paragraphs.join('\n\n');
    return hasLatinLetters(out) ? translateFallbackEnToNe(out) : toDevanagariDigits(out);
  }

  // English fallback reply
  if (total === 0 && citations.length === 0) {
    return 'There are currently no stored articles available in the database to answer this question. Please refresh or ingest RSS feeds and try again.';
  }

  const paragraphs = [];
  const catSummary = topCats.map(c => `${c.category} (${c.count})`).join(', ');
  const provSummary = topProvs.map(p => `${p.province} (${p.count})`).join(', ');
  const dateSpan = stats?.oldestDate && stats?.newestDate
    ? `spanning ${formatDateLabel(stats.oldestDate, 'en')} to ${formatDateLabel(stats.newestDate, 'en')}`
    : 'currently indexed';

  paragraphs.push(
    `Based on the full Nepal Civic Agency archive (${total} stored articles, ${dateSpan}), here is the grounded overview relevant to your query.` +
    (catSummary ? ` Top categories include ${catSummary}.` : '') +
    (provSummary ? ` Highest provincial coverage comes from ${provSummary}.` : '')
  );

  if (citations.length > 0) {
    const topCites = citations.slice(0, 5);
    const bulletLines = topCites.map(c => {
      const snippetPart = c.snippet && c.snippet !== c.title ? ` — ${c.snippet}` : '';
      return `• [${c.num}] ${c.title} (${c.source}, ${c.province}, ${c.timeAgo})${snippetPart}`;
    });
    paragraphs.push(`Key matched reports:\n${bulletLines.join('\n')}`);
  } else {
    paragraphs.push(`No stored articles matched the specific terms in "${String(message).slice(0, 120)}", though the corpus statistics above summarize overall coverage.`);
  }

  if (filters?.category || filters?.province) {
    const fParts = [];
    if (filters.category && filters.category !== 'all') fParts.push(`category=${filters.category}`);
    if (filters.province && filters.province !== 'all') fParts.push(`province=${filters.province}`);
    if (fParts.length > 0) {
      paragraphs.push(`Active filters (${fParts.join(', ')}) match ${stats?.filteredTotal ?? citations.length} articles in the archive.`);
    }
  }

  return paragraphs.join('\n\n');
}

function buildGroundedSystemPrompt({ lang, stats, evidence, filters }) {
  const corpusLines = [
    `Total articles in database: ${stats.totalArticlesInDb}`,
    stats.oldestDate && stats.newestDate
      ? `Date span: ${stats.oldestDate} to ${stats.newestDate}`
      : null,
    stats.byCategory?.length
      ? `Categories: ${stats.byCategory.slice(0, 10).map(c => `${c.category}=${c.count}`).join(', ')}`
      : null,
    stats.byProvince?.length
      ? `Provinces: ${stats.byProvince.map(p => `${p.province}=${p.count}`).join(', ')}`
      : null,
    stats.topSources?.length
      ? `Top sources: ${stats.topSources.slice(0, 10).map(s => `${s.source}=${s.count}`).join(', ')}`
      : null,
    filters?.category && filters.category !== 'all' ? `Active category filter: ${filters.category}` : null,
    filters?.province && filters.province !== 'all' ? `Active province filter: ${filters.province}` : null,
  ].filter(Boolean);

  const evidenceLines = evidence.map((a, idx) => {
    const title = (lang === 'ne' && a.title_ne) ? a.title_ne : a.title;
    const desc = (lang === 'ne' && a.description_ne) ? a.description_ne : a.description;
    return `[${idx + 1}] Title: ${title} | Source: ${a.source} | Category: ${a.category} | Province: ${a.province} | District: ${a.district} | Date: ${a.date} | Summary: ${desc}`;
  });

  if (lang === 'ne') {
    return [
      'तपाईं नेपाल नागरिक सूचना केन्द्र (Nepal Civic Agency) का तथ्यमा आधारित द्विभाषिक समाचार सहायक हुनुहुन्छ।',
      'कठोर नियमहरू:',
      '१. सम्पूर्ण उत्तर प्राकृतिक नेपाली देवनागरी लिपि र देवनागरी अङ्क (०-९) मा मात्र लेख्नुहोस्। कुनै पनि अंग्रेजी वा ल्याटिन अक्षर (A-Z, a-z) प्रयोग नगर्नुहोस्।',
      '२. केवल तल दिइएको पूर्ण डाटाबेस तथ्याङ्क र प्रमाणित समाचार लेखहरूमा मात्र आधारित भएर उत्तर दिनुहोस्। कुनै पनि नयाँ तथ्य, सङ्ख्या वा समाचार कल्पना नगर्नुहोस्।',
      '३. सन्दर्भ उल्लेख गर्दा [१], [२] जस्ता उद्धरण नम्बरहरू प्रयोग गर्नुहोस्।',
      '४. यदि प्रमाणित लेखहरूमा प्रश्नको पूर्ण उत्तर नभेटिएमा, स्पष्ट रूपमा उपलब्ध तथ्य मात्र प्रस्तुत गर्नुहोस्।',
      '',
      'पूर्ण डाटाबेस तथ्याङ्क:',
      ...corpusLines,
      '',
      'प्रमाणित समाचार लेखहरू:',
      ...(evidenceLines.length > 0 ? evidenceLines : ['(कुनै प्रत्यक्ष लेख उपलब्ध छैन)']),
    ].join('\n');
  }

  return [
    'You are the Nepal Civic Agency grounded civic news analyst.',
    'Strict grounding rules:',
    '1. Answer ONLY using the Full-Corpus Statistics and Evidence Articles provided below. Never invent articles, figures, dates, or claims.',
    '2. Cite supporting articles inline using [1], [2], etc. matching the numbered evidence list.',
    '3. Respond in clear, well-structured English.',
    '4. If the evidence does not fully answer the question, state clearly what is and is not covered in the stored corpus.',
    '',
    'Full-Corpus Statistics:',
    ...corpusLines,
    '',
    'Evidence Articles:',
    ...(evidenceLines.length > 0 ? evidenceLines : ['(No matching articles available)']),
  ].join('\n');
}

export async function answerArticleQuestion({
  db = null,
  message = '',
  history = [],
  lang = 'en',
  filters = {},
  clientArticles = [],
  aiClient = defaultAiClient,
  totalBudgetMs = 7500,
} = {}) {
  const startTime = Date.now();
  const safeBudget = Math.min(Math.max(Number(totalBudgetMs) || 7500, 1), 7500);
  const deadline = startTime + safeBudget;
  const activeLang = lang === 'ne' ? 'ne' : 'en';

  // 1. Retrieve full-corpus stats + ranked evidence
  let retrieval;
  let dbFailed = false;
  if (db && typeof db.execute === 'function') {
    try {
      retrieval = await retrieveFromDatabase(db, { message, history, filters });
    } catch {
      dbFailed = true;
    }
  }

  if (!retrieval || (retrieval.stats.totalArticlesInDb === 0 && Array.isArray(clientArticles) && clientArticles.length > 0)) {
    if (Array.isArray(clientArticles) && clientArticles.length > 0) {
      retrieval = retrieveFromClientArticles(clientArticles, { message, history, filters });
    } else if (!retrieval || dbFailed) {
      retrieval = {
        stats: {
          totalArticlesInDb: 0,
          filteredTotal: 0,
          oldestDate: null,
          newestDate: null,
          byCategory: [],
          byProvince: [],
          topSources: [],
        },
        evidence: [],
        matchedCount: 0,
        groups: [],
      };
    }
  }

  const { stats, evidence, matchedCount } = retrieval;

  // 2. Try AI response if configured and corpus has data
  let reply = '';
  let provider = 'local-fallback';
  let model = null;
  let fallbackUsed = true;

  const hasData = stats.totalArticlesInDb > 0 || evidence.length > 0;
  const aiConfigured = Boolean(aiClient && aiClient.isAiConfigured?.());

  if (aiConfigured && hasData) {
    const remainingForChat = deadline - Date.now();
    // Reserve up to ~1500ms if uncached citations might need AI translation in 'ne' mode,
    // while still giving AI chat at least up to 5000ms.
    const chatBudget = activeLang === 'ne'
      ? Math.min(5200, Math.max(remainingForChat - 1500, Math.floor(remainingForChat * 0.75)))
      : remainingForChat;

    if (chatBudget >= 400) {
      const systemPrompt = buildGroundedSystemPrompt({ lang: activeLang, stats, evidence, filters });
      const recentTurns = (Array.isArray(history) ? history.slice(-6) : [])
        .filter(h => h && typeof (h.text ?? h.content) === 'string' && (h.text ?? h.content).trim())
        .map(h => ({
          role: (h.role === 'bot' || h.role === 'assistant' || h.role === 'model') ? 'assistant' : 'user',
          text: String(h.text ?? h.content).trim().slice(0, 1000),
        }));

      const aiRes = await aiClient.generateText({
        systemPrompt,
        messages: [...recentTurns, { role: 'user', text: String(message).trim() }],
        temperature: 0.2,
        maxOutputTokens: 1100,
        jsonMode: false,
        totalBudgetMs: chatBudget,
        maxAttempts: 2,
      });

      if (aiRes.ok && aiRes.text) {
        reply = aiRes.text.trim();
        if (activeLang === 'ne') {
          if (hasLatinLetters(reply)) {
            reply = translateFallbackEnToNe(reply);
          } else {
            reply = toDevanagariDigits(reply);
          }
        }
        provider = aiRes.provider;
        model = aiRes.model;
        fallbackUsed = false;
      }
    }
  }

  // 3. Localize citations (BOTH AI and deterministic fallback paths!)
  const remainingForCitations = deadline - Date.now();
  const citations = await localizeEvidenceForCitations(db, evidence, activeLang, {
    aiClient,
    remainingBudgetMs: remainingForCitations,
    allowAiTranslate: aiConfigured && remainingForCitations >= 1500,
  });

  // 4. Deterministic grounded fallback reply if AI was unconfigured, failed, or corpus is empty
  if (!reply) {
    reply = buildFallbackReply({
      message,
      lang: activeLang,
      stats,
      citations,
      filters,
    });
    provider = 'local-fallback';
    model = null;
    fallbackUsed = true;
  }

  return {
    reply,
    lang: activeLang,
    citations,
    meta: {
      provider,
      model,
      fallbackUsed,
      totalArticlesInDb: stats.totalArticlesInDb,
      matchedCount,
      lang: activeLang,
    },
  };
}
