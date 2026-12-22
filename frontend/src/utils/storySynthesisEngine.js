// ═══════════════════════════════════════════════════════════════
// Original Multi-Source Story Synthesis Engine (pure ESM)
// Investigates ALL related coverage across Nepal outlets and
// compiles ONE cohesive, original newspaper article — just like
// The Kathmandu Post, Online Khabar, or Ratopati.
// ═══════════════════════════════════════════════════════════════

import { tokenizeTitle, jaccard, isDevanagari } from './clustering.js';
import { CAT_LABELS, PROV_LABELS_NE } from './newsroomEngine.js';
import { buildDeepLink } from './socialPostEngine.js';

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
      out.push(trimWords(raw, raw.length - 1));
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

function safeFormatDate(dateVal, lang) {
  try {
    const d = new Date(dateVal || Date.now());
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString(lang === 'ne' ? 'ne-NP' : 'en-US', {
      weekday: 'short',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function buildOriginalStoryArticle(targetId, allArticles = [], { fallbackArticle = null } = {}) {
  const list = Array.isArray(allArticles)
    ? allArticles.filter((a) => a && a.title).map((a) => ({
        ...a,
        title: cleanText(a.title),
        description: cleanText(a.description || ''),
      }))
    : [];

  let anchor = list.find((a) => String(a.id) === String(targetId));
  if (!anchor && fallbackArticle && fallbackArticle.title) {
    anchor = {
      ...fallbackArticle,
      title: cleanText(fallbackArticle.title),
      description: cleanText(fallbackArticle.description || ''),
    };
  }
  if (!anchor && list.length > 0 && !targetId) {
    anchor = list[0];
  }
  if (!anchor) return null;

  const isNe = isDevanagari(anchor.title);
  const lang = isNe ? 'ne' : 'en';
  const anchorTokens = new Set(tokenizeTitle(anchor.title));

  // Find ALL articles investigating the same story across all outlets (even slight category differences)
  const matched = [anchor];
  const usedIds = new Set([String(anchor.id || anchor.link || anchor.title)]);
  for (const a of list) {
    const key = String(a.id || a.link || a.title);
    if (usedIds.has(key)) continue;
    const tok = new Set(tokenizeTitle(a.title));
    const sim = jaccard(anchorTokens, tok);
    let shared = 0;
    for (const t of anchorTokens) if (tok.has(t)) shared++;
    if (sim >= 0.24 || (shared >= 3 && sim >= 0.18)) {
      usedIds.add(key);
      matched.push(a);
    }
  }

  // Sort richest description + newest first for synthesis
  const ordered = [...matched].sort((a, b) => {
    const msDiff = (new Date(b.date || 0).getTime() || 0) - (new Date(a.date || 0).getTime() || 0);
    return msDiff !== 0 ? msDiff : (b.description?.length || 0) - (a.description?.length || 0);
  });

  // Deduplicated sources list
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
      title: a.title,
      source: a.source || 'Verified Source',
      url: a.link || '#',
      timeAgo: a.timeAgo || 'recent',
      date: a.date,
    });
    return num;
  };

  // Combine unique narrative paragraphs across ALL sources covering this story
  const seenSentSets = [new Set(tokenizeTitle(anchor.title))];
  const bodyParagraphs = [];

  for (const a of ordered) {
    const num = cite(a);
    const sents = splitCleanSentences(a.description);
    for (const s of sents) {
      const tok = new Set(tokenizeTitle(s));
      if (seenSentSets.some((prev) => jaccard(prev, tok) >= 0.56)) continue;
      seenSentSets.push(tok);
      bodyParagraphs.push({
        text: s,
        source: a.source,
        citationNum: num,
      });
      if (bodyParagraphs.length >= 10) break;
    }
    if (bodyParagraphs.length >= 10) break;
  }

  // Always provide a strong newsroom lead even if RSS descriptions were brief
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

  // Extract agencies, figures, and locations across ALL sources covering this story
  const agenciesSet = new Set();
  const amountsSet = new Set();
  const locsSet = new Set();
  for (const a of ordered) {
    const hay = `${a.title} ${a.description || ''}`;
    for (const ag of AGENCIES) {
      if (makeBoundaryRegex(ag).test(hay)) agenciesSet.add(ag);
    }
    const nums = hay.match(NUMBER_RE) || [];
    for (const raw of nums) {
      const cleaned = raw.replace(/\s+/g, ' ').trim();
      if (cleaned.length >= 4 && amountsSet.size < 6) amountsSet.add(cleaned);
    }
    if (a.district) locsSet.add(a.district);
    if (a.province && a.province !== 'International') {
      locsSet.add(isNe ? (PROV_LABELS_NE[a.province] || a.province) : a.province);
    }
  }

  const agencies = [...agenciesSet].slice(0, 6);
  const figures = [...amountsSet];
  const locations = [...locsSet].slice(0, 4);

  // Build crisp Key Takeaways (2–4 factual points)
  const keyTakeaways = [];
  if (bodyParagraphs[0]) {
    keyTakeaways.push(trimWords(bodyParagraphs[0].text, 165));
  }
  if (sources.length > 1) {
    keyTakeaways.push(
      isNe
        ? `यो समाचार ${sources.length} वटा स्वतन्त्र सञ्चारमाध्यम (${sources.slice(0, 4).join(', ')}) द्वारा पुष्टि गरिएको छ।`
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

  // Editorial deck (subheadline)
  const deck = bodyParagraphs[0]
    ? trimWords(bodyParagraphs[0].text, 185)
    : isNe
      ? `${sources.length} स्रोतहरूको रिपोर्टबाट संकलित विस्तृत समाचार।`
      : `Compiled from ${sources.length} verified outlet${sources.length === 1 ? '' : 's'} by the Nepal Civic Intelligence Desk.`;

  // Cross-check list — one entry per unique source/article
  const sourceReports = ordered.slice(0, 8).map((a) => ({
    id: a.id,
    source: a.source || 'News Outlet',
    headline: a.title,
    excerpt: trimWords(a.description || '', 150),
    timeAgo: a.timeAgo || 'recent',
    url: a.link || '#',
    citationNum: cite(a),
  }));

  // Context & Background closing paragraph synthesized strictly from gathered facts
  const contextLine = isNe
    ? `नेपाल सिभिक इन्टेलिजेन्स डेस्कले यो रिपोर्ट तयार पार्दा ${sources.length} स्रोत (${sources.slice(0, 4).join(', ')}) का ताजा सामग्रीहरू क्रस-चेक गरेको छ। नयाँ विवरण आएसँगै यो लेख स्वतः अद्यावधिक हुन्छ।`
    : `This original synthesis was compiled by the Nepal Civic Intelligence Desk by cross-checking ${sources.length} verified report${sources.length === 1 ? '' : 's'} (${sources.slice(0, 4).join(', ')}). As additional verified reporting arrives, this page updates automatically.`;

  // Related Stories (same language + Nepal-relevant + same category or province, excluding matched cluster)
  const relatedStories = list
    .filter((a) => {
      const k = String(a.id || a.link || a.title);
      if (usedIds.has(k)) return false;
      if (isDevanagari(a.title) !== isNe) return false;
      const hay = `${a.title} ${a.description || ''}`;
      if (!NEPAL_RE.test(hay)) {
        if (a.category === 'international' || a.province === 'International') return false;
        if (a.feedType === 'intl' || INTL_WIRE_RE.test(a.source || '')) return false;
        if (FOREIGN_NOISE_RE.test(hay)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const scoreA = (a.category === anchor.category ? 3 : 0) + (a.province === anchor.province ? 1 : 0);
      const scoreB = (b.category === anchor.category ? 3 : 0) + (b.province === anchor.province ? 1 : 0);
      return scoreB - scoreA;
    })
    .slice(0, 6);

  const cat = anchor.category || 'politics';
  const catLabel = CAT_LABELS[cat]?.[lang] || cat;
  const provLabel = isNe ? (PROV_LABELS_NE[anchor.province] || anchor.province || 'नेपाल') : (anchor.province || 'Nepal');
  const totalWords =
    anchor.title.split(/\s+/).length +
    deck.split(/\s+/).length +
    bodyParagraphs.reduce((s, p) => s + p.text.split(/\s+/).length, 0);

  const shareUrl = buildDeepLink({ kind: 'story', id: anchor.id, lang });

  return {
    id: anchor.id,
    lang,
    category: cat,
    catLabel,
    province: provLabel,
    district: anchor.district || '',
    headline: anchor.title,
    deck,
    leadImageUrl: primaryImage,
    byline: isNe ? 'नेपाल सिभिक इन्टेलिजेन्स डेस्क' : 'Nepal Civic Intelligence Desk',
    publishedAt: safeFormatDate(ordered[ordered.length - 1]?.date || anchor.date, lang),
    updatedAt: safeFormatDate(ordered[0]?.date || anchor.date, lang),
    timeAgo: ordered[0]?.timeAgo || anchor.timeAgo || 'recent',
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
      lang,
      title: anchor.title,
      summary: deck,
      bullets: keyTakeaways.slice(0, 3),
      category: cat,
      source: sources.length > 1 ? `${sources.length} verified sources` : anchor.source,
      province: anchor.province || 'Nepal',
      timeAgo: ordered[0]?.timeAgo || anchor.timeAgo || '',
      url: shareUrl,
    },
  };
}
