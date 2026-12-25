// ═══════════════════════════════════════════════════════════════
// Shared Article Classification & Text Utilities (pure ESM)
// Single source of truth for FrontPage, Studio, and Feed cards
// ═══════════════════════════════════════════════════════════════

export const INTL_WIRE_RE = /\b(reuters|associated press|ap news|al jazeera|bbc|cnn|tass|abc news|guardian|new york times|washington post|deutsche welle|\bdw\b|france 24|dailymaverick|daily maverick|greaterkashmir|greater kashmir|morungexpress|morung express|highlandpost|highland post|xinhua|bloomberg|afp|rte\.ie|npr|cnbc|politico|sky news|andaman sheekha|andaman she|sentinel assam|shillong times|nagaland post|eastern mirror|arunachal times|tribune india)\b/i;

export const FOREIGN_TOPIC_RE = /\b(democratic senators|republican senators|u\.s\. senate|us senate|white house|pentagon|red cross|trump|biden|ukraine|gaza|houthi|macron|iranian president|england cricket|gavaskar)\b/i;

export const NEPAL_MENTION_RE = /\b(nepal|nepali|nepalese|kathmandu|pokhara|lalitpur|bhaktapur|biratnagar|birgunj|butwal|dharan|bharatpur|hetauda|nepalgunj|dhangadhi|janakpur|koshi|madhesh|bagmati|gandaki|lumbini|karnali|sudurpashchim|everest|sagarmatha|melamchi|ciaa|nrb|nepse|oli|deuba|prachanda|balen)\b|नेपाल|काठमाडौँ|पोखरा|ललितपुर|भक्तपुर|कोशी|मधेश|बागमती|गण्डकी|लुम्बिनी|कर्णाली|सुदूरपश्चिम/i;

export function isInternationalArticle(a) {
  if (!a) return false;
  const hay = `${a.title || ''} ${a.description || ''}`;
  if (NEPAL_MENTION_RE.test(hay)) return false;
  if (a.category === 'international' || a.province === 'International' || a.district === 'International') return true;
  if (a.feedType === 'intl' || a.feed_type === 'intl') return true;
  if (INTL_WIRE_RE.test(a.source || '') || INTL_WIRE_RE.test(a.title || '')) return true;
  if (FOREIGN_TOPIC_RE.test(hay)) return true;
  return false;
}

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  ndash: '–', mdash: '—', hellip: '…', nbsp: ' ',
};

export function decodeEntities(str) {
  let out = String(str || '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, code) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const cp = parseInt(code.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    if (code.startsWith('#')) {
      const cp = parseInt(code.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? m;
  });
  // Repair orphaned numeric entities where '&' was stripped (e.g. "year #39;s")
  out = out.replace(/(?<!&)#(39|34|38|60|62|160|8211|8212|8216|8217|8220|8221|8230);/g, (m, num) => {
    const cp = parseInt(num, 10);
    return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
  });
  return out;
}
