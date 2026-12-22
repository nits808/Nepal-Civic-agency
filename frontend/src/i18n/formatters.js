// ═══════════════════════════════════════════════════════════════
// i18n Formatters — Guaranteed Devanagari Numerals & Nepali Dates
// Zero reliance on Node/browser ICU ne-NP locale support
// ═══════════════════════════════════════════════════════════════

const DEVANAGARI_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];

export const NEPALI_MONTHS_SHORT = [
  'जन', 'फेब', 'मार्च', 'अप्रिल', 'मे', 'जुन',
  'जुलाई', 'अगस्ट', 'सेप्ट', 'अक्टो', 'नोभे', 'डिसे',
];

export const NEPALI_MONTHS_LONG = [
  'जनवरी', 'फेब्रुअरी', 'मार्च', 'अप्रिल', 'मे', 'जुन',
  'जुलाई', 'अगस्ट', 'सेप्टेम्बर', 'अक्टोबर', 'नोभेम्बर', 'डिसेम्बर',
];

export const NEPALI_WEEKDAYS_SHORT = [
  'आइत', 'सोम', 'मङ्गल', 'बुध', 'बिही', 'शुक्र', 'शनि',
];

export const NEPALI_WEEKDAYS_LONG = [
  'आइतबार', 'सोमबार', 'मङ्गलबार', 'बुधबार', 'बिहीबार', 'शुक्रबार', 'शनिबार',
];

/**
 * Converts ASCII digits 0-9 to Devanagari digits ०-९.
 */
export function toDevanagariDigits(input) {
  if (input === null || input === undefined) return '';
  return String(input).replace(/[0-9]/g, (d) => DEVANAGARI_DIGITS[Number(d)]);
}

/**
 * Formats a number or numeric string for the target language.
 */
export function formatNumber(val, lang = 'en', opts = {}) {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    const formatted = opts.maximumFractionDigits !== undefined || opts.minimumFractionDigits !== undefined
      ? val.toLocaleString('en-US', opts)
      : val.toLocaleString('en-US');
    return lang === 'ne' ? toDevanagariDigits(formatted) : formatted;
  }
  const str = String(val);
  return lang === 'ne' ? toDevanagariDigits(str) : str;
}

function parseValidDate(val) {
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val;
  }
  if (typeof val === 'number') {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}$/.test(trimmed)) {
      const d = new Date(`${trimmed}-01T12:00:00`);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const d = new Date(`${trimmed}T12:00:00`);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/**
 * Deterministic date formatter using explicit Nepali weekday & month arrays
 * so Node/minimal-ICU builds never fall back to English strings.
 */
export function formatDate(val, lang = 'en', opts = {}) {
  const d = parseValidDate(val);
  if (!d) {
    if (!val) return '';
    return lang === 'ne' ? toDevanagariDigits(String(val)) : String(val);
  }

  if (lang !== 'ne') {
    try {
      if (opts.includeTime) {
        return d.toLocaleString('en-US', {
          weekday: opts.weekday || undefined,
          month: opts.month || 'short',
          day: 'numeric',
          year: opts.year === false ? undefined : 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
      }
      return d.toLocaleDateString('en-US', {
        weekday: opts.weekday || undefined,
        month: opts.month || 'short',
        day: 'numeric',
        year: opts.year === false ? undefined : 'numeric',
      });
    } catch {
      return d.toISOString().slice(0, 10);
    }
  }

  const year = toDevanagariDigits(d.getFullYear());
  const monthIdx = d.getMonth();
  const day = toDevanagariDigits(d.getDate());
  const wdIdx = d.getDay();

  const monthStr = opts.month === 'long'
    ? NEPALI_MONTHS_LONG[monthIdx]
    : NEPALI_MONTHS_SHORT[monthIdx];

  const wdStr = opts.weekday === 'long'
    ? NEPALI_WEEKDAYS_LONG[wdIdx]
    : opts.weekday === 'short'
      ? NEPALI_WEEKDAYS_SHORT[wdIdx]
      : '';

  const parts = [];
  if (wdStr) parts.push(`${wdStr},`);
  parts.push(`${monthStr} ${day}`);
  if (opts.year !== false) parts.push(year);

  let out = parts.join(' ');
  if (opts.includeTime) {
    out += ` ${formatTime(d, 'ne', { includeSeconds: false })}`;
  }
  return out;
}

/**
 * Formats time with पूर्वाह्न/अपराह्न and Devanagari digits in Nepali mode.
 */
export function formatTime(val, lang = 'en', opts = {}) {
  if (typeof val === 'string' && /^\d{1,2}(:\d{2})?\s*(AM|PM)$/i.test(val.trim())) {
    if (lang !== 'ne') return val.trim();
    return toDevanagariDigits(
      val.trim()
        .replace(/\bAM\b/i, 'पूर्वाह्न')
        .replace(/\bPM\b/i, 'अपराह्न')
    );
  }

  const d = parseValidDate(val);
  if (!d) {
    if (!val) return '';
    return lang === 'ne' ? toDevanagariDigits(String(val)) : String(val);
  }

  if (lang !== 'ne') {
    try {
      return d.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        ...(opts.includeSeconds ? { second: '2-digit' } : {}),
        hour12: opts.hour12 !== false,
      });
    } catch {
      return d.toTimeString().slice(0, 5);
    }
  }

  const h24 = d.getHours();
  const period = h24 < 12 ? 'पूर्वाह्न' : 'अपराह्न';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const hh = String(h12).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (opts.includeSeconds) {
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${toDevanagariDigits(`${hh}:${mm}:${ss}`)} ${period}`;
  }
  return `${toDevanagariDigits(`${hh}:${mm}`)} ${period}`;
}

/**
 * Formats relative timestamps or existing EN strings ("just now", "5m ago", "2h ago", "3d ago", "recently").
 */
export function formatTimeAgo(val, lang = 'en') {
  if (val === null || val === undefined || val === '') {
    return lang === 'ne' ? 'हालै' : 'recent';
  }

  // If numeric timestamp or ISO date string
  if (typeof val === 'number' || (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val.trim()))) {
    const d = parseValidDate(val);
    if (d) {
      const mins = Math.floor((Date.now() - d.getTime()) / 60000);
      if (mins <= 1) return lang === 'ne' ? 'भर्खरै' : 'just now';
      if (mins < 60) return lang === 'ne' ? `${toDevanagariDigits(mins)} मिनेट अघि` : `${mins}m ago`;
      const hrs = Math.floor(mins / 60);
      if (hrs < 24) return lang === 'ne' ? `${toDevanagariDigits(hrs)} घण्टा अघि` : `${hrs}h ago`;
      const days = Math.floor(hrs / 24);
      return lang === 'ne' ? `${toDevanagariDigits(days)} दिन अघि` : `${days}d ago`;
    }
  }

  const raw = String(val).trim();
  if (lang !== 'ne') return raw;

  const lower = raw.toLowerCase();
  if (lower === 'just now' || lower === 'now') return 'भर्खरै';
  if (lower === 'recent' || lower === 'recently') return 'हालै';

  const mMin = lower.match(/^(\d+)\s*(?:m|min|mins|minute|minutes)\s*ago$/);
  if (mMin) return `${toDevanagariDigits(mMin[1])} मिनेट अघि`;

  const mHr = lower.match(/^(\d+)\s*(?:h|hr|hrs|hour|hours)\s*ago$/);
  if (mHr) return `${toDevanagariDigits(mHr[1])} घण्टा अघि`;

  const mDay = lower.match(/^(\d+)\s*(?:d|day|days)\s*ago$/);
  if (mDay) return `${toDevanagariDigits(mDay[1])} दिन अघि`;

  // Convert AM/PM and any remaining Latin tokens so zero [A-Za-z] leaks
  let out = raw
    .replace(/\bAM\b/gi, 'पूर्वाह्न')
    .replace(/\bPM\b/gi, 'अपराह्न')
    .replace(/\bago\b/gi, 'अघि')
    .replace(/\bjust now\b/gi, 'भर्खरै')
    .replace(/\brecently?\b/gi, 'हालै');
  out = out.replace(/[A-Za-z]+/g, transliterateWordFallback);
  return toDevanagariDigits(out);
}

const COMPASS_NE = {
  N: 'उत्तर', NNE: 'उत्तर-उत्तरपूर्व', NE: 'उत्तरपूर्व', ENE: 'पूर्व-उत्तरपूर्व',
  E: 'पूर्व', ESE: 'पूर्व-दक्षिणपूर्व', SE: 'दक्षिणपूर्व', SSE: 'दक्षिण-दक्षिणपूर्व',
  S: 'दक्षिण', SSW: 'दक्षिण-दक्षिणपश्चिम', SW: 'दक्षिणपश्चिम', WSW: 'पश्चिम-दक्षिणपश्चिम',
  W: 'पश्चिम', WNW: 'पश्चिम-उत्तरपश्चिम', NW: 'उत्तरपश्चिम', NNW: 'उत्तर-उत्तरपश्चिम',
};

const SEISMIC_PLACES_NE = {
  Nepal: 'नेपाल',
  India: 'भारत',
  China: 'चीन',
  Tibet: 'तिब्बत',
  'Xizang': 'तिब्बत',
  Bhutan: 'भुटान',
  Bangladesh: 'बंगलादेश',
  Sikkim: 'सिक्किम',
  Uttarakhand: 'उत्तराखण्ड',
  Bihar: 'बिहार',
  'Uttar Pradesh': 'उत्तर प्रदेश',
  'West Bengal': 'पश्चिम बंगाल',
  Kathmandu: 'काठमाडौँ',
  Pokhara: 'पोखरा',
  Lalitpur: 'ललितपुर',
  Bhaktapur: 'भक्तपुर',
  Biratnagar: 'विराटनगर',
  Janakpur: 'जनकपुर',
  Birgunj: 'वीरगन्ज',
  Nepalgunj: 'नेपालगन्ज',
  Dhangadhi: 'धनगढी',
  Birendranagar: 'वीरेन्द्रनगर',
  Jajarkot: 'जाजरकोट',
  Bajhang: 'बझाङ',
  Doti: 'डोटी',
  Gorkha: 'गोरखा',
  Lamjung: 'लमजुङ',
  Dolakha: 'दोलखा',
  Sindhupalchok: 'सिन्धुपाल्चोक',
  Jumla: 'जुम्ला',
  Humla: 'हुम्ला',
  Mustang: 'मुस्ताङ',
  Manang: 'मनाङ',
  Taplejung: 'ताप्लेजुङ',
  Solukhumbu: 'सोलुखुम्बु',
  Namche: 'नाम्चे',
  Bazar: 'बजार',
  Kodari: 'कोदारी',
  Dharan: 'धरान',
  Itahari: 'इटहरी',
  Butwal: 'बुटवल',
  Hetauda: 'हेटौँडा',
  Bharatpur: 'भरतपुर',
  Tulsipur: 'तुलसीपुर',
  Ghorahi: 'घोराही',
  Dipayal: 'दिपायल',
  Mahendranagar: 'महेन्द्रनगर',
  Dailekh: 'दैलेख',
  Bajura: 'बाजुरा',
  Achham: 'अछाम',
  Darchula: 'दार्चुला',
  Kalikot: 'कालिकोट',
  Mugu: 'मुगु',
  Dolpa: 'डोल्पा',
  Salyan: 'सल्यान',
  Rukum: 'रुकुम',
  Rolpa: 'रोल्पा',
  Pyuthan: 'प्यूठान',
  Palpa: 'पाल्पा',
  Gulmi: 'गुल्मी',
  Baglung: 'बागलुङ',
  Myagdi: 'म्याग्दी',
  Parbat: 'पर्वत',
  Syangja: 'स्याङ्जा',
  Tanahun: 'तनहुँ',
  Kaski: 'कास्की',
  Chitwan: 'चितवन',
  Dhading: 'धादिङ',
  Nuwakot: 'नुवाकोट',
  Rasuwa: 'रसुवा',
  Kavrepalanchok: 'काभ्रेपलाञ्चोक',
  Ramechhap: 'रामेछाप',
  Sindhuli: 'सिन्धुली',
  Udayapur: 'उदयपुर',
  Khotang: 'खोटाङ',
  Okhaldhunga: 'ओखलढुङ्गा',
  Bhojpur: 'भोजपुर',
  Sankhuwasabha: 'संखुवासभा',
  Dhankuta: 'धनकुटा',
  Terhathum: 'तेह्रथुम',
  Ilam: 'इलाम',
  Panchthar: 'पाँचथर',
  Jhapa: 'झापा',
  Morang: 'मोरङ',
  Sunsari: 'सुनसरी',
  Saptari: 'सप्तरी',
  Siraha: 'सिराहा',
  Dhanusha: 'धनुषा',
  Mahottari: 'महोत्तरी',
  Sarlahi: 'सर्लाही',
  Rautahat: 'रौतहट',
  Bara: 'बारा',
  Parsa: 'पर्सा',
  Makwanpur: 'मकवानपुर',
  Banke: 'बाँके',
  Bardiya: 'बर्दिया',
  Dang: 'दाङ',
  Kapilvastu: 'कपिलवस्तु',
  Rupandehi: 'रुपन्देही',
  Nawalparasi: 'नवलपरासी',
  Kailali: 'कैलाली',
  Kanchanpur: 'कञ्चनपुर',
  Dadeldhura: 'डडेलधुरा',
  Baitadi: 'बैतडी',
  'Western Nepal': 'पश्चिम नेपाल',
  'Eastern Nepal': 'पूर्वी नेपाल',
  'Central Nepal': 'मध्य नेपाल',
  'Northern Nepal': 'उत्तरी नेपाल',
  'Southern Nepal': 'दक्षिणी नेपाल',
  'Unknown region': 'अज्ञात क्षेत्र',
  Region: 'क्षेत्र',
  region: 'क्षेत्र',
  border: 'सीमा',
};

// Simple fallback transliterator for any remaining Latin place names in seismic strings
const DIGRAPHS = [
  ['ksh', 'क्ष'], ['chh', 'छ'], ['sh', 'श'], ['th', 'थ'], ['dh', 'ध'],
  ['bh', 'भ'], ['ph', 'फ'], ['gh', 'घ'], ['kh', 'ख'], ['jh', 'झ'],
  ['ch', 'च'], ['ng', 'ङ'], ['ny', 'ञ'],
];
const CONSONANTS = {
  b: 'ब', c: 'क', d: 'द', f: 'फ', g: 'ग', h: 'ह', j: 'ज', k: 'क', l: 'ल',
  m: 'म', n: 'न', p: 'प', q: 'क', r: 'र', s: 'स', t: 'त', v: 'भ', w: 'व',
  x: 'क्स', y: 'य', z: 'ज',
};
const VOWELS_INDEP = { a: 'अ', e: 'ए', i: 'इ', o: 'ओ', u: 'उ' };
const VOWELS_MATRA = { a: '', e: 'े', i: 'ि', o: 'ो', u: 'ु' };

function transliterateWordFallback(word) {
  const w = word.toLowerCase();
  let out = '';
  let i = 0;
  while (i < w.length) {
    const ch = w[i];
    if (VOWELS_INDEP[ch]) {
      out += VOWELS_INDEP[ch];
      i++;
      continue;
    }
    let matchedCons = null;
    for (const [dg, dev] of DIGRAPHS) {
      if (w.startsWith(dg, i)) {
        matchedCons = dev;
        i += dg.length;
        break;
      }
    }
    if (!matchedCons && CONSONANTS[ch]) {
      matchedCons = CONSONANTS[ch];
      i++;
    }
    if (matchedCons) {
      out += matchedCons;
      if (i < w.length && VOWELS_MATRA[w[i]] !== undefined) {
        out += VOWELS_MATRA[w[i]];
        i++;
      }
    } else {
      i++;
    }
  }
  return out || word;
}

export function formatSeismicPlace(place, lang = 'en') {
  const raw = String(place || '').trim();
  if (!raw) return lang === 'ne' ? 'अज्ञात क्षेत्र' : 'Unknown region';
  if (lang !== 'ne') return raw;

  // Match pattern like "42 km NNW of Pokhara, Nepal" or "25 km SE of Jajarkot, Nepal"
  const m = raw.match(/^(\d+(?:\.\d+)?)\s*km\s+([NSEW]{1,3})\s+of\s+(.+)$/i);
  let text = raw;
  if (m) {
    const dist = toDevanagariDigits(m[1]);
    const dir = COMPASS_NE[m[2].toUpperCase()] || m[2];
    let loc = m[3];
    for (const [en, ne] of Object.entries(SEISMIC_PLACES_NE)) {
      loc = loc.replace(new RegExp(`\\b${en}\\b`, 'gi'), ne);
    }
    loc = loc.replace(/[A-Za-z]+/g, transliterateWordFallback);
    return `${loc} बाट ${dist} कि.मि. ${dir}`;
  }

  for (const [en, ne] of Object.entries(SEISMIC_PLACES_NE)) {
    text = text.replace(new RegExp(`\\b${en}\\b`, 'gi'), ne);
  }
  text = text.replace(/[A-Za-z]+/g, transliterateWordFallback);
  return toDevanagariDigits(text);
}

export function formatSeismicDepth(depth, lang = 'en') {
  if (!Number.isFinite(depth)) {
    return lang === 'ne' ? 'गहिराइ उपलब्ध छैन' : 'Depth N/A';
  }
  const val = Math.round(depth);
  return lang === 'ne' ? `${toDevanagariDigits(val)} कि.मि. गहिरो` : `${val}km deep`;
}

export function formatMagnitude(mag, lang = 'en') {
  if (!Number.isFinite(mag)) {
    return lang === 'ne' ? 'म्याग्निच्युड ?' : 'M?';
  }
  const val = mag.toFixed(1);
  return lang === 'ne' ? `म्या. ${toDevanagariDigits(val)}` : `M${val}`;
}
