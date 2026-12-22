// ═══════════════════════════════════════════════════════════════
// Shared Original Article Image Extractor (api/_lib — zero extra fn)
// Safely fetches an article page via safeFetch() and extracts the
// original publisher photo (og:image, twitter:image, JSON-LD, etc.)
// Never proxies HTML to clients — returns only a validated image URL.
// ═══════════════════════════════════════════════════════════════

import { safeFetch } from './safeFetch.js';

const MAX_HTML_BYTES = 512 * 1024; // 512 KB is plenty for <head> + lead figure
const BAD_IMAGE_RE = /(pixel|spacer|tracking|blank|1x1|sprite|favicon|apple-touch-icon|default[-_]?og|default[-_]?share|placeholder|no[-_]?image|logo[-_.]\w*\.(?:png|svg|jpg|webp)|\/images\/logo|avatar|icon[-_]?\d+x\d+)/i;
const GOOGLE_PROXY_RE = /^https?:\/\/(?:news\.google\.com|lh\d*\.googleusercontent\.com\/(?:a\/|favicon))/i;

function decodeHtmlAttr(s) {
  return String(s || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .trim();
}

export function normalizeCandidateUrl(raw, baseUrl) {
  const cleaned = decodeHtmlAttr(raw);
  if (!cleaned || cleaned.startsWith('data:') || cleaned.startsWith('blob:')) return null;
  try {
    const resolved = cleaned.startsWith('//')
      ? new URL(`https:${cleaned}`)
      : new URL(cleaned, baseUrl);
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') return null;
    const href = resolved.href;
    if (BAD_IMAGE_RE.test(href) || GOOGLE_PROXY_RE.test(href)) return null;
    if (/\.(svg|ico)(\?|$)/i.test(resolved.pathname)) return null;
    return href;
  } catch {
    return null;
  }
}

function matchMetaContent(html, attrRegex) {
  const reA = new RegExp(`<meta[^>]+(?:property|name|itemprop)=["'](?:${attrRegex})["'][^>]+content=["']([^"']+)["']`, 'i');
  const mA = html.match(reA);
  if (mA?.[1]) return mA[1];
  const reB = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name|itemprop)=["'](?:${attrRegex})["']`, 'i');
  const mB = html.match(reB);
  return mB?.[1] || null;
}

function extractJsonLdImage(html) {
  const scripts = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const script of scripts.slice(0, 6)) {
    const body = script.replace(/^<script[^>]*>|<\/script>$/gi, '').trim();
    if (!body) continue;
    try {
      const parsed = JSON.parse(body);
      const list = Array.isArray(parsed) ? parsed : [parsed, ...(Array.isArray(parsed?.['@graph']) ? parsed['@graph'] : [])];
      for (const node of list) {
        const img = node?.image || node?.thumbnailUrl;
        if (typeof img === 'string') return img;
        if (Array.isArray(img) && typeof img[0] === 'string') return img[0];
        if (Array.isArray(img) && typeof img[0]?.url === 'string') return img[0].url;
        if (typeof img?.url === 'string') return img.url;
      }
    } catch {
      // ignore malformed JSON-LD
    }
  }
  return null;
}

export function extractOgImageFromHtml(html, baseUrl = '') {
  if (!html || typeof html !== 'string') return null;

  // Prefer <head> for meta tags (fast & avoids footer/related-article meta noise)
  const headEnd = html.search(/<\/head>/i);
  const head = headEnd > 0 ? html.slice(0, headEnd) : html.slice(0, 60_000);

  const rawCandidates = [
    matchMetaContent(head, 'og:image:secure_url'),
    matchMetaContent(head, 'og:image'),
    matchMetaContent(head, 'twitter:image:src'),
    matchMetaContent(head, 'twitter:image'),
    (head.match(/<link[^>]+rel=["']image_src["'][^>]+href=["']([^"']+)["']/i) || [])[1],
    (head.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["']image_src["']/i) || [])[1],
    matchMetaContent(head, 'image'),
    extractJsonLdImage(html),
  ];

  for (const raw of rawCandidates) {
    const normalized = normalizeCandidateUrl(raw, baseUrl);
    if (normalized) return normalized;
  }

  // Fallback: first real article image inside <article> or <figure>
  const scopeMatch = html.match(/<(?:article|figure)[^>]*>([\s\S]{0,12000}?)<\/(?:article|figure)>/i);
  const scope = scopeMatch ? scopeMatch[1] : '';
  if (scope) {
    const imgMatches = scope.matchAll(/<img[^>]+(?:data-src|src)=["']([^"']+)["']/gi);
    for (const m of imgMatches) {
      const normalized = normalizeCandidateUrl(m[1], baseUrl);
      if (normalized) return normalized;
    }
  }

  return null;
}

export async function resolveOgImage(articleUrl, { timeoutMs = 5500 } = {}) {
  if (!articleUrl || typeof articleUrl !== 'string') return null;
  let parsed;
  try {
    parsed = new URL(articleUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  // Don't bother scraping Google News redirect wrappers without a direct publisher URL
  if (parsed.hostname.includes('news.google.com')) return null;

  // YouTube watch links always have a deterministic high-res thumbnail
  if (parsed.hostname.includes('youtube.com') || parsed.hostname.includes('youtu.be')) {
    const ytId = parsed.searchParams.get('v') || parsed.pathname.match(/^\/([a-zA-Z0-9_-]{11})$/)?.[1];
    if (ytId) return `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
  }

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
  if (!fetchRes.ok || !/(html|xhtml|xml)/i.test(ct)) {
    await fetchRes.body?.cancel().catch(() => {});
    return null;
  }

  const ab = await fetchRes.arrayBuffer();
  const slice = ab.byteLength > MAX_HTML_BYTES ? ab.slice(0, MAX_HTML_BYTES) : ab;
  const html = Buffer.from(slice).toString('utf8');
  return extractOgImageFromHtml(html, fetchRes.url || articleUrl);
}
