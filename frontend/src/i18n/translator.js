// ═══════════════════════════════════════════════════════════════
// Client-Side Article & Dynamic Text Localization Engine
// Guarantees ZERO leftover [A-Za-z] text in pure Nepali ('ne') mode
// ═══════════════════════════════════════════════════════════════

import {
  CAT_LABELS_EN,
  CAT_LABELS_NE,
  DISTRICT_LABELS_NE,
  PROVINCE_LABELS_NE,
  PROVINCE_SHORT_NE,
  SOURCE_INITIALS_NE,
  SOURCE_LABELS_NE,
  AGENCIES_NE,
} from './dictionaries.js';
import { formatTimeAgo, toDevanagariDigits } from './formatters.js';

export function hasLatin(text) {
  return /[A-Za-z]/.test(String(text || ''));
}

// Ordered longest-first civic phrase dictionary for readable EN -> NE fallback
const CIVIC_PHRASES_NE = [
  ['supreme court of nepal', 'नेपालको सर्वोच्च अदालत'],
  ['supreme court', 'सर्वोच्च अदालत'],
  ['high court', 'उच्च अदालत'],
  ['special court', 'विशेष अदालत'],
  ['district court', 'जिल्ला अदालत'],
  ['house of representatives', 'प्रतिनिधि सभा'],
  ['national assembly', 'राष्ट्रिय सभा'],
  ['prime minister', 'प्रधानमन्त्री'],
  ['deputy prime minister', 'उपप्रधानमन्त्री'],
  ['home minister', 'गृहमन्त्री'],
  ['finance minister', 'अर्थमन्त्री'],
  ['foreign minister', 'परराष्ट्र मन्त्री'],
  ['health minister', 'स्वास्थ्य मन्त्री'],
  ['ministry of finance', 'अर्थ मन्त्रालय'],
  ['ministry of foreign affairs', 'परराष्ट्र मन्त्रालय'],
  ['ministry of health', 'स्वास्थ्य मन्त्रालय'],
  ['home ministry', 'गृह मन्त्रालय'],
  ['nepal rastra bank', 'नेपाल राष्ट्र बैंक'],
  ['election commission', 'निर्वाचन आयोग'],
  ['nepal police', 'नेपाल प्रहरी'],
  ['nepal army', 'नेपाली सेना'],
  ['armed police force', 'सशस्त्र प्रहरी बल'],
  ['tribhuvan international airport', 'त्रिभुवन अन्तर्राष्ट्रिय विमानस्थल'],
  ['kathmandu valley', 'काठमाडौँ उपत्यका'],
  ['kathmandu post', 'काठमाडौँ पोस्ट'],
  ['online khabar', 'अनलाइन खबर'],
  ['world bank', 'विश्व बैंक'],
  ['united nations', 'संयुक्त राष्ट्रसंघ'],
  ['asian development bank', 'एसियाली विकास बैंक'],
  ['international airport', 'अन्तर्राष्ट्रिय विमानस्थल'],
  ['hydropower project', 'जलविद्युत आयोजना'],
  ['hydropower plant', 'जलविद्युत केन्द्र'],
  ['gold smuggling', 'सुन तस्करी'],
  ['cooperative fraud', 'सहकारी ठगी'],
  ['anti-corruption', 'भ्रष्टाचार नियन्त्रण'],
  ['corruption', 'भ्रष्टाचार'],
  ['earthquake', 'भूकम्प'],
  ['landslide', 'पहिरो'],
  ['flood', 'बाढी'],
  ['monsoon', 'मनसुन'],
  ['disaster', 'विपद्'],
  ['emergency', 'आकस्मिक'],
  ['rescue', 'उद्धार'],
  ['relief', 'राहत'],
  ['government', 'सरकार'],
  ['parliament', 'संसद'],
  ['cabinet', 'मन्त्रिपरिषद्'],
  ['ministry', 'मन्त्रालय'],
  ['minister', 'मन्त्री'],
  ['election', 'निर्वाचन'],
  ['budget', 'बजेट'],
  ['economy', 'अर्थतन्त्र'],
  ['economic', 'आर्थिक'],
  ['inflation', 'मुद्रास्फीति'],
  ['remittance', 'विप्रेषण'],
  ['investment', 'लगानी'],
  ['hydropower', 'जलविद्युत'],
  ['electricity', 'विद्युत'],
  ['energy', 'ऊर्जा'],
  ['infrastructure', 'पूर्वाधार'],
  ['highway', 'राजमार्ग'],
  ['bridge', 'पुल'],
  ['airport', 'विमानस्थल'],
  ['project', 'परियोजना'],
  ['development', 'विकास'],
  ['health', 'स्वास्थ्य'],
  ['hospital', 'अस्पताल'],
  ['vaccine', 'खोप'],
  ['education', 'शिक्षा'],
  ['university', 'विश्वविद्यालय'],
  ['school', 'विद्यालय'],
  ['student', 'विद्यार्थी'],
  ['tourism', 'पर्यटन'],
  ['tourist', 'पर्यटक'],
  ['environment', 'वातावरण'],
  ['climate', 'जलवायु'],
  ['pollution', 'प्रदूषण'],
  ['technology', 'प्रविधि'],
  ['digital', 'डिजिटल'],
  ['internet', 'इन्टरनेट'],
  ['police', 'प्रहरी'],
  ['arrested', 'पक्राउ'],
  ['arrest', 'पक्राउ'],
  ['investigation', 'अनुसन्धान'],
  ['protest', 'विरोध प्रदर्शन'],
  ['strike', 'हडताल'],
  ['agreement', 'सम्झौता'],
  ['approved', 'स्वीकृत'],
  ['launched', 'सुरुवात'],
  ['completed', 'सम्पन्न'],
  ['ongoing', 'जारी'],
  ['report', 'प्रतिवेदन'],
  ['reports', 'प्रतिवेदनहरू'],
  ['article', 'लेख'],
  ['articles', 'लेखहरू'],
  ['news', 'समाचार'],
  ['update', 'अद्यावधिक'],
  ['updates', 'अद्यावधिकहरू'],
  ['nepal', 'नेपाल'],
  ['nepali', 'नेपाली'],
  ['kathmandu', 'काठमाडौँ'],
  ['pokhara', 'पोखरा'],
  ['lalitpur', 'ललितपुर'],
  ['bhaktapur', 'भक्तपुर'],
  ['biratnagar', 'विराटनगर'],
  ['janakpur', 'जनकपुर'],
  ['birgunj', 'वीरगन्ज'],
  ['chitwan', 'चितवन'],
  ['butwal', 'बुटवल'],
  ['nepalgunj', 'नेपालगन्ज'],
  ['dhangadhi', 'धनगढी'],
  ['surkhet', 'सुर्खेत'],
  ['hetauda', 'हेटौँडा'],
  ['india', 'भारत'],
  ['china', 'चीन'],
  ['billion', 'अर्ब'],
  ['million', 'दश लाख'],
  ['crore', 'करोड'],
  ['lakh', 'लाख'],
  ['thousand', 'हजार'],
  ['percent', 'प्रतिशत'],
  ['province', 'प्रदेश'],
  ['district', 'जिल्ला'],
  ['federal', 'संघीय'],
  ['national', 'राष्ट्रिय'],
  ['international', 'अन्तर्राष्ट्रिय'],
  ['local', 'स्थानीय'],
  ['public', 'सार्वजनिक'],
  ['people', 'नागरिक'],
  ['citizens', 'नागरिकहरू'],
  ['committee', 'समिति'],
  ['commission', 'आयोग'],
  ['bank', 'बैंक'],
  ['road', 'सडक'],
  ['water', 'पानी'],
  ['supply', 'आपूर्ति'],
  ['security', 'सुरक्षा'],
  ['border', 'सीमा'],
  ['court', 'अदालत'],
  ['verdict', 'फैसला'],
  ['law', 'कानुन'],
  ['policy', 'नीति'],
  ['reform', 'सुधार'],
  ['cricket', 'क्रिकेट'],
  ['football', 'फुटबल'],
  ['sports', 'खेलकुद'],
  ['match', 'खेल'],
  ['killed', 'मृत्यु'],
  ['injured', 'घाइते'],
  ['missing', 'बेपत्ता'],
  ['against', 'विरुद्ध'],
  ['between', 'बीच'],
  ['across', 'भर'],
  ['under', 'अन्तर्गत'],
  ['after', 'पछि'],
  ['before', 'अघि'],
  ['during', 'दौरान'],
  ['today', 'आज'],
  ['yesterday', 'हिजो'],
  ['tomorrow', 'भोलि'],
  ['year', 'वर्ष'],
  ['years', 'वर्ष'],
  ['month', 'महिना'],
  ['months', 'महिना'],
  ['day', 'दिन'],
  ['days', 'दिन'],
  ['hour', 'घण्टा'],
  ['hours', 'घण्टा'],
  ['and', 'र'],
  ['for', 'को लागि'],
  ['with', 'सहित'],
  ['from', 'बाट'],
  ['in', 'मा'],
  ['on', 'मा'],
  ['at', 'मा'],
  ['to', 'मा'],
  ['of', 'को'],
  ['by', 'द्वारा'],
  ['the', ''],
  ['a', ''],
  ['an', ''],
  ['is', 'छ'],
  ['are', 'छन्'],
  ['was', 'थियो'],
  ['were', 'थिए'],
  ['has', 'छ'],
  ['have', 'छन्'],
  ['will', 'हुनेछ'],
  ['new', 'नयाँ'],
  ['major', 'प्रमुख'],
  ['key', 'मुख्य'],
  ['official', 'आधिकारिक'],
  ['officials', 'अधिकारीहरू'],
  ['authority', 'प्राधिकरण'],
  ['authorities', 'निकायहरू'],
  ['usd', 'अमेरिकी डलर'],
  ['npr', 'नेपाली रुपैयाँ'],
  ['rs', 'रु.'],
  ['km', 'कि.मि.'],
  ['mw', 'मेगावाट'],
  ['kg', 'के.जी.'],
];

const PHRASE_REGEXES = CIVIC_PHRASES_NE.map(([en, ne]) => ({
  re: new RegExp(`(?<![A-Za-z])${en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z])`, 'gi'),
  ne,
}));

const ACRONYM_DEVANAGARI = {
  ciaa: 'अख्तियार',
  cib: 'सीआईबी',
  dri: 'राजस्व अनुसन्धान',
  nrb: 'नेपाल राष्ट्र बैंक',
  nea: 'विद्युत प्राधिकरण',
  fncci: 'महासंघ',
  who: 'डब्लुएचओ',
  un: 'संयुक्त राष्ट्रसंघ',
  undp: 'युएनडीपी',
  npc: 'राष्ट्रिय योजना आयोग',
  pmo: 'प्रधानमन्त्री कार्यालय',
  mof: 'अर्थ मन्त्रालय',
  mofa: 'परराष्ट्र मन्त्रालय',
  mohp: 'स्वास्थ्य मन्त्रालय',
  mocit: 'सञ्चार मन्त्रालय',
  mopit: 'भौतिक पूर्वाधार मन्त्रालय',
  caan: 'उड्डयन प्राधिकरण',
  dor: 'सडक विभाग',
  doi: 'सिँचाइ विभाग',
  ppmo: 'पीपीएमओ',
  dhm: 'मौसम विभाग',
  ndrrma: 'विपद् प्राधिकरण',
  bbc: 'बीबीसी',
  ntv: 'एनटीभी',
  rss: 'रासस',
  tia: 'विमानस्थल',
  gdp: 'जीडीपी',
  vat: 'भ्याट',
  ict: 'आइसिटी',
  ai: 'एआई',
  ev: 'विद्युतीय सवारी',
  mw: 'मेगावाट',
  mld: 'एमएलडी',
  tbd: 'तय हुन बाँकी',
  na: 'लागु नहुने',
};

// Phonetic Latin -> Devanagari fallback so zero [A-Za-z] remains
const MULTI_CONS = [
  ['ksh', 'क्ष'], ['gya', 'ज्ञ'], ['chh', 'छ'], ['sh', 'श'], ['th', 'थ'],
  ['dh', 'ध'], ['bh', 'भ'], ['ph', 'फ'], ['gh', 'घ'], ['kh', 'ख'],
  ['jh', 'झ'], ['ch', 'च'], ['ng', 'ङ'], ['ny', 'ञ'], ['tr', 'त्र'],
];

const SINGLE_CONS = {
  b: 'ब', c: 'क', d: 'द', f: 'फ', g: 'ग', h: 'ह', j: 'ज', k: 'क', l: 'ल',
  m: 'म', n: 'न', p: 'प', q: 'क', r: 'र', s: 'स', t: 'त', v: 'भ', w: 'व',
  x: 'क्स', y: 'य', z: 'ज',
};

const VOWEL_INDEP = {
  aa: 'आ', ai: 'ऐ', au: 'औ', ee: 'ई', oo: 'ऊ', ou: 'औ',
  a: 'अ', e: 'ए', i: 'इ', o: 'ओ', u: 'उ',
};

const VOWEL_MATRA = {
  aa: 'ा', ai: 'ै', au: 'ौ', ee: 'ी', oo: 'ू', ou: 'ौ',
  a: '', e: 'े', i: 'ि', o: 'ो', u: 'ु',
};

function transliterateToken(word) {
  const lower = word.toLowerCase();
  if (ACRONYM_DEVANAGARI[lower]) return ACRONYM_DEVANAGARI[lower];
  if (DISTRICT_LABELS_NE[word]) return DISTRICT_LABELS_NE[word];

  let out = '';
  let i = 0;
  while (i < lower.length) {
    // Check two-letter vowel
    const twoV = lower.slice(i, i + 2);
    if (i === 0 && VOWEL_INDEP[twoV]) {
      out += VOWEL_INDEP[twoV];
      i += 2;
      continue;
    }
    const ch = lower[i];
    if (i === 0 && VOWEL_INDEP[ch]) {
      out += VOWEL_INDEP[ch];
      i += 1;
      continue;
    }

    let cons = null;
    for (const [dg, dev] of MULTI_CONS) {
      if (lower.startsWith(dg, i)) {
        cons = dev;
        i += dg.length;
        break;
      }
    }
    if (!cons && SINGLE_CONS[ch]) {
      cons = SINGLE_CONS[ch];
      i += 1;
    }

    if (cons) {
      out += cons;
      const nextTwo = lower.slice(i, i + 2);
      if (VOWEL_MATRA[nextTwo] !== undefined) {
        out += VOWEL_MATRA[nextTwo];
        i += 2;
      } else if (i < lower.length && VOWEL_MATRA[lower[i]] !== undefined) {
        out += VOWEL_MATRA[lower[i]];
        i += 1;
      }
    } else if (VOWEL_INDEP[ch]) {
      out += VOWEL_INDEP[ch];
      i += 1;
    } else {
      i += 1;
    }
  }
  return out || '•';
}

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  nbsp: ' ',
};

function decodeHtmlEntities(str) {
  return String(str || '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, code) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const cp = parseInt(code.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : ' ';
    }
    if (code.startsWith('#')) {
      const cp = parseInt(code.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : ' ';
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? ' ';
  });
}

/**
 * Ensures any dynamic text renders purely in Devanagari with ०-९ digits
 * and ZERO leftover Latin [A-Za-z] characters.
 */
export function ensurePureNepaliText(text) {
  if (text === null || text === undefined) return '';
  // Strip HTML tags, decode HTML entities, and strip any entity-encoded tags before translation
  const stripped = String(text).replace(/<[^>]*>/g, ' ');
  let out = decodeHtmlEntities(stripped)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!out) return '';

  // Replace known district, province, agency, and source names first
  for (const [en, ne] of Object.entries(SOURCE_LABELS_NE)) {
    if (out.includes(en)) {
      out = out.split(en).join(ne);
    }
  }
  for (const [en, ne] of Object.entries(AGENCIES_NE)) {
    if (out.includes(en)) {
      out = out.replace(new RegExp(`(?<![A-Za-z])${en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z])`, 'g'), ne);
    }
  }
  for (const [en, ne] of Object.entries(PROVINCE_LABELS_NE)) {
    if (out.toLowerCase().includes(en.toLowerCase())) {
      out = out.replace(new RegExp(`(?<![A-Za-z])${en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z])`, 'gi'), ne);
    }
  }
  for (const [en, ne] of Object.entries(DISTRICT_LABELS_NE)) {
    if (out.toLowerCase().includes(en.toLowerCase())) {
      out = out.replace(new RegExp(`(?<![A-Za-z])${en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z])`, 'gi'), ne);
    }
  }

  for (const { re, ne } of PHRASE_REGEXES) {
    out = out.replace(re, ne);
  }

  // Transliterate any remaining Latin tokens
  out = out.replace(/[A-Za-z]+/g, transliterateToken);

  // Convert ASCII digits to Devanagari digits and collapse double spaces
  out = toDevanagariDigits(out).replace(/\s{2,}/g, ' ').trim();
  return out;
}

export function localizeSourceName(source, lang = 'en') {
  const raw = String(source || '').trim();
  if (!raw) return lang === 'ne' ? 'नेपाल समाचार' : 'Nepal News';
  if (lang !== 'ne') return raw;
  if (SOURCE_LABELS_NE[raw]) return SOURCE_LABELS_NE[raw];
  return ensurePureNepaliText(raw);
}

export function localizeSourceInitials(source, lang = 'en') {
  const raw = String(source || '').trim();
  if (!raw) return lang === 'ne' ? 'ने' : '?';
  if (lang !== 'ne') {
    const MAP = {
      'The Kathmandu Post': 'KP',
      'The Himalayan Times': 'HT',
      'My Republica': 'MR',
      'Nepali Times': 'NT',
      'Online Khabar': 'OK',
      'Setopati English': 'SP',
      Setopati: 'SP',
      'Ratopati English': 'RP',
      Ratopati: 'RP',
      'Nepal News': 'NN',
      Lokaantar: 'LK',
      Baahrakhari: 'BK',
      'Ujyaalo Online': 'UJ',
      'Gorkhapatra Daily': 'GP',
      'BBC Nepali': 'BBC',
      'Al Jazeera Asia': 'AJ',
      'The Record Nepal': 'RN',
      'The Annapurna Express': 'AE',
      'Khabarhub English': 'KH',
      'Nepal Live Today': 'NLT',
    };
    return MAP[raw] || raw.split(/\s+/).map((w) => w[0]).join('').slice(0, 3).toUpperCase();
  }
  if (SOURCE_INITIALS_NE[raw]) return SOURCE_INITIALS_NE[raw];
  const neName = localizeSourceName(raw, 'ne');
  const words = neName.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0].slice(0, 1)}${words[1].slice(0, 1)}`;
  return neName.slice(0, 2);
}

export function localizeCategory(cat, lang = 'en') {
  const raw = String(cat || 'politics');
  const key = raw.toLowerCase();
  if (lang === 'ne') {
    return CAT_LABELS_NE[key] || ensurePureNepaliText(raw);
  }
  return CAT_LABELS_EN[key] || (/[A-Z]/.test(raw) ? raw : (key.charAt(0).toUpperCase() + key.slice(1)));
}

export function localizeProvince(prov, lang = 'en', { short = false } = {}) {
  const raw = String(prov || '').trim();
  if (!raw) return lang === 'ne' ? 'नेपाल' : 'Nepal';
  if (lang !== 'ne') {
    return short ? raw.replace('Province No. ', 'P') : raw;
  }
  if (short) {
    return PROVINCE_SHORT_NE[raw] || PROVINCE_LABELS_NE[raw] || ensurePureNepaliText(raw);
  }
  return PROVINCE_LABELS_NE[raw] || ensurePureNepaliText(raw);
}

export function localizeDistrict(dist, lang = 'en') {
  const raw = String(dist || '').trim();
  if (!raw) return '';
  if (lang !== 'ne') return raw;
  if (DISTRICT_LABELS_NE[raw]) return DISTRICT_LABELS_NE[raw];
  return ensurePureNepaliText(raw);
}

/**
 * Localizes an article record for display.
 * In 'en' mode returns the article unchanged.
 * In 'ne' mode uses cached/DB title_ne & description_ne when available and Latin-free,
 * otherwise runs ensurePureNepaliText so zero English remains visible.
 */
export function localizeArticle(article, lang = 'en', translationCache = {}) {
  if (!article || lang !== 'ne') return article;

  const cached = (article.id && translationCache && translationCache[article.id]) || null;

  const candidateTitle =
    (cached?.title_ne && !hasLatin(cached.title_ne) ? cached.title_ne : null) ||
    (article.title_ne && !hasLatin(article.title_ne) ? article.title_ne : null);

  const candidateDesc =
    (cached?.description_ne && !hasLatin(cached.description_ne) ? cached.description_ne : null) ||
    (article.description_ne && !hasLatin(article.description_ne) ? article.description_ne : null);

  const localizedTitle = candidateTitle
    ? toDevanagariDigits(candidateTitle)
    : ensurePureNepaliText(article.title || '');

  const rawDesc = article.description || article.snippet || '';
  const localizedDesc = candidateDesc
    ? toDevanagariDigits(candidateDesc)
    : rawDesc
      ? ensurePureNepaliText(rawDesc)
      : '';

  const category = article.category || 'politics';
  const categoryLabel = localizeCategory(category, 'ne');
  const provinceLabel = article.province ? localizeProvince(article.province, 'ne') : '';
  const districtLabel = article.district ? localizeDistrict(article.district, 'ne') : '';
  const sourceLabel = localizeSourceName(article.source, 'ne');
  const timeAgoLabel = formatTimeAgo(article.timeAgo || article.date, 'ne');
  const locParts = [districtLabel, provinceLabel].filter(Boolean);
  const locationLabel = locParts.length ? locParts.join(', ') : 'नेपाल (अनुमानित)';

  return {
    ...article,
    title: localizedTitle,
    description: localizedDesc,
    snippet: localizedDesc,
    source: sourceLabel,
    timeAgo: timeAgoLabel,
    categoryLabel,
    province: provinceLabel || article.province,
    provinceLabel,
    district: districtLabel || article.district,
    districtLabel,
    locationLabel,
    _rawCategory: category,
    _rawProvince: article.province,
    _rawDistrict: article.district,
    _rawSource: article.source,
    _rawTitle: article.title,
    _rawDescription: rawDesc,
  };
}

export function localizeArticles(articles = [], lang = 'en', translationCache = {}) {
  if (!Array.isArray(articles) || lang !== 'ne') return articles;
  return articles.map((a) => localizeArticle(a, lang, translationCache));
}
