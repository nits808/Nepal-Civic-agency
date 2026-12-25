// ═══════════════════════════════════════════════════════════════
// Newsroom Synthesis Article Engine (pure ESM, zero deps)
// Compiles a cohesive, language-pure Daily Nepal Civic Briefing
// styled like a flagship newspaper edition (Reuters / FT / KP).
// ═══════════════════════════════════════════════════════════════

import { clusterArticles, tokenizeTitle, jaccard, isDevanagari } from './clustering.js';
import { formatDate, formatTimeAgo, toDevanagariDigits } from '../i18n/formatters.js';
import { ensurePureNepaliText, hasLatin, localizeArticle } from '../i18n/translator.js';
import { CAT_LABELS_NE, PROVINCE_LABELS_NE } from '../i18n/dictionaries.js';

export const CAT_LABELS = {
  all:            { en: 'All Nepal',        ne: 'सम्पूर्ण नेपाल' },
  politics:       { en: 'Politics',         ne: CAT_LABELS_NE.politics },
  economy:        { en: 'Economy',          ne: CAT_LABELS_NE.economy },
  disaster:       { en: 'Disaster & Safety',ne: CAT_LABELS_NE.disaster },
  infrastructure: { en: 'Infrastructure',   ne: CAT_LABELS_NE.infrastructure },
  health:         { en: 'Health',           ne: CAT_LABELS_NE.health },
  law:            { en: 'Law & Courts',     ne: CAT_LABELS_NE.law },
  education:      { en: 'Education',        ne: CAT_LABELS_NE.education },
  technology:     { en: 'Technology',       ne: CAT_LABELS_NE.technology },
  environment:    { en: 'Environment',      ne: CAT_LABELS_NE.environment },
  tourism:        { en: 'Tourism',          ne: CAT_LABELS_NE.tourism },
  sports:         { en: 'Sports',           ne: CAT_LABELS_NE.sports },
  international:  { en: 'International',    ne: CAT_LABELS_NE.international },
};

export const PROV_LABELS_NE = PROVINCE_LABELS_NE;

const NEG_WORDS = /(flood|earthquake|landslide|killed|dead|death|scam|corruption|protest|strike|crisis|inflation|deficit|murder|arrest|fire|disaster|बाढी|पहिरो|भूकम्प|मृत्यु|भ्रष्टाचार|विरोध|हडताल)/iu;
const POS_WORDS = /(approved|launched|inaugurated|completed|growth|reform|grant|investment|agreement|peace|vaccine|scholarship|milestone|record|विकास|सम्झौता|सुशासन|उपलब्धि|स्वीकृत)/iu;
const NEPAL_RE = /(nepal|nepali|nepalese|kathmandu|pokhara|biratnagar|birgunj|lumbini|koshi|bagmati|gandaki|karnali|madhesh|sudurpashchim|sagarmatha|everest|himalaya|fncci|nrb|ciaa|नेपाल|काठमाडौ|पोखरा|विराटनगर|वीरगन्ज)/iu;
const INTL_WIRE_RE = /(al jazeera|cnn|reuters|associated press|afp|guardian|nytimes|bbc world)/i;
const FOREIGN_NOISE_RE = /\b(india coal|jharkhand|ecuador|catherine pollard|un chief|shah rukh|bollywood|hollywood|houthi|saudi-led|mers cases|china tells who|us flights|pre-christmas|trump|ukraine|gaza)\b/i;
const NUMBER_RE = /(?:Rs\.?|NPR|USD|\$)\s?\d[\d,]*(?:\.\d+)?\s?(?:billion|million|crore|lakh|arab|B|M)?|\b\d[\d,]*(?:\.\d+)?\s?(?:MW|km|killed|injured|dead|people|schools|districts|kg)\b/gi;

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
  for (let i = 0; i < rawParts.length; i++) {
    let s = rawParts[i];
    if (s.length < 24 || s.length > 340) continue;
    if (/read full coverage|news\.google\.com|click here/i.test(s)) continue;
    const endsCleanly = /[.!?।"'”’)]$/.test(s);
    if (!endsCleanly) {
      if (out.length > 0) continue;
      s = trimWords(s, Math.max(10, s.length - 1));
    }
    out.push(s);
  }
  return out;
}

function detectTone(text, lang) {
  const neg = NEG_WORDS.test(text);
  const pos = POS_WORDS.test(text);
  if (pos && !neg) return lang === 'ne' ? { label: 'सकारात्मक विकास', color: '#10b981' } : { label: 'Constructive', color: '#10b981' };
  if (neg && !pos) return lang === 'ne' ? { label: 'गम्भीर / संवेदनशील', color: '#ef4444' } : { label: 'Urgent Watch', color: '#ef4444' };
  if (pos && neg) return lang === 'ne' ? { label: 'मिश्रित संकेत', color: '#f59e0b' } : { label: 'Mixed Signals', color: '#f59e0b' };
  return lang === 'ne' ? { label: 'तथ्यात्मक', color: '#64748b' } : { label: 'Factual Report', color: '#64748b' };
}

function getCatLabel(cat, lang) {
  return CAT_LABELS[cat]?.[lang] || (lang === 'ne' ? ensurePureNepaliText(cat) : cat);
}

function getProvLabel(prov, lang) {
  if (lang === 'ne') return PROV_LABELS_NE[prov] || ensurePureNepaliText(prov || 'नेपाल');
  return prov;
}

function extractImage(article) {
  return article?.og_image || article?.image_url || article?.imageUrl || null;
}

const BRIEF_TOPIC_SHORT = {
  politics:       { en: 'Politics',       ne: 'राजनीति' },
  economy:        { en: 'Economy',        ne: 'अर्थतन्त्र' },
  disaster:       { en: 'Disaster',       ne: 'विपद्' },
  infrastructure: { en: 'Infrastructure', ne: 'पूर्वाधार' },
  health:         { en: 'Health',         ne: 'स्वास्थ्य' },
  law:            { en: 'Courts',         ne: 'न्यायपालिका' },
  education:      { en: 'Education',      ne: 'शिक्षा' },
  technology:     { en: 'Tech',           ne: 'प्रविधि' },
  environment:    { en: 'Environment',    ne: 'वातावरण' },
  tourism:        { en: 'Tourism',        ne: 'पर्यटन' },
  sports:         { en: 'Sports',         ne: 'खेलकुद' },
  international:  { en: 'World',          ne: 'अन्तर्राष्ट्रिय' },
};

function buildEditionHeadline(edition, topClusters, lang, nowDate) {
  const isNe = lang === 'ne';
  const topicLabels = [...new Set(
    topClusters.slice(0, 3).map((c) => BRIEF_TOPIC_SHORT[c.category]?.[lang] || getCatLabel(c.category, lang))
  )];
  const dateLabel = formatDate(nowDate, lang, { month: 'short', year: false });

  if (edition !== 'all') {
    const ed = getCatLabel(edition, lang);
    return isNe
      ? `${ed} विशेष संक्षेप — ${dateLabel}`
      : `${ed} Briefing: Key Nepal Developments (${dateLabel})`;
  }

  if (topicLabels.length === 0) {
    return isNe ? `नेपाल दैनिक संक्षेप (${dateLabel})` : `Nepal Daily Briefing (${dateLabel})`;
  }
  if (topicLabels.length === 1) {
    return isNe
      ? `नेपाल दैनिक संक्षेप: ${topicLabels[0]} केन्द्रित अपडेट`
      : `Nepal Daily Briefing: ${topicLabels[0]} in Focus`;
  }
  const joined = isNe
    ? `${topicLabels.slice(0, -1).join(', ')} र ${topicLabels[topicLabels.length - 1]}`
    : `${topicLabels.slice(0, -1).join(', ')} & ${topicLabels[topicLabels.length - 1]}`;
  return isNe
    ? `नेपाल दैनिक संक्षेप: ${joined}`
    : `Nepal Daily Briefing: ${joined}`;
}

export function generateNewsroomArticle(articles = [], { edition = 'all', windowHours = 48, lang = 'en' } = {}) {
  const now = Date.now();
  const nowDate = new Date(now);
  const isNe = lang === 'ne';

  const normalized = Array.isArray(articles)
    ? articles
        .filter((a) => a && a.title)
        .map((raw) => {
          const a = isNe && (hasLatin(raw.title) || hasLatin(raw.source) || hasLatin(raw.description))
            ? localizeArticle(raw, 'ne')
            : raw;
          return {
            ...a,
            title: cleanText(a.title),
            description: cleanText(a.description || ''),
            _rawCategory: a._rawCategory || a.category || 'politics',
            _rawProvince: a._rawProvince || a.province || 'National',
            _rawTitle: a._rawTitle || raw.title,
            _rawDescription: a._rawDescription || raw.description || '',
          };
        })
    : [];

  // 1. Filter by edition & strip non-Nepal international wire / entertainment noise from "All Nepal"
  const isNepalRelevant = (a) => {
    const hay = `${a._rawTitle || a.title} ${a._rawDescription || a.description || ''}`;
    if (NEPAL_RE.test(hay)) return true;
    if (a._rawCategory === 'international' || a._rawProvince === 'International') return false;
    if (a.feedType === 'intl' || INTL_WIRE_RE.test(a._rawSource || a.source || '')) return false;
    if (FOREIGN_NOISE_RE.test(hay)) return false;
    return true;
  };

  let scoped = edition === 'all'
    ? normalized.filter(isNepalRelevant)
    : normalized.filter((a) => (a._rawCategory || a.category) === edition);

  if (scoped.length < 3 && edition === 'all') {
    scoped = normalized;
  }

  // 2. Time window filter
  let windowNote = null;
  if (windowHours > 0) {
    const cutoff = now - windowHours * 3_600_000;
    const recent = scoped.filter((a) => {
      const ms = new Date(a.date || 0).getTime();
      return Number.isFinite(ms) && ms >= cutoff;
    });
    if (recent.length >= 6) {
      scoped = recent;
    } else if (scoped.length > 0 && recent.length < 6) {
      windowNote = isNe
        ? `पछिल्लो ${toDevanagariDigits(windowHours)} घण्टामा कम सामग्री (${toDevanagariDigits(recent.length)}) भएकाले उपलब्ध सबै ${toDevanagariDigits(scoped.length)} रिपोर्ट समेटिएको छ।`
        : `Expanded to all ${scoped.length} loaded reports (only ${recent.length} in the last ${windowHours}h).`;
    }
  }

  // 3. Language separation: in 'ne' mode, all scoped articles are already pure Nepali via localizeArticle!
  const neArticles = scoped.filter((a) => isDevanagari(a.title));
  const enArticles = scoped.filter((a) => !isDevanagari(a.title));

  let pool = isNe ? scoped : enArticles;
  const otherPool = isNe ? [] : neArticles;
  let languageFallbackNote = null;

  if (!isNe && pool.length < 4 && scoped.length > 0) {
    pool = scoped;
    languageFallbackNote = 'Few English reports are available in this section right now, so Nepali reports are included.';
  }

  if (pool.length === 0) {
    return {
      empty: true,
      lang,
      edition,
      headline: isNe ? 'कुनै समाचार उपलब्ध छैन' : 'No Reports Available Yet',
      deck: isNe
        ? 'समाचार फिड लोड भएपछि तपाईंको दैनिक सम्पादकीय बुलेटिन यहाँ तयार हुनेछ।'
        : 'Once live feeds finish loading, your daily editorial briefing will appear here.',
      leadStory: null,
      takeaways: [],
      sectorBriefs: [],
      regionalPulse: [],
      keyNumbers: [],
      citations: [],
      meta: {
        edition,
        lang,
        articlesScanned: 0,
        sourcesCount: 0,
        clustersCount: 0,
        otherLanguageCount: otherPool.length,
        generatedAt: nowDate.toISOString(),
        dateFormatted: formatDate(nowDate, lang, { weekday: 'long', month: 'long' }),
        readMinutes: 1,
        windowNote,
        hasMixedScriptNote: false,
        languageFallbackNote,
      },
    };
  }

  const clusters = clusterArticles(pool, { threshold: 0.30, maxItems: 500 });
  const uniqueSources = [...new Set(pool.map((a) => a.source).filter(Boolean))];

  // Citation registry (deduped by article id/link/title)
  const citations = [];
  const citeMap = new Map();
  const cite = (article) => {
    const key = article.id || article.link || article.title;
    if (citeMap.has(key)) return citeMap.get(key);
    const num = citations.length + 1;
    citeMap.set(key, num);
    citations.push({
      num,
      id: article.id,
      title: isNe ? ensurePureNepaliText(article.title) : article.title,
      source: isNe ? ensurePureNepaliText(article.source || 'समाचार') : (article.source || 'News'),
      url: article.link || '#',
      timeAgo: formatTimeAgo(article.timeAgo || article.date, lang),
      category: article._rawCategory || article.category || 'politics',
    });
    return num;
  };

  const leadCluster =
    clusters.find((c) => c.sourceCount >= 2 && c.lead.description?.length >= 60) ||
    clusters.find((c) => c.lead.description?.length >= 60) ||
    clusters[0];

  const leadCategory = leadCluster.lead?._rawCategory || leadCluster.category || 'politics';
  const leadProvince = leadCluster.lead?._rawProvince || leadCluster.province || 'National';
  const usedClusterIds = new Set([leadCluster.id]);

  // Executive "What Else Matters" / Highlights
  const takeaways = [];
  for (const cl of clusters) {
    if (usedClusterIds.has(cl.id)) continue;
    if (takeaways.length >= 4) break;
    const leadArt = cl.lead;
    const cat = leadArt._rawCategory || cl.category || 'politics';
    const num = cite(leadArt);
    const firstSentence = splitCleanSentences(leadArt.description)[0] || '';
    const rawHeadline = isNe ? ensurePureNepaliText(cl.headline) : cl.headline;
    const rawSummary = firstSentence && jaccard(new Set(tokenizeTitle(firstSentence)), new Set(tokenizeTitle(cl.headline))) < 0.7
      ? trimWords(isNe ? ensurePureNepaliText(firstSentence) : firstSentence, 155)
      : '';

    takeaways.push({
      id: leadArt.id,
      text: rawHeadline,
      summary: rawSummary,
      source: isNe ? ensurePureNepaliText(leadArt.source) : leadArt.source,
      timeAgo: formatTimeAgo(leadArt.timeAgo || leadArt.date, lang),
      url: leadArt.link || '#',
      category: cat,
      catLabel: getCatLabel(cat, lang),
      sourceCount: cl.sourceCount,
      citationNums: [num],
    });
    usedClusterIds.add(cl.id);
  }

  const topForTitle = [leadCluster, ...clusters.filter((c) => c.id !== leadCluster.id).slice(0, 4)].map((c) => ({
    ...c,
    category: c.lead?._rawCategory || c.category,
  }));
  const headline = buildEditionHeadline(edition, topForTitle, lang, nowDate);

  const highlightCats = [...new Set(takeaways.map((t) => t.catLabel))].slice(0, 2);
  const cleanLeadHeadline = isNe ? ensurePureNepaliText(leadCluster.headline) : leadCluster.headline;
  const deck = isNe
    ? `आजको मुख्य विषय "${trimWords(cleanLeadHeadline, 95)}" रहेको छ। ${highlightCats.length ? `साथै ${highlightCats.join(' र ')} क्षेत्रका प्रमुख घटनाक्रमसहित ` : ''}${toDevanagariDigits(uniqueSources.length)} वटा सञ्चारमाध्यमका ${toDevanagariDigits(pool.length)} रिपोर्टको आधारमा तयार पारिएको विस्तृत संक्षेप।`
    : `Leading today's briefing: ${trimWords(cleanLeadHeadline, 110)}.${highlightCats.length ? ` Plus key updates across ${highlightCats.join(' and ')}.` : ''} Curated from ${pool.length} reports across ${uniqueSources.length} verified outlets.`;

  // Lead Story Deep Dive
  const seenSentenceSets = [new Set(tokenizeTitle(cleanLeadHeadline))];
  const leadParagraphs = [];
  for (const a of leadCluster.articles.slice(0, 5)) {
    const num = cite(a);
    const sentences = splitCleanSentences(a.description);
    for (const s of sentences.slice(0, 2)) {
      const textSent = isNe ? ensurePureNepaliText(s) : s;
      const tok = new Set(tokenizeTitle(textSent));
      if (seenSentenceSets.some((prev) => jaccard(prev, tok) >= 0.52)) continue;
      seenSentenceSets.push(tok);
      leadParagraphs.push({ text: textSent, citationNums: [num] });
      if (leadParagraphs.length >= 4) break;
    }
    if (leadParagraphs.length >= 4) break;
  }
  if (leadParagraphs.length === 0) {
    const num = cite(leadCluster.lead);
    const leadSource = isNe ? ensurePureNepaliText(leadCluster.lead.source) : leadCluster.lead.source;
    leadParagraphs.push({
      text: isNe
        ? `${leadSource} ले रिपोर्ट गरेअनुसार ${cleanLeadHeadline}। विस्तृत विवरणका लागि मूल समाचार स्रोतमा जानुहोस्।`
        : `${leadSource} reports: ${cleanLeadHeadline}. See the original source link for the full dispatch.`,
      citationNums: [num],
    });
  }

  const leadSourcesLocalized = isNe
    ? leadCluster.sources.map((s) => ensurePureNepaliText(s))
    : leadCluster.sources;

  const whyItMatters = isNe
    ? leadCluster.sourceCount > 1
      ? `यो विषयलाई ${toDevanagariDigits(leadCluster.sourceCount)} वटा फरक सञ्चारमाध्यम (${leadSourcesLocalized.slice(0, 3).join(', ')}) ले एकसाथ प्राथमिकताका साथ प्रकाशन गरेका छन्, जसले ${getCatLabel(leadCategory, 'ne')} र ${getProvLabel(leadProvince, 'ne')} क्षेत्रका लागि यसको उच्च महत्त्व दर्शाउँछ।`
      : `${getProvLabel(leadProvince, 'ne')} केन्द्रित ${getCatLabel(leadCategory, 'ne')} क्षेत्रको यो ताजा घटनाक्रम आगामी नीतिगत तथा सार्वजनिक बहसमा प्रभावकारी हुनसक्छ।`
    : leadCluster.sourceCount > 1
      ? `Tracked across ${leadCluster.sourceCount} independent outlets (${leadSourcesLocalized.slice(0, 3).join(', ')}), making this today's highest-consensus development in ${getCatLabel(leadCategory, 'en').toLowerCase()}.`
      : `A notable developing report in ${getCatLabel(leadCategory, 'en').toLowerCase()} with direct relevance to ${leadProvince || 'Nepal'}.`;

  const leadStory = {
    id: leadCluster.lead.id,
    clusterId: leadCluster.id,
    headline: cleanLeadHeadline,
    category: leadCategory,
    catLabel: getCatLabel(leadCategory, lang),
    province: getProvLabel(leadProvince, lang),
    source: isNe ? ensurePureNepaliText(leadCluster.lead.source) : leadCluster.lead.source,
    timeAgo: formatTimeAgo(leadCluster.lead.timeAgo || leadCluster.lead.date, lang),
    url: leadCluster.lead.link || '#',
    citationNum: cite(leadCluster.lead),
    sourceCount: leadCluster.sourceCount,
    sources: leadSourcesLocalized,
    consensusText: isNe
      ? leadCluster.sourceCount > 1
        ? `${toDevanagariDigits(leadCluster.sourceCount)} स्रोतबाट पुष्टि`
        : `प्रमुख स्रोत: ${ensurePureNepaliText(leadCluster.lead.source)}`
      : leadCluster.sourceCount > 1
        ? `Confirmed by ${leadCluster.sourceCount} outlets`
        : `Reported by ${leadCluster.lead.source}`,
    tone: detectTone(`${cleanLeadHeadline} ${leadCluster.lead.description || ''}`, lang),
    paragraphs: leadParagraphs,
    whyItMatters,
    imageUrl: extractImage(leadCluster.lead),
  };

  // Sector Desks
  const byCat = new Map();
  for (const cl of clusters) {
    if (usedClusterIds.has(cl.id)) continue;
    const cat = cl.lead?._rawCategory || cl.category || 'politics';
    if (!byCat.has(cat)) byCat.set(cat, []);
    byCat.get(cat).push(cl);
  }

  const sectorBriefs = [...byCat.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 4)
    .map(([cat, cls]) => {
      const top = cls.slice(0, 2);
      const items = top.map((cl) => {
        const num = cite(cl.lead);
        const sent = splitCleanSentences(cl.lead.description)[0] || '';
        const clHead = isNe ? ensurePureNepaliText(cl.headline) : cl.headline;
        const sentText = isNe ? ensurePureNepaliText(sent) : sent;
        const excerpt = sentText && jaccard(new Set(tokenizeTitle(sentText)), new Set(tokenizeTitle(clHead))) < 0.7
          ? trimWords(sentText, 130)
          : '';
        return {
          headline: clHead,
          excerpt,
          source: isNe ? ensurePureNepaliText(cl.lead.source) : cl.lead.source,
          timeAgo: formatTimeAgo(cl.lead.timeAgo || cl.lead.date, lang),
          url: cl.lead.link || '#',
          sourceCount: cl.sourceCount,
          citationNum: num,
        };
      });
      return {
        category: cat,
        label: getCatLabel(cat, lang),
        totalStories: cls.length,
        items,
      };
    });

  // Regional Pulse
  const provMap = new Map();
  for (const a of pool) {
    const p = a._rawProvince || a.province || 'National';
    if (p === 'International' || p === 'National') continue;
    if (!provMap.has(p)) provMap.set(p, { count: 0, lead: a });
    provMap.get(p).count += 1;
  }
  const regionalPulse = [...provMap.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 7)
    .map(([prov, info]) => ({
      province: prov,
      label: getProvLabel(prov, lang),
      count: info.count,
      topHeadline: isNe ? ensurePureNepaliText(info.lead.title) : info.lead.title,
      source: isNe ? ensurePureNepaliText(info.lead.source) : info.lead.source,
      url: info.lead.link || '#',
      citationNum: cite(info.lead),
    }));

  // Key Numbers
  const keyNumbers = [];
  const seenNums = new Set();
  for (const a of pool) {
    const txt = `${a._rawTitle || a.title} ${a._rawDescription || a.description || ''}`;
    const found = txt.match(NUMBER_RE) || [];
    for (const raw of found) {
      const val = raw.replace(/\s+/g, ' ').trim();
      const key = val.toLowerCase();
      if (val.length < 4 || seenNums.has(key)) continue;
      seenNums.add(key);
      keyNumbers.push({
        value: isNe ? ensurePureNepaliText(val) : val,
        context: trimWords(isNe ? ensurePureNepaliText(a.title) : a.title, 80),
        source: isNe ? ensurePureNepaliText(a.source) : a.source,
        citationNum: cite(a),
      });
      if (keyNumbers.length >= 6) break;
    }
    if (keyNumbers.length >= 6) break;
  }

  const totalWords =
    headline.split(/\s+/).length +
    deck.split(/\s+/).length +
    leadParagraphs.reduce((s, p) => s + p.text.split(/\s+/).length, 0) +
    takeaways.reduce((s, t) => s + t.text.split(/\s+/).length + (t.summary ? t.summary.split(/\s+/).length : 0), 0) +
    sectorBriefs.reduce((s, sb) => s + sb.items.reduce((t, i) => t + i.headline.split(/\s+/).length + i.excerpt.split(/\s+/).length, 0), 0);

  return {
    empty: false,
    lang,
    edition,
    headline,
    deck,
    leadStory,
    takeaways,
    sectorBriefs,
    regionalPulse,
    keyNumbers,
    citations,
    meta: {
      edition,
      lang,
      articlesScanned: pool.length,
      sourcesCount: uniqueSources.length,
      clustersCount: clusters.length,
      otherLanguageCount: otherPool.length,
      generatedAt: nowDate.toISOString(),
      dateFormatted: formatDate(nowDate, lang, { weekday: 'long', month: 'long' }),
      readMinutes: Math.max(2, Math.round(totalWords / 180)),
      windowNote,
      hasMixedScriptNote: false,
      languageFallbackNote,
    },
  };
}

export function newsroomToMarkdown(article) {
  if (!article || article.empty) return '';
  const isNe = article.lang === 'ne';
  const brand = isNe ? 'नेपाल नागरिक सूचना' : 'Nepal Civic Intelligence';
  const fmt = (n) => (isNe ? toDevanagariDigits(n) : String(n));
  const lines = [
    `# ${article.headline}`,
    `*${article.meta.dateFormatted} · ${brand}*`,
    '',
    `> ${article.deck}`,
    '',
  ];
  if (article.leadStory) {
    lines.push(`## ${isNe ? 'मुख्य समाचार' : 'Lead Story'}: ${article.leadStory.headline}`);
    lines.push(`*${article.leadStory.consensusText}*`, '');
    for (const p of article.leadStory.paragraphs) {
      lines.push(`${p.text} [${p.citationNums.map(fmt).join(', ')}]`, '');
    }
    if (article.leadStory.whyItMatters) {
      lines.push(`**${isNe ? 'यो किन महत्त्वपूर्ण छ:' : 'Why it matters:'}** ${article.leadStory.whyItMatters}`, '');
    }
  }
  if (article.takeaways.length) {
    lines.push(`## ${isNe ? 'संक्षिप्त मुख्य बुँदाहरू' : 'What Else Matters'}`);
    for (const t of article.takeaways) {
      lines.push(`- **${t.catLabel}:** ${t.text}${t.summary ? ` — ${t.summary}` : ''} [${t.citationNums.map(fmt).join(', ')}]`);
    }
    lines.push('');
  }
  if (article.sectorBriefs.length) {
    lines.push(`## ${isNe ? 'क्षेत्रगत डेस्क' : 'Sector Desks'}`);
    for (const sb of article.sectorBriefs) {
      lines.push(`### ${sb.label}`);
      for (const it of sb.items) {
        lines.push(`- **${it.headline}**${it.excerpt ? ` — ${it.excerpt}` : ''} [${fmt(it.citationNum)}]`);
      }
      lines.push('');
    }
  }
  if (article.citations.length) {
    lines.push(`## ${isNe ? 'सन्दर्भ स्रोतहरू' : 'Sources Cited'}`);
    for (const c of article.citations) {
      lines.push(`${fmt(c.num)}. [${c.title}](${c.url}) — *${c.source}*`);
    }
  }
  return lines.join('\n');
}

export function newsroomToPlainText(article) {
  return newsroomToMarkdown(article)
    .replace(/^#+\s*/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\*(.+?)\*/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)');
}
