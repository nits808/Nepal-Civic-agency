import { safeFetch } from './_lib/safeFetch.js';
import { resolveOgImage } from './_lib/ogImage.js';

const ALLOWED_RSS_CT = /(xml|rss|atom|json|text\/plain)/i;
const MAX_BODY_BYTES = 2 * 1024 * 1024;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  try {
    const target = req.query?.url;
    if (!target) {
      return res.status(400).send('Missing url parameter');
    }

    // Safe JSON-only original article photo lookup (no HTML proxied, stays within 12 Vercel functions)
    if (req.query?.mode === 'og') {
      try {
        const imageUrl = await resolveOgImage(target, { timeoutMs: 5500 });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
        return res.status(200).send(JSON.stringify({ ok: Boolean(imageUrl), imageUrl: imageUrl || null }));
      } catch {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=3600');
        return res.status(200).send(JSON.stringify({ ok: false, imageUrl: null }));
      }
    }

    // Safe same-origin image proxy for Social Studio canvas export (avoids CORS taint, stays within 12 Vercel functions)
    if (req.query?.mode === 'img') {
      const MAX_IMG_BYTES = 3 * 1024 * 1024;
      const imgRes = await safeFetch(
        target,
        {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.1',
          },
          signal: AbortSignal.timeout(7000),
        },
        { maxRedirects: 4, maxBytes: MAX_IMG_BYTES }
      );
      const ct = (imgRes.headers.get('content-type') || '').toLowerCase();
      if (!imgRes.ok || !ct.startsWith('image/')) {
        await imgRes.body?.cancel().catch(() => {});
        return res.status(415).send('Upstream URL is not an image');
      }
      const ab = await imgRes.arrayBuffer();
      if (ab.byteLength > MAX_IMG_BYTES) {
        return res.status(413).send('Image too large');
      }
      res.setHeader('Content-Type', ct.split(';')[0]);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');
      return res.status(200).send(Buffer.from(ab));
    }

    const fetchRes = await safeFetch(
      target,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; NCIG-Bot/4.0)',
          Accept: 'application/rss+xml, application/xml, text/xml, application/atom+xml, application/json, text/plain;q=0.8',
        },
        signal: AbortSignal.timeout(8000),
      },
      { maxRedirects: 3, maxBytes: MAX_BODY_BYTES }
    );

    const contentType = fetchRes.headers.get('content-type') || 'application/xml';
    const allowedHeader = ALLOWED_RSS_CT.test(contentType);

    const arrayBuffer = await fetchRes.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_BODY_BYTES) {
      return res.status(413).send('Upstream response too large');
    }
    const buffer = Buffer.from(arrayBuffer);

    let outContentType = contentType;
    if (!allowedHeader) {
      // Some Nepali outlets (e.g., Kathmandu Post) serve valid RSS XML with Content-Type: text/html
      const head = buffer.subarray(0, 512).toString('utf8');
      if (/^(\uFEFF)?\s*(<\?xml|<rss|<feed|<rdf:RDF)\b/i.test(head)) {
        outContentType = 'application/xml; charset=utf-8';
      } else {
        return res.status(415).send('Unsupported upstream content type');
      }
    }

    res.setHeader('Content-Type', outContentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    return res.status(fetchRes.status).send(buffer);
  } catch (err) {
    const msg = err?.message || 'Proxy Error';
    const code = /invalid url/i.test(msg) ? 400 : /forbidden|denied/i.test(msg) ? 403 : 502;
    return res.status(code).send(`Proxy Error: ${msg}`);
  }
}
