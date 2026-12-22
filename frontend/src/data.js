// ═══════════════════════════════════════════════════════════════
// Nepal Civic Intelligence Graph 3.0 — Data Layer
// 40+ news agencies + government feeds
// ═══════════════════════════════════════════════════════════════

// ── Feed Categories ──────────────────────────────────────────
// type: 'media' | 'govt' | 'intl' | 'dev'

// ── 4-Tier Nepal Media Ecosystem ─────────────────────────────
// tier 1: National TV | tier 2: Digital Portals
// tier 3: Regional stations | tier 4: Govt + Intl
import { RSS_FEEDS } from './config/feeds.js';
import { NEPAL_FM_STATIONS } from './config/radioStations.js';
export { RSS_FEEDS, NEPAL_FM_STATIONS };

export function isSourceVerified(sourceName) {
  if (!sourceName) return false;
  const feed = RSS_FEEDS.find(f => f.name.toLowerCase() === sourceName.toLowerCase());
  return feed ? !!feed.verified : false;
}


// ── Feed type display info ────────────────────────────────────


// ── Tier display info ──────────────────────────────────────────


// ── Category Colors (light theme) ────────────────────────────




import { PROVINCES, DIST_MAP, PLACE_TO_DISTRICT } from './config/geography.js';
export { PROVINCES };

// ── Sorted place keys (longest first for greedy matching) ──────
const PLACE_KEYS_SORTED = Object.keys(PLACE_TO_DISTRICT).sort((a, b) => b.length - a.length);

// ── Combined district→province lookup (district name + all places) ──
function districtToProvince(district) {
  return DIST_MAP[district] || null;
}

// ── Full District → Province map ──────────────────────────────


import { FEED_TYPES, TIER_META, CAT_COLORS, CAT_ICONS, KEYWORDS } from './config/constants.js';
import { localizeDistrict, localizeProvince } from './i18n/translator.js';
export { FEED_TYPES, TIER_META, CAT_COLORS, CAT_ICONS };

// ═══════════════════════════════════════════════════════════════
// LOCAL FALLBACK IMAGES
// ═══════════════════════════════════════════════════════════════

export const FALLBACK_IMAGES = {
  disaster: '/images/disaster-fallback.svg',
  health: '/images/health-fallback.svg',
  economy: '/images/economy-fallback.svg',
  politics: '/images/politics-fallback.svg',
  infrastructure: '/images/infrastructure-fallback.svg',
  sports: '/images/sports-fallback.svg',
  tourism: '/images/tourism-fallback.svg',
  environment: '/images/environment-fallback.svg',
  education: '/images/education-fallback.svg',
  law: '/images/law-fallback.svg',
  technology: '/images/technology-fallback.svg',
  international: '/images/international-fallback.svg',
};

// Fallback logic
export function fallbackImageUrl(article) {
  const cat = article?.category || 'politics';
  return FALLBACK_IMAGES[cat] || FALLBACK_IMAGES.politics || '/images/default-fallback.svg';
}

/**
 * resolveArticleImage — always returns { url, type }
 * type = 'rss' if from feed XML or crawler, 'editorial' if using curated Nepal category banner
 */
export function resolveArticleImage(article) {
  if (!article) {
    return { url: FALLBACK_IMAGES.politics, type: 'editorial' };
  }

  // Tier 1: Real image extracted from the RSS feed XML, og:image or crawler
  const rawUrl = article.imageUrl || article.image_url || article.og_image;
  if (rawUrl && _isValidImageUrl(rawUrl)) {
    return { url: rawUrl, type: 'rss' };
  }

  // Tier 2: Curated Nepal editorial category photography banner
  const cat = article.category || 'politics';
  const fallback = FALLBACK_IMAGES[cat] || FALLBACK_IMAGES.politics || '/images/default-fallback.svg';
  return { url: fallback, type: 'editorial' };
}

function _isValidImageUrl(url) {
  if (!url || typeof url !== 'string') return false;
  if (url.startsWith('data:')) return false;
  if (/1x1|pixel|spacer|tracking|blank/i.test(url)) return false;
  if (!url.startsWith('http://') && !url.startsWith('https://')) return false;
  return /\.(jpg|jpeg|png|webp|gif|svg)(\?|$)/i.test(url) ||
    url.includes('images.unsplash.com') ||
    url.includes('cdn.') ||
    url.includes('/photo') ||
    url.includes('img.') ||
    url.includes('media.') ||
    url.includes('upload') ||
    url.includes('wp-content') ||
    url.includes('ytimg.com');
}


// ── Pre-compiled regex matchers (word-boundary, case-insensitive) ──
function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function makeWordRegex(phrase) {
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(phrase)}(?![\\p{L}\\p{N}])`, 'iu');
}

const KEYWORD_REGEXES = Object.fromEntries(
  Object.entries(KEYWORDS).map(([cat, kws]) => [cat, kws.map(makeWordRegex)])
);

const PLACE_REGEXES = PLACE_KEYS_SORTED.map((place) => ({
  place,
  re: makeWordRegex(place),
}));

const DISTRICT_REGEXES = Object.entries(DIST_MAP).map(([district, province]) => ({
  district,
  province,
  re: makeWordRegex(district),
}));

function stableHashId(feedId, seed) {
  let h = 0x811c9dc5;
  const s = String(seed || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${feedId}-${(h >>> 0).toString(36)}`;
}

function decodeEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : ' ';
    });
}

// ── Classification & geo-tagging ─────────────────────────────

export function classify(text) {
  const t = String(text || '');
  let best = 'politics', max = 0;
  for (const [cat, regexes] of Object.entries(KEYWORD_REGEXES)) {
    let hits = 0;
    for (const re of regexes) {
      if (re.test(t)) hits++;
    }
    if (hits > max) { max = hits; best = cat; }
  }
  return best;
}

/**
 * geoTag — extracts the STORY location (not the publisher address)
 *
 * Strategy (in priority order):
 *  1. Scan title first, then description, for 400+ place names using
 *     longest-match-first word-boundary regexes to avoid false positives.
 *  2. Scan for the 77 district names directly.
 *  3. Province-level signal words as a last resort.
 *  4. Default to Kathmandu / Bagmati.
 *
 * @param {string} title - Article headline
 * @param {string} [desc=''] - Article description / summary
 */
export function geoTag(title, desc = '') {
  const titleStr = String(title || '');
  const descStr = String(desc || '');
  const combinedL = `${titleStr} ${descStr}`.toLowerCase();

  // ── Pass 1: named place lookup (title prioritized, longest first) ─
  for (const { place, re } of PLACE_REGEXES) {
    if (re.test(titleStr)) {
      const district = PLACE_TO_DISTRICT[place];
      const province = districtToProvince(district);
      if (district && province) return { district, province };
    }
  }
  for (const { place, re } of PLACE_REGEXES) {
    if (re.test(descStr)) {
      const district = PLACE_TO_DISTRICT[place];
      const province = districtToProvince(district);
      if (district && province) return { district, province };
    }
  }

  // ── Pass 2: direct district name scan ───────────────────────────
  for (const { district, province, re } of DISTRICT_REGEXES) {
    if (re.test(titleStr) || re.test(descStr)) {
      return { district, province };
    }
  }

  // ── Pass 3: province-level signal words ─────────────────────────
  if (combinedL.includes('koshi') || combinedL.includes('province 1') || combinedL.includes('province no. 1'))
    return { district: 'Morang', province: 'Province No. 1' };
  if (combinedL.includes('madhesh') || combinedL.includes('terai plains') || combinedL.includes('madhesi'))
    return { district: 'Dhanusha', province: 'Madhesh' };
  if (combinedL.includes('lumbini province') || combinedL.includes('province 5') || combinedL.includes('province no. 5'))
    return { district: 'Rupandehi', province: 'Lumbini' };
  if (combinedL.includes('gandaki') || combinedL.includes('province 4') || combinedL.includes('province no. 4'))
    return { district: 'Kaski', province: 'Gandaki' };
  if (combinedL.includes('karnali') || combinedL.includes('province 6') || combinedL.includes('province no. 6'))
    return { district: 'Surkhet', province: 'Karnali' };
  if (combinedL.includes('sudurpashchim') || combinedL.includes('far-west') || combinedL.includes('far west') || combinedL.includes('province 7'))
    return { district: 'Kailali', province: 'Sudurpashchim' };
  if (combinedL.includes('bagmati') || combinedL.includes('province 3') || combinedL.includes('province no. 3'))
    return { district: 'Kathmandu', province: 'Bagmati' };

  // ── Pass 4: default (national/unspecified) ───────────────────────
  return { district: 'Kathmandu', province: 'Bagmati' };
}

export function timeAgo(dateStr) {
  if (!dateStr) return 'recently';
  try {
    const timestamp = new Date(dateStr).getTime();
    if (Number.isNaN(timestamp)) return 'recently';
    const mins = Math.floor((Date.now() - timestamp) / 60000);
    if (mins < 0)    return 'just now';
    if (mins < 1)    return 'just now';
    if (mins < 60)   return `${mins}m ago`;
    if (mins < 1440) return `${Math.floor(mins/60)}h ago`;
    return `${Math.floor(mins/1440)}d ago`;
  } catch { return 'recently'; }
}

/** Heuristic: article likely describes a state / executive / policy action. */
const GOV_DECISION_SIGNALS = [
  'cabinet', 'ministry', 'minister', 'ordinance', 'budget', 'fiscal', 'policy', 'parliament',
  'bill', 'constitution', 'government', 'nepal government', 'public procurement', 'circular',
  'directive', 'amendment', 'subsidy', 'relief package', 'prime minister', 'local government',
  'federal', 'commission', 'regulation', 'tax ', 'vat ', 'mof ', 'mohp ', 'ppmo',
  'nepal rastra', 'tender', 'gorkhapatra', 'rss national',
];

export function isLikelyGovDecisionArticle(article) {
  if (article.feedType === 'govt') return true;
  const t = `${article.title || ''} ${article.description || ''}`.toLowerCase();
  return GOV_DECISION_SIGNALS.some((k) => t.includes(k.trim()));
}

const IMPACT_POSITIVE_HINTS = [
  'relief', 'subsidy', 'grant', 'scholarship', 'expansion', 'coverage extension', 'free treatment',
  'waiver', 'pension', 'employment', 'job creation', 'salary increase', 'minimum wage', 'allowance',
  'easier access', 'digital service', 'compensation', 'aid package', 'health insurance',
  'road opening', 'electrification', 'drinking water supply', 'social security', 'student quota',
];

const IMPACT_NEGATIVE_HINTS = [
  'tax hike', 'price hike', 'shortage', 'blackout', 'load shedding', 'budget cut', 'layoff',
  'corruption', 'bribery scandal', 'penalty', 'crackdown', 'restrict access', 'scrapped',
  'rolled back', 'delayed project', 'surge in price', 'inflation', 'protest against',
  'strike against', 'citizens protest', 'unpopular', 'burden on',
];

export function scorePublicImpact(text, lang = 'en') {
  const t = (text || '').toLowerCase();
  let posHits = 0, negHits = 0;
  for (const k of IMPACT_POSITIVE_HINTS) { if (t.includes(k)) posHits++; }
  for (const k of IMPACT_NEGATIVE_HINTS) { if (t.includes(k)) negHits++; }
  const net = posHits - negHits;
  let impact;
  if (posHits === 0 && negHits === 0) impact = 'unclear';
  else if (net >= 2) impact = 'positive';
  else if (net <= -2) impact = 'negative';
  else impact = 'mixed';

  const effectLines = lang === 'ne' ? {
    positive: 'प्रस्तुत शब्दावलीले घरपरिवार, श्रमिक वा सार्वजनिक सेवामा सकारात्मक लाभ पुग्ने संकेत गर्दछ — यकिन विवरणका लागि मूल सूचना हेर्नुहोस्।',
    negative: 'रिपोर्टले लागत वृद्धि, अभाव, अवरोध वा जनअसन्तुष्टिमा जोड दिएको छ — निष्कर्ष निकाल्नुअघि आधिकारिक पाठ र स्थानीय प्रभाव जाँच्नुहोस्।',
    mixed:    'समाचारमा सन्तुलन र मिश्रित असर देखिन्छ (जस्तै सुधारले एक वर्गलाई फाइदा पुर्‍याउँदा अर्कोलाई दबाब पर्न सक्छ); स्थान र क्षेत्रअनुसार प्रभाव फरक हुन्छ।',
    unclear:  'यो अंशबाट नीतिगत प्रभाव स्वतः वर्गीकरण गर्न पर्याप्त संकेत उपलब्ध छैन; विस्तृत विवरणका लागि मूल नीति वा परिपत्र पढ्नुहोस्।',
  } : {
    positive: 'Framing and wording often signal benefits for households, workers, or public services — confirm numbers and eligibility in the full notice.',
    negative: 'Reporting emphasises costs, scarcity, constraints, or discontent — check official texts and local impacts before concluding.',
    mixed:    'Trade-offs are visible (e.g. reform helping some groups while straining others); effects vary by place, sector, and income.',
    unclear:  'The excerpt does not contain enough cues to classify impact automatically; read the policy or circular for specifics.',
  };

  return { impact, posHits, negHits, net, effectLine: effectLines[impact] };
}

export function parseRSS(xml, feed) {
  const results = [];
  try {
    const doc = new DOMParser().parseFromString(xml, 'text/xml');
    const items = doc.querySelectorAll('item, entry');

    items.forEach((item, i) => {
      if (i >= 15) return;

      let title = (
        item.querySelector('title')?.textContent ||
        item.querySelector('title')?.innerHTML || ''
      ).trim().replace(/<!\[CDATA\[|\]\]>/g, '');

      const link = (
        item.querySelector('link')?.getAttribute('href') ||
        item.querySelector('link')?.textContent ||
        item.querySelector('origLink')?.textContent || ''
      ).trim();

      const rawDesc = (
        item.querySelector('description')?.textContent ||
        item.querySelector('summary')?.textContent ||
        item.querySelector('content')?.textContent || ''
      );

      // ── Ultra-aggressive image extraction (10 strategies) ────
      let imageUrl = null;

      // 1: <media:content url="..." medium="image">
      const mediaContents = item.getElementsByTagNameNS('*', 'content');
      for (let m = 0; m < mediaContents.length; m++) {
        const u = mediaContents[m].getAttribute('url');
        const medium = mediaContents[m].getAttribute('medium');
        if (u && (medium === 'image' || /\.(jpg|jpeg|png|webp|gif)/i.test(u))) {
          imageUrl = u; break;
        }
      }
      // 2: <media:thumbnail>
      if (!imageUrl) {
        const thumbEl = item.getElementsByTagNameNS('*', 'thumbnail')[0];
        if (thumbEl) imageUrl = thumbEl.getAttribute('url') || thumbEl.getAttribute('src');
      }
      // 3: <enclosure type="image/*">
      if (!imageUrl) {
        const enc = item.querySelector('enclosure[type^="image"]') || item.querySelector('enclosure[url]');
        if (enc) { const u = enc.getAttribute('url'); if (u && /\.(jpg|jpeg|png|webp)/i.test(u)) imageUrl = u; }
      }
      // 4: <content:encoded> HTML
      if (!imageUrl) {
        const encoded = item.getElementsByTagNameNS('*', 'encoded')[0];
        if (encoded) {
          const html = encoded.textContent || encoded.innerHTML || '';
          const m1 = html.match(/<img[^>]+(?:data-src|src)=["']([^"']+)["']/i);
          if (m1) imageUrl = m1[1];
        }
      }
      // 5: <img> in description CDATA
      if (!imageUrl) {
        const m2 = rawDesc.match(/<img[^>]+(?:data-src|src)=["']([^"'> ]+)["']/i);
        if (m2) imageUrl = m2[1];
      }
      // 6: og:image inside item
      if (!imageUrl) {
        const ogImg = item.querySelector('[property="og:image"], [name="twitter:image"]');
        if (ogImg) imageUrl = ogImg.getAttribute('content');
      }
      // 7: <itunes:image>
      if (!imageUrl) {
        const itunes = item.getElementsByTagNameNS('*', 'image')[0];
        if (itunes) imageUrl = itunes.getAttribute('href') || itunes.getAttribute('url');
      }
      // 8: raw image URL in description
      if (!imageUrl) {
        const urlMatch = rawDesc.match(/https?:\/\/[^\s"'<>]+\.(jpg|jpeg|png|webp|gif)(\?[^\s"'<>]*)?/i);
        if (urlMatch) imageUrl = urlMatch[0];
      }
      // 9: <source url="...">
      if (!imageUrl) {
        const src = item.querySelector('source');
        if (src) { const u = src.getAttribute('url'); if (u && /\.(jpg|jpeg|png|webp)/i.test(u)) imageUrl = u; }
      }
      // 10: YouTube thumbnail
      if (!imageUrl) {
        const ytMatch = rawDesc.match(/youtube\.com\/watch\?v=([a-zA-Z0-9_-]{11})/);
        if (ytMatch) imageUrl = `https://img.youtube.com/vi/${ytMatch[1]}/hqdefault.jpg`;
      }

      // Normalize protocol-relative image URLs & reject tracking pixels
      if (imageUrl && imageUrl.startsWith('//')) {
        imageUrl = `https:${imageUrl}`;
      }
      if (imageUrl && (imageUrl.startsWith('data:') || /pixel|tracking/i.test(imageUrl))) {
        imageUrl = null;
      }

      let desc = decodeEntities(rawDesc.replace(/<[^>]*>/g, ''))
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 300);

      const dcDateEl = item.getElementsByTagNameNS('*', 'date')[0];
      const pub =
        item.querySelector('pubDate')?.textContent?.trim() ||
        item.querySelector('published')?.textContent?.trim() ||
        item.querySelector('updated')?.textContent?.trim() ||
        dcDateEl?.textContent?.trim() || '';

      if (!title || title.length < 5) return;

      const combined = title + ' ' + desc;
      const cat = classify(combined);
      const geo = geoTag(title, desc);
      const forcedProvince = feed?.forceProvince;
      const forcedDistrict = feed?.forceDistrict;

      let date = '';
      try {
        const pd = new Date(pub);
        date = Number.isNaN(pd.getTime()) ? new Date().toISOString() : pd.toISOString();
      } catch {
        date = new Date().toISOString();
      }

      results.push({
        id: stableHashId(feed.id, link || title),
        title,
        link,
        description: desc,
        category: cat,
        district: forcedDistrict || geo.district,
        province: forcedProvince || geo.province,
        date,
        timeAgo: timeAgo(date),
        source: feed.name,
        feedType: feed.type || 'media',
        imageUrl: imageUrl || null,
        hasRealImage: !!imageUrl,
      });
    });
  } catch(e) {
    console.warn(`[${feed.name}] parse error:`, e.message);
  }
  return results;
}



// Note: isSourceVerified is defined once above (uses RSS_FEEDS lookup).

export function articleLocation(article, lang = 'en') {
  if (lang === 'ne') {
    const dist = article?.districtLabel || localizeDistrict(article?.district, 'ne');
    const prov = article?.provinceLabel || (article?.province ? localizeProvince(article.province, 'ne') : '');
    const parts = [dist, prov].filter(Boolean);
    return parts.length ? parts.join(', ') : 'नेपाल (अनुमानित)';
  }
  const parts = [article?.district, article?.province].filter(Boolean);
  return parts.length ? parts.join(', ') : 'Nepal (inferred)';
}
