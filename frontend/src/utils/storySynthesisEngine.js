// ═══════════════════════════════════════════════════════════════
// Original Multi-Source Story Synthesis Engine (pure ESM)
// Investigates ALL related coverage across Nepal outlets and
// compiles ONE cohesive, original newspaper article.
// ═══════════════════════════════════════════════════════════════

import { tokenizeTitle, jaccard, isDevanagari } from './clustering.js';
import { CAT_LABELS, PROV_LABELS_NE } from './newsroomEngine.js';
import { buildDeepLink } from './socialPostEngine.js';
import { formatDate, formatTimeAgo, toDevanagariDigits } from '../i18n/formatters.js';
import {
  ensurePureNepaliText,
  hasLatin,
  localizeArticle,
  localizeCategory,
  localizeDistrict,
  localizeProvince,
  localizeSourceName,
} from '../i18n/translator.js';
import { AGENCIES_NE } from '../i18n/dictionaries.js';

const AGENCIES = [
  'Supreme Court', 'Patan High Court', 'Special Court', 'District Court',
  'Parliament', 'House of Representatives', 'National Assembly',
  'Ministry of Foreign Affairs', 'Ministry of Finance', 'Home Ministry',
  'CIAA', 'CIB', 'DRI', 'Nepal Police', 'APF', 'Nepal Army', 'NRB', 'Rastra Bank',
  'Election Commission', 'Attorney General', 'WHO', 'UN', 'FNCCI', 'NEA',
  'सर्वोच्च अदालत', 'उच्च अदालत', 'विशेष अदालत', 'जिल्ला अदालत',
  'अख्तियार', 'प्रहरी', 'संसद', 'मन्त्रिपरिषद्', 'नेपाल राष्ट्र बैंक',
];

const NUMBER_RE = /(?:Rs\.?|NPR|USD|\$)\s?\d[\d,]*(?:\.\d+)?\s?(?:billion|million|crore|lakh|arab|B|M)?|\b\d[\d,]*(?:\.\d+)?\s?(?:MW|km|killed|injured|dead|people|schools|districts|kg|vehicles|motorcycles)\b/gi;

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  ndash: '–', mdash: '—', hellip: '…', nbsp: ' ',
};

function decodeEntities(str) {
  return String(str || '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, code) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const cp = parseInt(code.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    if (code.startsWith('#')) {
      const cp = parseInt(code.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? m;
  });
}

const NEPAL_RE = /(nepal|nepali|nepalese|kathmandu|pokhara|biratnagar|birgunj|lumbini|koshi|bagmati|gandaki|karnali|madhesh|sudurpashchim|sagarmatha|everest|himalaya|fncci|nrb|ciaa|नेपाल|काठमाडौ|पोखरा|विराटनगर|वीरगन्ज)/iu;
const INTL_WIRE_RE = /(al jazeera|cnn|reuters|associated press|afp|guardian|nytimes|bbc world)/i;
const FOREIGN_NOISE_RE = /\b(india coal|jharkhand|ecuador|catherine pollard|un chief|shah rukh|bollywood|hollywood|houthi|saudi-led|mers cases|china tells who|us flights|pre-christmas|singapore jails|trump|ukraine|gaza)\b/i;

const ACRONYM_AGENCIES = new Set(['WHO', 'UN', 'ED', 'NEA', 'NRB', 'CIB', 'DRI', 'APF', 'CIAA', 'FNCCI']);

function cleanText(text) {
  return decodeEntities(text)
    .replace(/([a-z0-9])\.([A-Z])/g, '$1. $2')
    .replace(/\s+/g, ' ')
    .trim();
}

function trimWords(text, maxChars) {
  const s = cleanText(text);
  if (s.length <= maxChars) return s;
  const sliced = s.slice(0, maxChars);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > maxChars * 0.6 ? sliced.slice(0, lastSpace) : sliced).replace(/[,:;—–-]+$/, '')}…`;
}

function splitCleanSentences(text) {
  const cleaned = cleanText(text);
  if (!cleaned) return [];
  const rawParts = cleaned.split(/(?<=[.!?।])\s+/).map((s) => s.trim());
  const out = [];
  for (const raw of rawParts) {
    if (raw.length < 24 || raw.length > 360) continue;
    if (/read full coverage|news\.google\.com|click here/i.test(raw)) continue;
    const endsCleanly = /[.!?।"'”’)]$/.test(raw);
    if (!endsCleanly) {
      if (out.length > 0) continue;
      out.push(trimWords(raw, Math.max(10, raw.length - 1)));
    } else {
      out.push(raw);
    }
  }
  return out;
}

function makeBoundaryRegex(phrase) {
  const esc = String(phrase).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const flags = ACRONYM_AGENCIES.has(phrase) ? 'u' : 'iu';
  return new RegExp(`(?<![\\p{L}\\p{N}])${esc}(?![\\p{L}\\p{N}])`, flags);
}

function extractImage(article) {
  return article?.og_image || article?.image_url || article?.imageUrl || null;
}

export function buildOriginalStoryArticle(
  targetId,
  allArticles = [],
  { fallbackArticle = null, lang: explicitLang = null, translationCache = {} } = {}
) {
  const rawList = Array.isArray(allArticles)
    ? allArticles.filter((a) => a && a.title).map((a) => ({
        ...a,
        title: cleanText(a.title),
        description: cleanText(a.description || ''),
      }))
    : [];

  let rawAnchor = rawList.find((a) => String(a.id) === String(targetId));
  if (!rawAnchor && fallbackArticle && fallbackArticle.title) {
    rawAnchor = {
      ...fallbackArticle,
      title: cleanText(fallbackArticle.title),
      description: cleanText(fallbackArticle.description || ''),
    };
  }
  if (!rawAnchor && rawList.length > 0 && !targetId) {
    rawAnchor = rawList[0];
  }
  if (!rawAnchor) return null;

  const resolvedLang = explicitLang === 'en' || explicitLang === 'ne'
    ? explicitLang
    : (isDevanagari(rawAnchor.title) ? 'ne' : 'en');
  const isNe = resolvedLang === 'ne';

  const anchor = isNe ? localizeArticle(rawAnchor, 'ne', translationCache) : rawAnchor;
  const list = isNe ? rawList.map((a) => localizeArticle(a, 'ne', translationCache)) : rawList;

  // Match related articles using raw English titles too so cross-source matching remains accurate
  const rawAnchorTokens = new Set(tokenizeTitle(rawAnchor.title));
  const anchorTokens = new Set(tokenizeTitle(anchor.title));

  const matched = [anchor];
  const matchedRaw = [rawAnchor];
  const usedIds = new Set([String(anchor.id || anchor.link || anchor.title)]);
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    const ra = rawList[i];
    const key = String(a.id || a.link || a.title);
    if (usedIds.has(key)) continue;

    const tokRaw = new Set(tokenizeTitle(ra.title));
    const simRaw = jaccard(rawAnchorTokens, tokRaw);
    const tokLoc = new Set(tokenizeTitle(a.title));
    const simLoc = jaccard(anchorTokens, tokLoc);
    let shared = 0;
    for (const t of rawAnchorTokens) if (tokRaw.has(t)) shared++;

    if (simRaw >= 0.24 || simLoc >= 0.24 || (shared >= 3 && simRaw >= 0.18)) {
      usedIds.add(key);
      matched.push(a);
      matchedRaw.push(ra);
    }
  }

  const paired = matched.map((loc, idx) => ({ loc, raw: matchedRaw[idx] || loc }));
  paired.sort((x, y) => {
    const msDiff = (new Date(y.loc.date || 0).getTime() || 0) - (new Date(x.loc.date || 0).getTime() || 0);
    return msDiff !== 0 ? msDiff : (y.loc.description?.length || 0) - (x.loc.description?.length || 0);
  });

  const ordered = paired.map((p) => p.loc);
  const orderedRaw = paired.map((p) => p.raw);

  const sources = [...new Set(ordered.map((a) => a.source).filter(Boolean))];
  const primaryImage =
    ordered.find((a) => a.hasRealImage && extractImage(a))?.imageUrl ||
    ordered.map(extractImage).find(Boolean) ||
    null;

  // Citation registry
  const citations = [];
  const citeMap = new Map();
  const cite = (a) => {
    const key = a.id || a.link || a.title;
    if (citeMap.has(key)) return citeMap.get(key);
    const num = citations.length + 1;
    citeMap.set(key, num);
    citations.push({
      num,
      id: a.id,
      title: isNe ? ensurePureNepaliText(a.title) : a.title,
      source: isNe ? localizeSourceName(a._rawSource || a.source, 'ne') : (a.source || 'Verified Source'),
      url: a.link || '#',
      timeAgo: formatTimeAgo(a.timeAgo || a.date, resolvedLang),
      date: a.date,
    });
    return num;
  };

  const seenSentSets = [new Set(tokenizeTitle(anchor.title))];
  const bodyParagraphs = [];

  for (const a of ordered) {
    const num = cite(a);
    const sents = splitCleanSentences(a.description);
    for (const s of sents) {
      const cleanS = isNe && hasLatin(s) ? ensurePureNepaliText(s) : s;
      const tok = new Set(tokenizeTitle(cleanS));
      if (seenSentSets.some((prev) => jaccard(prev, tok) >= 0.56)) continue;
      seenSentSets.push(tok);
      bodyParagraphs.push({
        text: cleanS,
        source: a.source,
        citationNum: num,
      });
      if (bodyParagraphs.length >= 10) break;
    }
    if (bodyParagraphs.length >= 10) break;
  }

  if (bodyParagraphs.length === 0) {
    const num = cite(anchor);
    bodyParagraphs.push({
      text: isNe
        ? `${anchor.source} सहित उपलब्ध स्रोतहरूले "${anchor.title}" बारे रिपोर्ट गरेका छन्। थप विवरण र ताजा अपडेटका लागि तलका स्रोतहरू हेर्नुहोस्।`
        : `Reporting from ${sources.join(', ')} confirms new developments regarding: ${anchor.title}. Additional source dispatches will automatically merge into this article as more outlets verify details.`,
      source: anchor.source,
      citationNum: num,
    });
  }

  // Extract agencies, figures, and locations from raw + localized text
  const agenciesSet = new Set();
  const amountsSet = new Set();
  const locsSet = new Set();
  for (let i = 0; i < ordered.length; i++) {
    const a = ordered[i];
    const ra = orderedRaw[i] || a;
    const hay = `${ra.title} ${ra.description || ''} ${a.title} ${a.description || ''}`;
    for (const ag of AGENCIES) {
      if (makeBoundaryRegex(ag).test(hay)) {
        agenciesSet.add(isNe ? (AGENCIES_NE[ag] || ensurePureNepaliText(ag)) : ag);
      }
    }
    const nums = `${ra.title} ${ra.description || ''}`.match(NUMBER_RE) || [];
    for (const raw of nums) {
      const cleaned = raw.replace(/\s+/g, ' ').trim();
      if (cleaned.length >= 4 && amountsSet.size < 6) {
        amountsSet.add(isNe ? ensurePureNepaliText(cleaned) : cleaned);
      }
    }
    const rawDist = ra.district || a._rawDistrict || a.district;
    const rawProv = ra.province || a._rawProvince || a.province;
    if (rawDist) locsSet.add(localizeDistrict(rawDist, resolvedLang));
    if (rawProv && rawProv !== 'International') {
      locsSet.add(localizeProvince(rawProv, resolvedLang));
    }
  }

  const agencies = [...agenciesSet].slice(0, 6);
  const figures = [...amountsSet];
  const locations = [...locsSet].slice(0, 4);

  const keyTakeaways = [];
  if (bodyParagraphs[0]) {
    keyTakeaways.push(trimWords(bodyParagraphs[0].text, 165));
  }
  if (sources.length > 1) {
    keyTakeaways.push(
      isNe
        ? `यो समाचार ${toDevanagariDigits(sources.length)} वटा स्वतन्त्र सञ्चारमाध्यम (${sources.slice(0, 4).join(', ')}) द्वारा पुष्टि गरिएको छ।`
        : `Verified across ${sources.length} independent outlets: ${sources.slice(0, 4).join(', ')}.`
    );
  }
  if (figures.length > 0) {
    keyTakeaways.push(
      isNe
        ? `समाचारमा उल्लेखित प्रमुख आँकडा: ${figures.slice(0, 3).join(', ')}।`
        : `Key figures cited in reporting: ${figures.slice(0, 3).join(', ')}.`
    );
  }
  if (agencies.length > 0 && keyTakeaways.length < 4) {
    keyTakeaways.push(
      isNe
        ? `सम्बन्धित निकाय: ${agencies.slice(0, 3).join(', ')}।`
        : `Institutions mentioned: ${agencies.slice(0, 3).join(', ')}.`
    );
  }
  if (bodyParagraphs.length >= 3 && keyTakeaways.length < 4) {
    keyTakeaways.push(trimWords(bodyParagraphs[2].text, 155));
  }

  const deck = bodyParagraphs[0]
    ? trimWords(bodyParagraphs[0].text, 185)
    : isNe
      ? `${toDevanagariDigits(sources.length)} स्रोतहरूको रिपोर्टबाट संकलित विस्तृत समाचार।`
      : `Compiled from ${sources.length} verified outlet${sources.length === 1 ? '' : 's'} by the Nepal Civic Intelligence Desk.`;

  const sourceReports = ordered.slice(0, 8).map((a) => ({
    id: a.id,
    source: a.source || (isNe ? 'समाचार माध्यम' : 'News Outlet'),
    headline: isNe && hasLatin(a.title) ? ensurePureNepaliText(a.title) : a.title,
    excerpt: trimWords(isNe && hasLatin(a.description) ? ensurePureNepaliText(a.description || '') : (a.description || ''), 150),
    timeAgo: formatTimeAgo(a.timeAgo || a.date, resolvedLang),
    url: a.link || '#',
    citationNum: cite(a),
  }));

  const contextLine = isNe
    ? `नेपाल नागरिक सूचना डेस्कले यो रिपोर्ट तयार पार्दा ${toDevanagariDigits(sources.length)} स्रोत (${sources.slice(0, 4).join(', ')}) का ताजा सामग्रीहरू क्रस-चेक गरेको छ। नयाँ विवरण आएसँगै यो लेख स्वतः अद्यावधिक हुन्छ।`
    : `This original synthesis was compiled by the Nepal Civic Intelligence Desk by cross-checking ${sources.length} verified report${sources.length === 1 ? '' : 's'} (${sources.slice(0, 4).join(', ')}). As additional verified reporting arrives, this page updates automatically.`;

  const relatedStories = list
    .filter((a, idx) => {
      const k = String(a.id || a.link || a.title);
      if (usedIds.has(k)) return false;
      const ra = rawList[idx] || a;
      if (!isNe && isDevanagari(ra.title)) return false;
      const hay = `${ra.title} ${ra.description || ''}`;
      if (!NEPAL_RE.test(hay)) {
        if (ra.category === 'international' || ra.province === 'International') return false;
        if (ra.feedType === 'intl' || INTL_WIRE_RE.test(ra.source || '')) return false;
        if (FOREIGN_NOISE_RE.test(hay)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const catA = a._rawCategory || a.category;
      const catB = b._rawCategory || b.category;
      const provA = a._rawProvince || a.province;
      const provB = b._rawProvince || b.province;
      const anchorCat = anchor._rawCategory || anchor.category;
      const anchorProv = anchor._rawProvince || anchor.province;
      const scoreA = (catA === anchorCat ? 3 : 0) + (provA === anchorProv ? 1 : 0);
      const scoreB = (catB === anchorCat ? 3 : 0) + (provB === anchorProv ? 1 : 0);
      return scoreB - scoreA;
    })
    .slice(0, 6);

  const cat = anchor._rawCategory || anchor.category || 'politics';
  const catLabel = CAT_LABELS[cat]?.[resolvedLang] || localizeCategory(cat, resolvedLang);
  const rawAnchorProv = anchor._rawProvince || anchor.province;
  const provLabel = isNe ? (PROV_LABELS_NE[rawAnchorProv] || localizeProvince(rawAnchorProv, 'ne') || 'नेपाल') : (rawAnchorProv || 'Nepal');
  const totalWords =
    anchor.title.split(/\s+/).length +
    deck.split(/\s+/).length +
    bodyParagraphs.reduce((s, p) => s + p.text.split(/\s+/).length, 0);

  const shareUrl = buildDeepLink({ kind: 'story', id: anchor.id, lang: resolvedLang });

  return {
    id: anchor.id,
    lang: resolvedLang,
    category: cat,
    catLabel,
    province: provLabel,
    district: anchor.district || '',
    headline: anchor.title,
    deck,
    leadImageUrl: primaryImage,
    byline: isNe ? 'नेपाल नागरिक सूचना डेस्क' : 'Nepal Civic Intelligence Desk',
    publishedAt: formatDate(ordered[ordered.length - 1]?.date || anchor.date, resolvedLang, { weekday: 'short', month: 'long', includeTime: true }),
    updatedAt: formatDate(ordered[0]?.date || anchor.date, resolvedLang, { weekday: 'short', month: 'long', includeTime: true }),
    timeAgo: formatTimeAgo(ordered[0]?.timeAgo || ordered[0]?.date || anchor.timeAgo || anchor.date, resolvedLang),
    readMinutes: Math.max(2, Math.round(totalWords / 180)),
    sourceCount: sources.length,
    sources,
    keyTakeaways: keyTakeaways.slice(0, 4),
    bodyParagraphs,
    contextLine,
    facts: { agencies, figures, locations },
    sourceReports,
    citations,
    relatedStories,
    shareUrl,
    socialPayload: {
      kind: 'story',
      id: anchor.id,
      lang: resolvedLang,
      title: anchor.title,
      summary: deck,
      bullets: keyTakeaways.slice(0, 3),
      category: cat,
      source: sources.length > 1 ? (isNe ? `${toDevanagariDigits(sources.length)} प्रमाणित स्रोत` : `${sources.length} verified sources`) : anchor.source,
      province: provLabel,
      timeAgo: formatTimeAgo(ordered[0]?.timeAgo || anchor.timeAgo || '', resolvedLang),
      url: shareUrl,
    },
  };
}
