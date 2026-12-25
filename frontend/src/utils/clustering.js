// ═══════════════════════════════════════════════════════════════
// Shared Story Clustering Engine (pure ESM, zero dependencies)
// Used by Front Page Feed, Analytics Stories, Newsroom Brief,
// and Explorer Emerging Cases.
// ═══════════════════════════════════════════════════════════════

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'but', 'with', 'from', 'that', 'this', 'are', 'was',
  'were', 'has', 'have', 'had', 'been', 'will', 'would', 'can', 'could',
  'may', 'must', 'shall', 'should', 'over', 'after', 'where', 'when', 'who',
  'what', 'how', 'new', 'says', 'said', 'also', 'nepal', 'nepali', 'report',
  'news', 'update', 'latest', 'today', 'daily', 'weekly', 'monday', 'tuesday',
  'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'about', 'into',
  'than', 'then', 'not', 'amid', 'more', 'its', 'his', 'her', 'their', 'our',
  'govt', 'government', 'official', 'officials', 'million', 'billion', 'percent',
  'year', 'years', 'month', 'months', 'week', 'time', 'against', 'between',
  'during', 'under', 'before', 'calls', 'urges', 'asks', 'plan', 'plans',
  'seeks', 'seek', 'extended', 'extend', 'disrupts', 'catches', 'first', 'second',
  'third', 'fourth', 'fifth', 'sixth', 'ninth', 'again', 'back', 'four', 'five',
  'days', 'day', 'within', 'hours', 'take', 'takes', 'taken', 'sworn', 'being',
  'show', 'shows', 'gets', 'make', 'makes', 'made', 'set', 'sets', 'held',
  'र', 'वा', 'तर', 'मा', 'को', 'का', 'की', 'ले', 'बाट', 'द्वारा', 'हुन्', 'लिए',
  'छ', 'छन्', 'थियो', 'भने', 'तथा', 'पनि', 'गर्न', 'गरेको', 'गर्ने', 'भएको', 'हुने', 'रहेको', 'भन्दा',
  'सरकार', 'लागि', 'अनुसार', 'गरिने', 'भए', 'नेपाल', 'भएका', 'गरे', 'हुनेछ', 'गर्दै', 'माग', 'दिनभित्र',
  'पद', 'पूरा', 'सुरु', 'बन्द', 'नयाँ', 'लामो', 'अर्ब', 'करोड', 'लाख', 'आज', 'हिजो', 'भोलि',
]);

// Strip common Nepali postpositional suffixes so root keywords match across inflections
// (e.g., "यादवले" -> "यादव", "केसीको" -> "केसी", "चिकित्सकहरूको" -> "चिकित्सक").
const NE_SUFFIX_RE = /(?:हरूको|हरूलाई|हरूले|हरुका|हरूको|हरू|हरु|बाट|द्वारा|सँग|संग|भित्र|को|का|की|ले|मा|लाई)$/;

export function stemKeyword(word) {
  const w = String(word || '').trim();
  if (!/[\u0900-\u097f]/.test(w)) return w;
  const stripped = w.replace(NE_SUFFIX_RE, '');
  return stripped.length >= 2 ? stripped : w;
}

export function tokenizeTitle(text) {
  if (!text) return [];
  return String(text)
    .toLowerCase()
    .replace(/\s*[-–|]\s*[^-–|]{2,40}$/, '')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map((w) => stemKeyword(w))
    .filter((w) => {
      if (!w || STOP_WORDS.has(w)) return false;
      // Ignore pure numbers/digits
      if (/^[\d०-९]+$/.test(w)) return false;
      // Devanagari root words can be 2+ chars (e.g., केसी, रास्वपा); Latin 3+
      return /[\u0900-\u097f]/.test(w) ? w.length >= 2 : w.length > 2;
    });
}

export function jaccard(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let intersection = 0;
  for (const t of setA) {
    if (setB.has(t)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export function isDevanagari(text) {
  return /[\u0900-\u097f]/.test(String(text || ''));
}

export function clusterArticles(articles, { threshold = 0.32, maxItems = 400 } = {}) {
  const list = Array.isArray(articles) ? articles.slice(0, maxItems) : [];
  if (list.length === 0) return [];

  const now = Date.now();
  const indexed = list.map((a) => {
    const tokens = tokenizeTitle(a.title);
    const ms = new Date(a.date || 0).getTime();
    return {
      article: a,
      tokenSet: new Set(tokens),
      tokens,
      ms: Number.isFinite(ms) ? ms : 0,
    };
  });

  const visited = new Uint8Array(indexed.length);
  const clusters = [];

  for (let i = 0; i < indexed.length; i++) {
    if (visited[i]) continue;
    visited[i] = 1;
    const group = [indexed[i]];

    for (let j = i + 1; j < indexed.length; j++) {
      if (visited[j]) continue;
      if (indexed[i].article.category && indexed[j].article.category &&
          indexed[i].article.category !== indexed[j].article.category) {
        continue;
      }
      if (isDevanagari(indexed[i].article.title) !== isDevanagari(indexed[j].article.title)) {
        continue;
      }
      let sharedCount = 0;
      for (const tok of indexed[i].tokenSet) {
        if (indexed[j].tokenSet.has(tok)) sharedCount += 1;
      }
      if (sharedCount >= 2 && jaccard(indexed[i].tokenSet, indexed[j].tokenSet) >= threshold) {
        visited[j] = 1;
        group.push(indexed[j]);
      }
    }

    // Sort newest -> oldest
    group.sort((a, b) => b.ms - a.ms);
    const rawArticles = group.map((g) => g.article);

    // Pick lead: prefer newest item with a real image, else newest overall
    const lead = rawArticles.find((a) => a.hasRealImage || a.og_image || a.image_url) || rawArticles[0];

    // Headline: highest overlap with most frequent tokens in cluster
    const freq = {};
    for (const item of group) {
      for (const tok of item.tokenSet) {
        freq[tok] = (freq[tok] || 0) + 1;
      }
    }
    const topTokens = Object.entries(freq)
      .filter(([, c]) => c >= Math.min(2, group.length))
      .sort((a, b) => (b[1] - a[1]) || (b[0].length - a[0].length))
      .slice(0, 5)
      .map(([w]) => w);

    let headline = lead.title || '';
    if (group.length > 1 && topTokens.length > 0) {
      let bestOverlap = -1;
      for (const item of group) {
        const overlap = topTokens.filter((t) => item.tokenSet.has(t)).length;
        if (overlap > bestOverlap) {
          bestOverlap = overlap;
          headline = item.article.title || headline;
        }
      }
    }

    const sources = [...new Set(rawArticles.map((a) => a.source).filter(Boolean))];
    const catCount = {};
    const provCount = {};
    for (const a of rawArticles) {
      const cat = a.category || 'politics';
      const prov = a.province || 'National';
      catCount[cat] = (catCount[cat] || 0) + 1;
      provCount[prov] = (provCount[prov] || 0) + 1;
    }

    const category = Object.entries(catCount).sort((a, b) => b[1] - a[1])[0]?.[0] || 'politics';
    const province = Object.entries(provCount).sort((a, b) => b[1] - a[1])[0]?.[0] || 'National';
    const latestMs = group[0].ms;
    const earliestMs = group[group.length - 1].ms;
    const spanMs = latestMs > 0 && earliestMs > 0 ? Math.max(0, latestMs - earliestMs) : 0;
    const ageHours = latestMs > 0 ? Math.max(0, (now - latestMs) / 3_600_000) : 999;
    const status = ageHours < 12 ? 'developing' : ageHours < 48 ? 'maturing' : 'archived';
    const topicKeywords = topTokens.length > 0
      ? topTokens.slice(0, 4)
      : [...group[0].tokenSet].slice(0, 4);

    const URGENT_RE = /(earthquake|flood|landslide|killed|death|dead|fire|blast|explosion|avalanche|emergency|collapse|crash|भूकम्प|बाढी|पहिरो|मृत्यु)/iu;
    const recencyBonus = ageHours < 3 ? 4 : ageHours < 12 ? 3 : ageHours < 24 ? 2 : ageHours < 72 ? 1 : 0;
    const urgencyBonus = URGENT_RE.test(headline) ? 2 : 0;
    const verifiedBonus = rawArticles.some((a) => a.feedType === 'govt' || a.feedType === 'tv') ? 1 : 0;
    const score = sources.length * 3 + recencyBonus + urgencyBonus + verifiedBonus;

    clusters.push({
      id: `cl-${lead.id || i}`,
      headline,
      lead,
      articles: rawArticles,
      sources,
      sourceCount: sources.length,
      category,
      province,
      district: lead.district || '',
      latestMs,
      earliestMs,
      latestDate: new Date(latestMs || now),
      earliestDate: new Date(earliestMs || now),
      topicKeywords,
      ageDays: spanMs / 86_400_000,
      ageHours,
      status,
      score,
    });
  }

  return clusters.sort((a, b) => b.score - a.score || b.latestMs - a.latestMs);
}

export function buildArticleClusterLookup(clusters = []) {
  const map = new Map();
  for (const c of clusters) {
    for (const a of c.articles) {
      if (a?.id) {
        map.set(a.id, {
          clusterId: c.id,
          sourceCount: c.sourceCount,
          sources: c.sources,
          score: c.score,
        });
      }
    }
  }
  return map;
}
