// ═══════════════════════════════════════════════════════════════
// Shared Full-Article Text Extractor (api/_lib — zero extra fn)
// Safely fetches an article page via safeFetch() and extracts ONLY
// that article's clean body text (no nav, ads, footers, or clutter).
// ═══════════════════════════════════════════════════════════════

import { safeFetch } from './safeFetch.js';

const MAX_HTML_BYTES = 512 * 1024;

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  ndash: '–', mdash: '—', hellip: '…', nbsp: ' ',
};

export function decodeHtmlEntities(str) {
  let out = String(str || '');
  // First decode standard &entity; and numeric &#...;
  out = out.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, code) => {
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
  // Repair orphaned numeric entities where RSS/sanitizers stripped '&' (e.g. "year #39;s")
  out = out.replace(/(?<!&)#(39|34|38|60|62|160|8211|8212|8216|8217|8220|8221|8230);/g, (_, num) => {
    const cp = parseInt(num, 10);
    return Number.isFinite(cp) ? String.fromCodePoint(cp) : _;
  });
  return out;
}

function stripTags(html) {
  return decodeHtmlEntities(
    String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

const BOILERPLATE_RE = /(all rights reserved|privacy policy|terms of (?:use|service)|cookie(?:s)? policy|subscribe (?:now|to)|sign up for our newsletter|follow us on|copyright \d{4}|advertisement|read more:|also read:|related (?:news|stories|articles)|share this (?:article|story)|click here to)/i;

function extractJsonLdBody(html) {
  const scripts = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const script of scripts.slice(0, 8)) {
    const raw = script.replace(/^<script[^>]*>|<\/script>$/gi, '').trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed)
        ? parsed
        : [parsed, ...(Array.isArray(parsed?.['@graph']) ? parsed['@graph'] : [])];
      for (const node of list) {
        if (typeof node?.articleBody === 'string' && node.articleBody.trim().length > 180) {
          return decodeHtmlEntities(node.articleBody)
            .replace(/\s+/g, ' ')
            .trim();
        }
      }
    } catch {
      // ignore malformed JSON-LD
    }
  }
  return '';
}

function extractParagraphsFromScope(scopeHtml) {
  const paragraphs = [];
  const seen = new Set();
  const matches = scopeHtml.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi);
  for (const m of matches) {
    const text = stripTags(m[1]);
    if (text.length < 45) continue;
    if (BOILERPLATE_RE.test(text)) continue;
    const key = text.toLowerCase().slice(0, 80);
    if (seen.has(key)) continue;
    seen.add(key);
    paragraphs.push(text);
    if (paragraphs.length >= 12) break;
  }
  return paragraphs;
}

export function extractArticleTextFromHtml(html) {
  if (!html || typeof html !== 'string') return '';

  // Remove obvious non-article containers before scanning paragraphs
  const cleanedHtml = html
    .replace(/<(?:nav|header|footer|aside|form|script|style|noscript|svg|iframe)\b[\s\S]*?<\/(?:nav|header|footer|aside|form|script|style|noscript|svg|iframe)>/gi, ' ');

  // 1. Prefer JSON-LD articleBody when publishers provide the full canonical text
  const jsonLdBody = extractJsonLdBody(html);
  if (jsonLdBody.length >= 250) {
    return jsonLdBody.slice(0, 4500);
  }

  // 2. Next prefer <article> or <main> container paragraphs
  const articleMatch = cleanedHtml.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = cleanedHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const scopes = [articleMatch?.[1], mainMatch?.[1], cleanedHtml].filter(Boolean);

  for (const scope of scopes) {
    const paras = extractParagraphsFromScope(scope);
    const joined = paras.join('\n\n');
    if (joined.length >= 220) {
      return joined.slice(0, 4500);
    }
  }

  // 3. Last resort: og:description / meta description
  const metaMatch = html.match(/<meta[^>]+(?:property|name)=["'](?:og:description|twitter:description|description)["'][^>]+content=["']([^"']+)["']/i);
  if (metaMatch?.[1]) {
    return decodeHtmlEntities(metaMatch[1]).replace(/\s+/g, ' ').trim();
  }
  return '';
}

export async function fetchFullArticleText(articleUrl, { timeoutMs = 4500 } = {}) {
  if (!articleUrl || typeof articleUrl !== 'string') return '';
  let parsed;
  try {
    parsed = new URL(articleUrl);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
  if (parsed.hostname.includes('news.google.com')) return '';

  const fetchRes = await safeFetch(
    articleUrl,
    {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
        'Accept-Language': 'en-US,en;q=0.9,ne;q=0.8',
      },
      signal: AbortSignal.timeout(timeoutMs),
    },
    { maxRedirects: 4, maxBytes: MAX_HTML_BYTES }
  );

  const ct = fetchRes.headers.get('content-type') || '';
  if (!fetchRes.ok || !/(html|xhtml)/i.test(ct)) {
    await fetchRes.body?.cancel().catch(() => {});
    return '';
  }

  const ab = await fetchRes.arrayBuffer();
  const slice = ab.byteLength > MAX_HTML_BYTES ? ab.slice(0, MAX_HTML_BYTES) : ab;
  const html = Buffer.from(slice).toString('utf8');
  return extractArticleTextFromHtml(html);
}

/**
 * Turns clean extracted article paragraphs into a crisp 2-sentence lead
 * and a complete multi-paragraph detailed summary (no mid-word cuts).
 */
export function buildCleanExtractiveSummary(fullText) {
  const clean = decodeHtmlEntities(String(fullText || '')).trim();
  if (!clean) return { summary: null, detailedSummary: null };

  const paragraphs = clean
    .split(/\n{2,}/)
    .map(p => p.replace(/\s+/g, ' ').trim())
    .filter(p => p.length >= 40);

  if (paragraphs.length === 0) {
    return { summary: null, detailedSummary: null };
  }

  // Build up to 5 complete paragraphs for full "See more" view
  const detailedSummary = paragraphs.slice(0, 5).join('\n\n');

  // Take first 2 complete sentences for the preview
  const firstPara = paragraphs[0];
  const sentenceMatches = firstPara.match(/[^.!?।]+[.!?।]+/g);
  const summary = sentenceMatches && sentenceMatches.length > 0
    ? sentenceMatches.slice(0, 2).join(' ').trim()
    : firstPara;

  return {
    summary: summary || null,
    detailedSummary: detailedSummary || null,
  };
}
