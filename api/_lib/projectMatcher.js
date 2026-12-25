// ═══════════════════════════════════════════════════════════════
// Strict Bilingual Project-Article Matcher (api/_lib — zero extra fn)
// Matches Nepal infrastructure projects against the full Turso archive
// using exact multi-word phrase SQL + Unicode word-boundary scoring,
// per-project excludeTerms, deduplication, and reported % extraction.
// ═══════════════════════════════════════════════════════════════

import { mapArticleRow, isMissingTranslationsError } from './articleMapper.js';

const MAX_PROJECTS = 45;
const MAX_PHRASES_PER_PROJECT = 8;
const MAX_EXCLUDES_PER_PROJECT = 12;
const MAX_ARTICLES_PER_PROJECT = 6;
const QUERY_BATCH_SIZE = 10;
const CANDIDATE_LIMIT_PER_BATCH = 260;

const DEV_DIGIT_MAP = {
  '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
  '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
};

function toAsciiDigits(str) {
  return String(str || '').replace(/[०-९]/g, (d) => DEV_DIGIT_MAP[d] ?? d);
}

function escapeRegExp(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function makeBoundaryRegex(phrase) {
  const esc = String(phrase).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // For Devanagari stems, match at word start only so inflections ("यादव" -> "यादवले", "यादवको") match cleanly.
  if (/[\u0900-\u097f]/.test(phrase)) {
    return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${esc}`, 'iu');
  }
  return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${esc}(?![\\p{L}\\p{M}\\p{N}])`, 'iu');
}

function normalizeHeadlineKey(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/\s*[-–|]\s*[^-–|]{2,40}$/, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .slice(0, 90);
}

/**
 * Extracts an explicit completion/progress percentage from a news headline/snippet.
 * Returns null unless the % sits close to a progress/completion keyword.
 */
export function extractReportedProgress(title, description = '') {
  const sources = [String(title || ''), String(description || '')];
  const progressCtx = /(?:progress|complete|completed|completion|physical|achieved|reached|reaches|stands at|hit|around|about|over|nearly|प्रगति|सम्पन्न|पूरा|निर्माण|काम)/i;
  const rejectCtx = /(?<![\p{L}\p{N}])(?:tax|inflation|interest|rate|tariff|discount|equity|stake|share|royalty|subsidy|gdp|growth|drop|fall|increase in fare|toll|budget cut|payment|payments|usage|users|riders|drivers|कर|ब्याज|सेयर|रोयल्टी|मुद्रास्फीति|भुक्तानी)(?![\p{L}\p{N}])/iu;

  for (const raw of sources) {
    if (!raw) continue;
    const text = toAsciiDigits(raw);
    const re = /(\d{1,3}(?:\.\d{1,2})?)\s*(?:%|percent|per cent|प्रतिशत)/gi;
    let m;
    while ((m = re.exec(text)) !== null) {
      const val = Number(m[1]);
      if (!Number.isFinite(val) || val < 1 || val > 100) continue;
      const start = Math.max(0, m.index - 45);
      const end = Math.min(text.length, m.index + m[0].length + 45);
      const windowText = text.slice(start, end);
      if (progressCtx.test(windowText) && !rejectCtx.test(windowText)) {
        return {
          percent: Math.round(val),
          raw: `${val % 1 === 0 ? Math.round(val) : val}%`,
        };
      }
    }
  }
  return null;
}

export function normalizeProjectSpec(raw) {
  if (!raw || (typeof raw.id !== 'string' && typeof raw.id !== 'number')) return null;
  const id = String(raw.id).trim().slice(0, 64);
  if (!id) return null;

  const cleanList = (arr, max, minLen = 3) => {
    if (!Array.isArray(arr)) return [];
    const seen = new Set();
    const out = [];
    for (const item of arr) {
      if (typeof item !== 'string') continue;
      const s = item.replace(/\s+/g, ' ').trim().slice(0, 80);
      if (s.length < minLen) continue;
      const key = s.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(s);
      if (out.length >= max) break;
    }
    return out;
  };

  const name = String(raw.name || '').trim().slice(0, 140);
  const phrases = cleanList(raw.phrases || raw.matchPhrases, MAX_PHRASES_PER_PROJECT, 4);
  if (phrases.length === 0 && name.length >= 4) {
    phrases.push(name);
  }
  if (phrases.length === 0) return null;

  const excludeTerms = cleanList(raw.excludeTerms, MAX_EXCLUDES_PER_PROJECT, 3);
  const requireContextTerms = cleanList(raw.requireContextTerms, 8, 3);
  const district = String(raw.district || '').trim().slice(0, 60);

  return {
    id,
    name,
    phrases,
    excludeTerms,
    requireContextTerms,
    district,
    phraseMatchers: phrases.map((p) => ({ phrase: p, re: makeBoundaryRegex(p), isMultiWord: /\s|-/.test(p) })),
    excludeMatchers: excludeTerms.map((t) => makeBoundaryRegex(t)),
    contextMatchers: requireContextTerms.map((t) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(t)}s?(?![\\p{L}\\p{N}])`, 'iu')),
  };
}

export function normalizeProjectList(rawProjects) {
  if (!Array.isArray(rawProjects)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of rawProjects) {
    const spec = normalizeProjectSpec(raw);
    if (!spec || seen.has(spec.id)) continue;
    seen.add(spec.id);
    out.push(spec);
    if (out.length >= MAX_PROJECTS) break;
  }
  return out;
}

/**
 * Scores a single article against a compiled project spec.
 * Returns null if rejected by province, excludeTerms, context requirement, or boundary check.
 */
export function scoreProjectArticle(spec, article) {
  if (!article || !spec) return null;
  if (article.province === 'International') return null;

  const title = String(article.title || '');
  const desc = String(article.description || '');
  const titleNe = String(article.title_ne || '');
  const descNe = String(article.description_ne || '');
  const fullTitle = `${title} ${titleNe}`;
  const fullText = `${title} ${desc} ${titleNe} ${descNe}`;

  // Reject any explicit false-positive term
  for (const exRe of spec.excludeMatchers) {
    if (exRe.test(fullText)) return null;
  }

  let bestScore = 0;
  let titleMatched = false;
  let multiWordMatched = false;
  let matchedPhrase = null;

  for (const { phrase, re, isMultiWord } of spec.phraseMatchers) {
    if (re.test(fullTitle)) {
      const s = isMultiWord ? 12 : 8;
      if (s > bestScore) {
        bestScore = s;
        matchedPhrase = phrase;
      }
      titleMatched = true;
      if (isMultiWord) multiWordMatched = true;
    } else if (re.test(fullText)) {
      const s = isMultiWord ? 6 : 3;
      if (s > bestScore) {
        bestScore = s;
        matchedPhrase = phrase;
      }
      if (isMultiWord) multiWordMatched = true;
    }
  }

  if (bestScore === 0) return null;

  // If project defines required context words (e.g., "airport" for "Pokhara" or "hydro|power|project" for single-word names),
  // require at least one context match unless a multi-word phrase hit in the title.
  if (spec.contextMatchers.length > 0 && !(titleMatched && multiWordMatched)) {
    const hasCtx = spec.contextMatchers.some((re) => re.test(fullText));
    if (!hasCtx) return null;
  }

  // Single-word phrase appearing only in description is too weak unless it's a Nepali phrase or paired with context.
  const hasNepaliMatch = /[\u0900-\u097f]/.test(matchedPhrase || '');
  if (!titleMatched && !multiWordMatched && !hasNepaliMatch && spec.contextMatchers.length === 0) {
    return null;
  }

  // Slight recency boost so newer updates stay on top
  const ts = new Date(article.date || 0).getTime();
  const ageDays = Number.isFinite(ts) && ts > 0 ? Math.max(0, (Date.now() - ts) / 86_400_000) : 365;
  const recencyBoost = ageDays <= 14 ? 3 : ageDays <= 45 ? 1.5 : 0;

  const reported = extractReportedProgress(title, desc) || extractReportedProgress(titleNe, descNe);
  return {
    score: bestScore + recencyBoost,
    matchedPhrase,
    reportedProgress: reported,
    ts: Number.isFinite(ts) ? ts : 0,
  };
}

/**
 * Given pre-fetched candidate articles, produces the strict coverage map for every project spec.
 */
export function buildProjectCoverageMap(specs, articles, maxPerProject = MAX_ARTICLES_PER_PROJECT) {
  const byProject = {};
  for (const spec of specs) {
    const scored = [];
    const seenKeys = new Set();

    for (const a of articles) {
      const hit = scoreProjectArticle(spec, a);
      if (!hit) continue;
      scored.push({ article: a, ...hit });
    }

    scored.sort((x, y) => {
      // Prefer newest strong matches first
      if (y.ts !== x.ts && Math.abs(y.score - x.score) <= 4) return y.ts - x.ts;
      if (y.score !== x.score) return y.score - x.score;
      return y.ts - x.ts;
    });

    const uniqueArticles = [];
    let reportedProgress = null;
    for (const row of scored) {
      const dedupKey = normalizeHeadlineKey(row.article.title) || row.article.id;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);

      if (!reportedProgress && row.reportedProgress) {
        reportedProgress = {
          percent: row.reportedProgress.percent,
          raw: row.reportedProgress.raw,
          articleId: row.article.id,
          source: row.article.source,
          date: row.article.date,
          link: row.article.link,
        };
      }

      uniqueArticles.push({
        id: row.article.id,
        title: row.article.title,
        title_ne: row.article.title_ne || null,
        description: row.article.description,
        description_ne: row.article.description_ne || null,
        source: row.article.source,
        link: row.article.link,
        date: row.article.date,
        category: row.article.category,
        province: row.article.province,
        district: row.article.district,
        timeAgo: row.article.timeAgo,
        matchedPhrase: row.matchedPhrase,
        reportedProgress: row.reportedProgress?.percent ?? null,
      });

      if (uniqueArticles.length >= maxPerProject) break;
    }

    byProject[spec.id] = {
      totalMatched: uniqueArticles.length,
      latestDate: uniqueArticles[0]?.date || null,
      reportedProgress,
      articles: uniqueArticles,
    };
  }
  return byProject;
}

/**
 * Fetches candidate Nepal articles from Turso in batched phrase LIKE queries
 * and computes strict per-project coverage.
 */
export async function fetchProjectCoverageFromDb(db, rawProjects) {
  const specs = normalizeProjectList(rawProjects);
  if (specs.length === 0) {
    return { byProject: {}, checkedPhrases: 0, candidateCount: 0 };
  }

  // Deduplicate SQL search phrases across all projects
  const phraseSet = new Set();
  for (const spec of specs) {
    for (const p of spec.phrases) {
      phraseSet.add(p);
    }
  }
  const allPhrases = [...phraseSet];
  const batches = [];
  for (let i = 0; i < allPhrases.length; i += QUERY_BATCH_SIZE) {
    batches.push(allPhrases.slice(i, i + QUERY_BATCH_SIZE));
  }

  const runBatch = async (phrases) => {
    const clauses = phrases.map(() => '(a.title LIKE ? OR a.description LIKE ?)').join(' OR ');
    const args = [];
    for (const p of phrases) {
      const like = `%${p}%`;
      args.push(like, like);
    }
    args.push(CANDIDATE_LIMIT_PER_BATCH);

    const joinSql = `SELECT a.id, a.title, a.description, a.source, a.link, a.date, a.category, a.province, a.district, a.og_image,
      t.title_ne AS _t_title_ne, t.description_ne AS _t_description_ne, t.source_hash AS _t_source_hash
      FROM articles a
      LEFT JOIN article_translations t ON a.id = t.article_id
      WHERE (a.province IS NULL OR a.province != 'International')
        AND (${clauses})
      ORDER BY a.date DESC
      LIMIT ?`;
    const plainSql = `SELECT a.id, a.title, a.description, a.source, a.link, a.date, a.category, a.province, a.district, a.og_image
      FROM articles a
      WHERE (a.province IS NULL OR a.province != 'International')
        AND (${clauses})
      ORDER BY a.date DESC
      LIMIT ?`;

    try {
      return await db.execute({ sql: joinSql, args });
    } catch (err) {
      if (!isMissingTranslationsError(err)) throw err;
      return await db.execute({ sql: plainSql, args });
    }
  };

  const results = await Promise.all(batches.map(runBatch));
  const now = Date.now();
  const seenIds = new Set();
  const candidates = [];

  for (const res of results) {
    for (const row of (res?.rows || [])) {
      if (!row?.id || seenIds.has(row.id)) continue;
      seenIds.add(row.id);
      candidates.push(mapArticleRow(row, now));
    }
  }

  const byProject = buildProjectCoverageMap(specs, candidates);
  return {
    byProject,
    checkedPhrases: allPhrases.length,
    candidateCount: candidates.length,
  };
}

const FOREIGN_SOURCE_RE = /\b(andaman sheekha|andaman she|sentinel assam|shillong times|nagaland post|eastern mirror|arunachal times|tribune india|greater kashmir|highland post|morung express|rte\.ie|npr|cnbc|politico|sky news|daily maverick|dailymaverick|tass)\b/i;

/**
 * Fetches TRUE multi-day story development timelines from the full Turso archive.
 * Uses 2-of-3 keyword pairs across a bounded 2026+ arc (both earliest & latest)
 * so every timeline shows story START -> key developments -> LATEST update.
 */
export async function fetchStoryTimelinesFromDb(db, rawTopics) {
  if (!Array.isArray(rawTopics) || rawTopics.length === 0) {
    return { byTopic: {} };
  }

  const topics = rawTopics
    .filter((t) => t && (typeof t.id === 'string' || typeof t.id === 'number') && Array.isArray(t.tokens))
    .map((t) => ({
      id: String(t.id).trim().slice(0, 80),
      tokens: [...new Set(
        t.tokens
          .filter((w) => typeof w === 'string')
          .map((w) => w.trim())
          .filter((w) => (/[\u0900-\u097f]/.test(w) ? w.length >= 2 : w.length >= 3))
      )].slice(0, 3),
    }))
    .filter((t) => t.id && t.tokens.length >= 2)
    .slice(0, 15);

  if (topics.length === 0) return { byTopic: {} };

  const queryTopic = async (topic) => {
    const toks = topic.tokens;
    // Build 2-of-3 pair SQL so phrasing changes across weeks still match the exact same story topic.
    const pairs = [];
    if (toks.length >= 3) {
      pairs.push([toks[0], toks[1]], [toks[0], toks[2]], [toks[1], toks[2]]);
    } else {
      pairs.push([toks[0], toks[1]]);
    }
    const pairSql = pairs.map(() => '(a.title LIKE ? AND a.title LIKE ?)').join(' OR ');
    const baseArgs = pairs.flatMap(([a, b]) => [`%${a}%`, `%${b}%`]);

    const runDir = async (orderDir, limitNum) => {
      const args = [...baseArgs, limitNum];
      const joinSql = `SELECT a.id, a.title, a.description, a.source, a.link, a.date, a.category, a.province, a.district, a.og_image,
        t.title_ne AS _t_title_ne, t.description_ne AS _t_description_ne, t.source_hash AS _t_source_hash
        FROM articles a
        LEFT JOIN article_translations t ON a.id = t.article_id
        WHERE (a.province IS NULL OR a.province != 'International')
          AND a.date >= '2026-06-01'
          AND (${pairSql})
        ORDER BY a.date ${orderDir}
        LIMIT ?`;
      const plainSql = `SELECT a.id, a.title, a.description, a.source, a.link, a.date, a.category, a.province, a.district, a.og_image
        FROM articles a
        WHERE (a.province IS NULL OR a.province != 'International')
          AND a.date >= '2026-06-01'
          AND (${pairSql})
        ORDER BY a.date ${orderDir}
        LIMIT ?`;
      try {
        return await db.execute({ sql: joinSql, args });
      } catch (err) {
        if (!isMissingTranslationsError(err)) throw err;
        return await db.execute({ sql: plainSql, args });
      }
    };

    const [earliestRes, latestRes] = await Promise.all([
      runDir('ASC', 12),
      runDir('DESC', 25),
    ]);

    const now = Date.now();
    const boundaryRes = toks.map((tok) => makeBoundaryRegex(tok));
    const seenIds = new Set();
    const seenKeys = new Set();
    const matched = [];

    for (const row of [...(earliestRes?.rows || []), ...(latestRes?.rows || [])]) {
      if (!row?.id || seenIds.has(row.id)) continue;
      seenIds.add(row.id);
      const mapped = mapArticleRow(row, now);
      if (mapped.province === 'International') continue;
      if (FOREIGN_SOURCE_RE.test(mapped.source || '') || FOREIGN_SOURCE_RE.test(mapped.title || '')) continue;

      // Require at least 2 distinct topic tokens matching on word boundary in title
      const hitCount = boundaryRes.reduce((sum, re) => sum + (re.test(mapped.title) ? 1 : 0), 0);
      if (hitCount < 2) continue;

      const dedupKey = normalizeHeadlineKey(mapped.title) || mapped.id;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);
      matched.push({
        id: mapped.id,
        title: mapped.title,
        title_ne: mapped.title_ne || null,
        description: mapped.description,
        description_ne: mapped.description_ne || null,
        source: mapped.source,
        link: mapped.link,
        date: mapped.date,
        category: mapped.category,
        province: mapped.province,
        district: mapped.district,
        timeAgo: mapped.timeAgo,
      });
    }

    // Sort chronologically oldest -> newest and keep balanced start + middle + latest (up to 20 items)
    matched.sort((x, y) => (new Date(x.date || 0).getTime() || 0) - (new Date(y.date || 0).getTime() || 0));
    const trimmed = matched.length > 20
      ? [...matched.slice(0, 6), ...matched.slice(-14)]
      : matched;

    const earliestDate = trimmed[0]?.date || null;
    const latestDate = trimmed[trimmed.length - 1]?.date || null;
    const spanMs = earliestDate && latestDate
      ? Math.max(0, new Date(latestDate).getTime() - new Date(earliestDate).getTime())
      : 0;
    return [topic.id, {
      articles: trimmed,
      earliestDate,
      latestDate,
      spanDays: Math.round(spanMs / 86_400_000),
      totalMatched: matched.length,
    }];
  };

  const entries = await Promise.all(topics.map(queryTopic));
  return { byTopic: Object.fromEntries(entries) };
}

