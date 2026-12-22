import { safeFetch } from './lib/safeFetch.js';

function isAuthorized(req) {
  const secret = process.env.ADMIN_API_KEY || process.env.NCIG_API_KEY;
  if (!secret) return false;
  const headerKey = req.headers?.['x-api-key'];
  const authHeader = req.headers?.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  return headerKey === secret || bearer === secret;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }
  if (!isAuthorized(req)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const { url } = body;
    if (!url) return res.status(400).json({ error: 'URL required' });

    let finalUrl = String(url).trim();
    const parsed = new URL(finalUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return res.status(400).json({ error: 'Invalid protocol' });
    }

    let detectedType = 'media';
    let name = '';
    const host = parsed.hostname.toLowerCase();
    const isYouTube = host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be';

    if (isYouTube) {
      detectedType = 'tv';
      if (!finalUrl.includes('videos.xml')) {
        const ytRes = await safeFetch(finalUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
          signal: AbortSignal.timeout(6000),
        });
        const html = await ytRes.text();
        const channelIdMatch = html.match(/"channelId":"(UC[a-zA-Z0-9_-]+)"/) ||
                               html.match(/itemprop="channelId" content="(UC[a-zA-Z0-9_-]+)"/);
        if (channelIdMatch) {
          finalUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelIdMatch[1]}`;
        }
        const titleMatch = html.match(/<meta property="og:title" content="([^"]+)">/);
        if (titleMatch) name = titleMatch[1];
      }
    } else if (!finalUrl.includes('.xml') && !finalUrl.includes('/rss') && !finalUrl.includes('/feed')) {
      const domain = host.replace(/^www\./, '');
      name = domain.split('.')[0].toUpperCase();
      finalUrl = `https://news.google.com/rss/search?q=site:${domain}`;
    }

    return res.status(200).json({
      resolvedUrl: finalUrl,
      type: detectedType,
      name,
    });
  } catch (err) {
    const code = /invalid|json/i.test(err?.message || '') ? 400 : /denied|forbidden/i.test(err?.message || '') ? 403 : 500;
    return res.status(code).json({ error: err?.message || 'Channel resolution failed' });
  }
}
