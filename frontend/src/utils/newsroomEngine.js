// ═══════════════════════════════════════════════════════════════
// Newsroom Synthesis Article Engine (pure ESM, zero deps)
// Compiles a cohesive, language-pure Daily Nepal Civic Briefing
// styled like a flagship newspaper edition (Reuters / FT / KP).
// ═══════════════════════════════════════════════════════════════

import { clusterArticles, tokenizeTitle, jaccard, isDevanagari } from './clustering.js';

export const CAT_LABELS = {
  all:            { en: 'All Nepal',        ne: 'सम्पूर्ण नेपाल' },
  politics:       { en: 'Politics',         ne: 'राजनीति' },
  economy:        { en: 'Economy',          ne: 'अर्थतन्त्र' },
  disaster:       { en: 'Disaster & Safety',ne: 'विपद् र सुरक्षा' },
  infrastructure: { en: 'Infrastructure',   ne: 'पूर्वाधार' },
  health:         { en: 'Health',           ne: 'स्वास्थ्य' },
  law:            { en: 'Law & Courts',     ne: 'कानुन र अदालत' },
  education:      { en: 'Education',        ne: 'शिक्षा' },
  technology:     { en: 'Technology',       ne: 'प्रविधि' },
  environment:    { en: 'Environment',      ne: 'वातावरण' },
  tourism:        { en: 'Tourism',          ne: 'पर्यटन' },
  sports:         { en: 'Sports',           ne: 'खेलकुद' },
  international:  { en: 'International',    ne: 'अन्तर्राष्ट्रिय' },
};

export const PROV_LABELS_NE = {
  'Province No. 1': 'कोशी प्रदेश',
  Madhesh: 'मधेश प्रदेश',
  Bagmati: 'बागमती प्रदेश',
  Gandaki: 'गण्डकी प्रदेश',
  Lumbini: 'लुम्बिनी प्रदेश',
  Karnali: 'कर्णाली प्रदेश',
  Sudurpashchim: 'सुदूरपश्चिम प्रदेश',
  National: 'राष्ट्रिय',
};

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
    if (s.length < 28 || s.length > 320) continue;
    if (/read full coverage|news\.google\.com|click here/i.test(s)) continue;
    const endsCleanly = /[.!?।"'”’)]$/.test(s);
    if (!endsCleanly) {
      // Last chunk from RSS was likely cut off mid-word (e.g., "bodies of all fou")
      if (out.length > 0) continue;
      s = trimWords(s, s.length - 1);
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
  return CAT_LABELS[cat]?.[lang] || cat;
}

function getProvLabel(prov, lang) {
  if (lang === 'ne') return PROV_LABELS_NE[prov] || prov;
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
  const dateLabel = (() => {
    try {
      return nowDate.toLocaleDateString(isNe ? 'ne-NP' : 'en-US', { month: 'short', day: 'numeric' });
    } catch {
      return '';
    }
  })();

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
        .map((a) => ({
          ...a,
          title: cleanText(a.title),
          description: cleanText(a.description || ''),
        }))
    : [];

  // 1. Filter by edition & strip non-Nepal international wire / entertainment noise from "All Nepal"
  const isNepalRelevant = (a) => {
    const hay = `${a.title} ${a.description || ''}`;
    if (NEPAL_RE.test(hay)) return true;
    if (a.category === 'international' || a.province === 'International') return false;
    if (a.feedType === 'intl' || INTL_WIRE_RE.test(a.source || '')) return false;
    if (FOREIGN_NOISE_RE.test(hay)) return false;
    return true;
  };

  let scoped = edition === 'all'
    ? normalized.filter(isNepalRelevant)
    : normalized.filter((a) => a.category === edition);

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
    } else if (scoped.length > 0 && recent.length > 0 && recent.length < 6) {
      windowNote = isNe
        ? `पछिल्लो ${windowHours} घण्टामा कम सामग्री भएकाले उपलब्ध सबै ${scoped.length} रिपोर्ट समेटिएको छ।`
        : `Expanded to all ${scoped.length} loaded reports for broader coverage beyond the last ${windowHours}h.`;
    }
  }

  // 3. Strict language separation so English & Nepali never jumble together!
  const neArticles = scoped.filter((a) => isDevanagari(a.title));
  const enArticles = scoped.filter((a) => !isDevanagari(a.title));
  const preferredPool = isNe ? neArticles : enArticles;
  const otherPool = isNe ? enArticles : neArticles;

  let pool = preferredPool;
  let languageFallbackNote = null;
  if (pool.length < 4 && scoped.length > 0) {
    pool = scoped;
    languageFallbackNote = isNe
      ? 'यस खण्डमा नेपाली समाचार कम भएकाले अंग्रेजी स्रोतका रिपोर्टहरू पनि समावेश गरिएको छ।'
      : 'Few English reports are available in this section right now, so Nepali reports are included.';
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
        dateFormatted: nowDate.toLocaleDateString(isNe ? 'ne-NP' : 'en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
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
      title: article.title,
      source: article.source || 'News',
      url: article.link || '#',
      timeAgo: article.timeAgo || 'recent',
      category: article.category || 'politics',
    });
    return num;
  };

  // Pick lead story: highest-scoring cluster that has a meaningful headline & preferably multi-source + description
  const leadCluster =
    clusters.find((c) => c.sourceCount >= 2 && c.lead.description?.length >= 60) ||
    clusters.find((c) => c.lead.description?.length >= 60) ||
    clusters[0];

  const usedClusterIds = new Set([leadCluster.id]);

  // Executive "What Else Matters" / Highlights — 4 distinct clusters, never repeating Lead
  const takeaways = [];
  for (const cl of clusters) {
    if (usedClusterIds.has(cl.id)) continue;
    if (takeaways.length >= 4) break;
    const leadArt = cl.lead;
    const num = cite(leadArt);
    const firstSentence = splitCleanSentences(leadArt.description)[0] || '';
    takeaways.push({
      id: leadArt.id,
      text: cl.headline,
      summary: firstSentence && jaccard(new Set(tokenizeTitle(firstSentence)), new Set(tokenizeTitle(cl.headline))) < 0.7
        ? trimWords(firstSentence, 155)
        : '',
      source: leadArt.source,
      timeAgo: leadArt.timeAgo || 'recent',
      url: leadArt.link || '#',
      category: cl.category,
      catLabel: getCatLabel(cl.category, lang),
      sourceCount: cl.sourceCount,
      citationNums: [num],
    });
    usedClusterIds.add(cl.id);
  }

  // Curated Broadsheet Headline & Prose Deck
  const topForTitle = [leadCluster, ...clusters.filter((c) => c.id !== leadCluster.id).slice(0, 4)];
  const headline = buildEditionHeadline(edition, topForTitle, lang, nowDate);

  const highlightCats = [...new Set(takeaways.map((t) => t.catLabel))].slice(0, 2);
  const deck = isNe
    ? `आजको मुख्य विषय "${trimWords(leadCluster.headline, 95)}" रहेको छ। ${highlightCats.length ? `साथै ${highlightCats.join(' र ')} क्षेत्रका प्रमुख घटनाक्रमसहित ` : ''}${uniqueSources.length} वटा सञ्चारमाध्यमका ${pool.length} रिपोर्टको आधारमा तयार पारिएको विस्तृत संक्षेप।`
    : `Leading today's briefing: ${trimWords(leadCluster.headline, 110)}.${highlightCats.length ? ` Plus key updates across ${highlightCats.join(' and ')}.` : ''} Curated from ${pool.length} reports across ${uniqueSources.length} verified outlets.`;

  // Lead Story Deep Dive — synthesize clean non-duplicate sentences
  const seenSentenceSets = [new Set(tokenizeTitle(leadCluster.headline))];
  const leadParagraphs = [];
  for (const a of leadCluster.articles.slice(0, 5)) {
    const num = cite(a);
    const sentences = splitCleanSentences(a.description);
    for (const s of sentences.slice(0, 2)) {
      const tok = new Set(tokenizeTitle(s));
      if (seenSentenceSets.some((prev) => jaccard(prev, tok) >= 0.52)) continue;
      seenSentenceSets.push(tok);
      leadParagraphs.push({ text: s, citationNums: [num] });
      if (leadParagraphs.length >= 4) break;
    }
    if (leadParagraphs.length >= 4) break;
  }
  if (leadParagraphs.length === 0) {
    const num = cite(leadCluster.lead);
    leadParagraphs.push({
      text: isNe
        ? `${leadCluster.lead.source} ले रिपोर्ट गरेअनुसार ${leadCluster.headline}। विस्तृत विवरणका लागि मूल समाचार स्रोतमा जानुहोस्।`
        : `${leadCluster.lead.source} reports: ${leadCluster.headline}. See the original source link for the full dispatch.`,
      citationNums: [num],
    });
  }

  const whyItMatters = isNe
    ? leadCluster.sourceCount > 1
      ? `यो विषयलाई ${leadCluster.sourceCount} वटा फरक सञ्चारमाध्यम (${leadCluster.sources.slice(0, 3).join(', ')}) ले एकसाथ प्राथमिकताका साथ प्रकाशन गरेका छन्, जसले ${getCatLabel(leadCluster.category, 'ne')} र ${getProvLabel(leadCluster.province, 'ne')} क्षेत्रका लागि यसको उच्च महत्त्व दर्शाउँछ।`
      : `${getProvLabel(leadCluster.province, 'ne')} केन्द्रित ${getCatLabel(leadCluster.category, 'ne')} क्षेत्रको यो ताजा घटनाक्रम आगामी नीतिगत तथा सार्वजनिक बहसमा प्रभावकारी हुनसक्छ।`
    : leadCluster.sourceCount > 1
      ? `Tracked across ${leadCluster.sourceCount} independent outlets (${leadCluster.sources.slice(0, 3).join(', ')}), making this today's highest-consensus development in ${getCatLabel(leadCluster.category, 'en').toLowerCase()}.`
      : `A notable developing report in ${getCatLabel(leadCluster.category, 'en').toLowerCase()} with direct relevance to ${leadCluster.province || 'Nepal'}.`;

  const leadStory = {
    id: leadCluster.lead.id,
    clusterId: leadCluster.id,
    headline: leadCluster.headline,
    category: leadCluster.category,
    catLabel: getCatLabel(leadCluster.category, lang),
    province: getProvLabel(leadCluster.province, lang),
    source: leadCluster.lead.source,
    timeAgo: leadCluster.lead.timeAgo || 'recent',
    url: leadCluster.lead.link || '#',
    citationNum: cite(leadCluster.lead),
    sourceCount: leadCluster.sourceCount,
    sources: leadCluster.sources,
    consensusText: isNe
      ? leadCluster.sourceCount > 1
        ? `${leadCluster.sourceCount} स्रोतबाट पुष्टि`
        : `प्रमुख स्रोत: ${leadCluster.lead.source}`
      : leadCluster.sourceCount > 1
        ? `Confirmed by ${leadCluster.sourceCount} outlets`
        : `Reported by ${leadCluster.lead.source}`,
    tone: detectTone(`${leadCluster.headline} ${leadCluster.lead.description || ''}`, lang),
    paragraphs: leadParagraphs,
    whyItMatters,
    imageUrl: extractImage(leadCluster.lead),
  };

  // Sector Desks — strictly unused clusters, 2 stories per sector, max 4 clean desks (2x2 grid!)
  const byCat = new Map();
  for (const cl of clusters) {
    if (usedClusterIds.has(cl.id)) continue;
    if (!byCat.has(cl.category)) byCat.set(cl.category, []);
    byCat.get(cl.category).push(cl);
  }

  const sectorBriefs = [...byCat.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 4)
    .map(([cat, cls]) => {
      const top = cls.slice(0, 2);
      const items = top.map((cl) => {
        const num = cite(cl.lead);
        const sent = splitCleanSentences(cl.lead.description)[0] || '';
        const excerpt = sent && jaccard(new Set(tokenizeTitle(sent)), new Set(tokenizeTitle(cl.headline))) < 0.7
          ? trimWords(sent, 130)
          : '';
        return {
          headline: cl.headline,
          excerpt,
          source: cl.lead.source,
          timeAgo: cl.lead.timeAgo || 'recent',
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

  // Regional Pulse — active Nepal provinces inside the language-pure pool
  const provMap = new Map();
  for (const a of pool) {
    const p = a.province || 'National';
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
      topHeadline: info.lead.title,
      source: info.lead.source,
      url: info.lead.link || '#',
      citationNum: cite(info.lead),
    }));

  // Key Numbers — strict valid digits + word-boundary context
  const keyNumbers = [];
  const seenNums = new Set();
  for (const a of pool) {
    const txt = `${a.title} ${a.description || ''}`;
    const found = txt.match(NUMBER_RE) || [];
    for (const raw of found) {
      const val = raw.replace(/\s+/g, ' ').trim();
      const key = val.toLowerCase();
      if (val.length < 4 || seenNums.has(key)) continue;
      seenNums.add(key);
      keyNumbers.push({
        value: val,
        context: trimWords(a.title, 80),
        source: a.source,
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
      dateFormatted: nowDate.toLocaleDateString(isNe ? 'ne-NP' : 'en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }),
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
  const lines = [
    `# ${article.headline}`,
    `*${article.meta.dateFormatted} · Nepal Civic Intelligence*`,
    '',
    `> ${article.deck}`,
    '',
  ];
  if (article.leadStory) {
    lines.push(`## ${isNe ? 'मुख्य समाचार' : 'Lead Story'}: ${article.leadStory.headline}`);
    lines.push(`*${article.leadStory.consensusText}*`, '');
    for (const p of article.leadStory.paragraphs) {
      lines.push(`${p.text} [${p.citationNums.join(', ')}]`, '');
    }
    if (article.leadStory.whyItMatters) {
      lines.push(`**${isNe ? 'यो किन महत्त्वपूर्ण छ:' : 'Why it matters:'}** ${article.leadStory.whyItMatters}`, '');
    }
  }
  if (article.takeaways.length) {
    lines.push(`## ${isNe ? 'संक्षिप्त मुख्य बुँदाहरू' : 'What Else Matters'}`);
    for (const t of article.takeaways) {
      lines.push(`- **${t.catLabel}:** ${t.text}${t.summary ? ` — ${t.summary}` : ''} [${t.citationNums.join(', ')}]`);
    }
    lines.push('');
  }
  if (article.sectorBriefs.length) {
    lines.push(`## ${isNe ? 'क्षेत्रगत डेस्क' : 'Sector Desks'}`);
    for (const sb of article.sectorBriefs) {
      lines.push(`### ${sb.label}`);
      for (const it of sb.items) {
        lines.push(`- **${it.headline}**${it.excerpt ? ` — ${it.excerpt}` : ''} [${it.citationNum}]`);
      }
      lines.push('');
    }
  }
  if (article.citations.length) {
    lines.push(`## ${isNe ? 'सन्दर्भ स्रोतहरू' : 'Sources Cited'}`);
    for (const c of article.citations) {
      lines.push(`${c.num}. [${c.title}](${c.url}) — *${c.source}*`);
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
