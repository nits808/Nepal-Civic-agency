import { getTursoClient } from './_lib/turso.js';
import { safeFetch } from './_lib/safeFetch.js';
import { isEditorAuthorized } from './_lib/editorSession.js';
import { decodeHtmlEntities } from './_lib/articleText.js';
import crypto from 'crypto';

const MAX_RSS_BYTES = 2 * 1024 * 1024;
const MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;
const MAX_FUTURE_MS = 24 * 60 * 60 * 1000;

const PROVINCE_DEFAULT_DISTRICT = {
  'Province No. 1': 'Morang',
  'Koshi': 'Morang',
  'Madhesh': 'Dhanusha',
  'Bagmati': 'Kathmandu',
  'Gandaki': 'Kaski',
  'Lumbini': 'Rupandehi',
  'Karnali': 'Surkhet',
  'Sudurpashchim': 'Kailali',
  'National': 'Kathmandu',
  'International': 'International',
};

function cleanText(str) {
  if (!str) return '';
  return decodeHtmlEntities(
    String(str)
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function trimWordSafe(str, maxLen = 600) {
  const clean = cleanText(str);
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(' ');
  return (lastSpace > maxLen * 0.6 ? sliced.slice(0, lastSpace) : sliced).replace(/[,;:\-–—]+$/, '').trim();
}

function clampIsoDate(rawDate) {
  const now = Date.now();
  const pd = rawDate ? new Date(rawDate) : null;
  if (!pd || Number.isNaN(pd.getTime())) return new Date(now).toISOString();
  const ms = pd.getTime();
  if (ms < now - MAX_AGE_MS || ms > now + MAX_FUTURE_MS) return new Date(now).toISOString();
  return pd.toISOString();
}

function sanitizeImageUrl(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  if (/(pixel|spacer|1x1|blank|tracking)/i.test(trimmed)) return null;
  return trimmed;
}

const KEYWORDS = {
  disaster: ['flood','earthquake','landslide','disaster','fire','rescue','casualty','मृत्यु','बाढी','पहिरो','भूकम्प','दुर्घटना'],
  health: ['health','hospital','disease','covid','vaccine','medical','doctor','patient','स्वास्थ्य','अस्पताल','बिरामी','उपचार'],
  economy: ['economy','budget','trade','inflation','tax','bank','remittance','market','gold','share','अर्थतन्त्र','बजेट','बैंक','रेमिट्यान्स','सेयर'],
  politics: ['election','parliament','minister','government','vote','cabinet','party','oli','prachanda','deuba','राजनीति','मन्त्री','सरकार','निर्वाचन','संसद'],
  infrastructure: ['road','bridge','highway','airport','project','hydro','electricity','construction','सडक','पुल','विद्युत','आयोजना','विमानस्थल'],
  technology: ['tech','ai','software','telecom','digital','startup','technology','app','cyber','प्रविधि','इन्टरनेट','दूरसञ्चार'],
  sports: ['cricket','football','sports','match','score','league','खेलकुद','क्रिकेट','फुटबल'],
};

function classify(text) {
  const t = (text || '').toLowerCase();
  for (const [cat, kws] of Object.entries(KEYWORDS)) {
    if (kws.some(k => t.includes(k))) return cat;
  }
  return 'politics';
}

function getTimeAgo(isoDate) {
  const mins = Math.floor((Date.now() - new Date(isoDate).getTime()) / 60000);
  if (isNaN(mins) || mins < 0) return 'just now';
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h ago`;
  return `${Math.floor(mins / 1440)}d ago`;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const db = getTursoClient();

  if (req.method === 'GET') {
    try {
      const result = await db.execute("SELECT * FROM sources WHERE status = 'active' ORDER BY tier ASC, name ASC");
      return res.status(200).json({ sources: result.rows, total: result.rows.length });
    } catch (err) {
      console.error('Sources GET error:', err);
      return res.status(500).json({ error: 'Failed to load sources' });
    }
  }

  if (req.method === 'POST') {
    if (!isEditorAuthorized(req)) {
      return res.status(401).json({ error: 'Unauthorized — editor sign-in required.' });
    }
    try {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body || '{}'); } catch { return res.status(400).json({ error: 'Invalid JSON body' }); }
      }
      const { url, name, province = 'National', type = 'media', tier = 4 } = body || {};
      if (!url) return res.status(400).json({ error: 'URL required' });

      let finalUrl = url.trim();
      let detectedType = type;
      let sourceName = name;
      let homepage = finalUrl;

      // 1. Resolve Clean Homepage Domain
      try {
        const parsed = new URL(finalUrl);
        if (parsed.hostname.includes('youtube.com') || parsed.hostname.includes('youtu.be')) {
          if (parsed.pathname.startsWith('/@')) {
            homepage = `https://www.youtube.com/${parsed.pathname.split('/')[1]}`;
          } else if (parsed.pathname.startsWith('/channel/')) {
            homepage = `https://www.youtube.com/channel/${parsed.pathname.split('/')[2]}`;
          } else {
            homepage = 'https://www.youtube.com';
          }
        } else {
          homepage = `${parsed.protocol}//${parsed.host}`;
        }
      } catch (e) {}

      // 2. YouTube Channel Resolution
      if (finalUrl.includes('youtube.com/') || finalUrl.includes('youtu.be/')) {
        detectedType = 'tv';
        if (!finalUrl.includes('videos.xml')) {
          try {
            const ytRes = await safeFetch(finalUrl, {
              headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
              signal: AbortSignal.timeout(6000)
            });
            const html = await ytRes.text();
            const channelIdMatch = html.match(/channel_id=([a-zA-Z0-9_-]+)/) ||
                                   html.match(/"channelId":"(UC[a-zA-Z0-9_-]+)"/) ||
                                   html.match(/"externalId":"(UC[a-zA-Z0-9_-]+)"/) ||
                                   html.match(/"browseId":"(UC[a-zA-Z0-9_-]+)"/) ||
                                   html.match(/itemprop="channelId" content="(UC[a-zA-Z0-9_-]+)"/);
            if (channelIdMatch) {
              const chId = channelIdMatch[1];
              finalUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${chId}`;
              if (!homepage.includes('/channel/') && !homepage.includes('/@')) {
                homepage = `https://www.youtube.com/channel/${chId}`;
              }
            }
            if (!sourceName) {
              const titleMatch = html.match(/<meta property="og:title" content="([^"]+)">/);
              if (titleMatch) sourceName = titleMatch[1].replace(/ - YouTube$/, '').trim();
            }
          } catch (e) {}
        }
      } else if (!finalUrl.includes('.xml') && !finalUrl.includes('/rss') && !finalUrl.includes('/feed')) {
        // 3. Web News Portal Resolution: Try direct /feed or /rss first, fallback to Google News with when:7d
        try {
          const u = new URL(finalUrl);
          const domain = u.hostname.replace(/^www\./, '');
          if (!sourceName) sourceName = domain.split('.')[0].toUpperCase();

          let discoveredFeed = false;
          for (const path of ['/feed', '/rss', '/feed.xml', '/rss.xml', '/s/rss']) {
            try {
              const testRss = await safeFetch(`${homepage}${path}`, {
                headers: { 'User-Agent': 'Mozilla/5.0' },
                signal: AbortSignal.timeout(3000)
              });
              if (testRss.ok) {
                const text = await testRss.text();
                if (text.includes('<rss') || text.includes('<feed') || text.includes('<xml')) {
                  finalUrl = `${homepage}${path}`;
                  discoveredFeed = true;
                  break;
                }
              }
            } catch (e) {}
          }

          if (!discoveredFeed) {
            finalUrl = `https://news.google.com/rss/search?q=site:${domain}+when:7d&hl=en-NP&gl=NP&ceid=NP:en`;
          }
        } catch (e) {}
      }

      if (!sourceName) {
        try { sourceName = new URL(finalUrl).hostname.replace(/^www\./, ''); } catch (e) { sourceName = 'New Source'; }
      }

      const id = `src_${crypto.createHash('md5').update(finalUrl.toLowerCase()).digest('hex').slice(0, 12)}`;

      // Save source to Turso
      await db.execute({
        sql: `INSERT INTO sources (id, name, type, tier, province, url, fb, website, verified, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            type = excluded.type,
            tier = excluded.tier,
            province = excluded.province,
            url = excluded.url,
            website = excluded.website,
            status = excluded.status`,
        args: [id, sourceName, detectedType, parseInt(tier) || 4, province, finalUrl, null, homepage, 0, 'active']
      });

      // 4. Immediately Ingest Articles for this source on the spot
      let ingestedCount = 0;
      try {
        const feedRes = await safeFetch(finalUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)',
            'Accept': 'application/rss+xml, application/xml, text/xml, */*'
          },
          signal: AbortSignal.timeout(8000)
        }, { maxRedirects: 3, maxBytes: MAX_RSS_BYTES });
        const feedAb = await feedRes.arrayBuffer();
        const xml = feedAb.byteLength <= MAX_RSS_BYTES ? Buffer.from(feedAb).toString('utf8') : '';
        const items = xml ? (xml.match(/<item[\s\S]*?<\/item>/gi) || xml.match(/<entry[\s\S]*?<\/entry>/gi) || []) : [];

        for (const raw of items.slice(0, 30)) {
          const titleM = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
          const linkM = raw.match(/<link[^>]+href=["']([^"']+)["']/i) || raw.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
          const descM = raw.match(/<description[^>]*>([\s\S]*?)<\/description>/i) || raw.match(/<summary[^>]*>([\s\S]*?)<\/summary>/i);
          const dateM = raw.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) || raw.match(/<published[^>]*>([\s\S]*?)<\/published>/i) || raw.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i);

          let title = cleanText(titleM ? titleM[1] : '');
          let link = cleanText(linkM ? (linkM[1] || linkM[2]) : '');
          let desc = trimWordSafe(descM ? descM[1] : '', 600);
          let rawDate = dateM ? dateM[1].trim() : '';
          const isoDate = clampIsoDate(rawDate);

          if (!desc || desc === sourceName || desc.includes('news.google.com') || desc.length < 15) {
            const cleanT = title.split(' - ')[0].trim();
            desc = `${cleanT} — Coverage by ${sourceName}.`;
          }

          if (!title || !link) continue;

          // Extract and validate image URL
          let imageUrl = null;
          const thumbM = raw.match(/media:thumbnail[^>]+url=["']([^"']+)["']/i) ||
                         raw.match(/media:content[^>]+url=["']([^"']+)["']/i) ||
                         raw.match(/<enclosure[^>]+url=["']([^"']+)["']/i) ||
                         raw.match(/<img[^>]+src=["']([^"']+)["']/i);
          if (thumbM) imageUrl = sanitizeImageUrl(thumbM[1]);
          if (!imageUrl && link.includes('youtube.com/watch')) {
            const ytId = link.match(/v=([a-zA-Z0-9_-]+)/)?.[1];
            if (ytId) imageUrl = `https://img.youtube.com/vi/${ytId}/hqdefault.jpg`;
          }

          const articleId = crypto.createHash('md5').update(link || title).digest('hex');
          const category = classify(`${title} ${desc}`);
          const timeAgo = getTimeAgo(isoDate);
          const defaultDistrict = PROVINCE_DEFAULT_DISTRICT[province] || 'Kathmandu';

          await db.execute({
            sql: `INSERT INTO articles (
              id, title, link, description, category, district, province,
              date, time_ago, source, feed_type, image_url, has_real_image, og_image, fetched_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              title = excluded.title,
              description = excluded.description,
              category = excluded.category,
              province = excluded.province,
              date = excluded.date,
              time_ago = excluded.time_ago`,
            args: [
              articleId, title, link, desc, category, defaultDistrict, province || 'National',
              isoDate, timeAgo, sourceName, detectedType || 'media', imageUrl, imageUrl ? 1 : 0, imageUrl, Math.floor(Date.now() / 1000)
            ]
          });
          ingestedCount++;
        }
      } catch (ingestErr) {
        console.warn('Immediate feed ingestion warning:', ingestErr.message);
      }

      return res.status(200).json({
        ok: true,
        message: `✓ Added "${sourceName}" and immediately ingested ${ingestedCount} articles!`,
        source: { id, name: sourceName, type: detectedType, province, tier, url: finalUrl, website: homepage },
        ingestedCount
      });
    } catch (err) {
      console.error('Sources POST error:', err);
      return res.status(500).json({ error: 'Failed to add source' });
    }
  }

  if (req.method === 'DELETE') {
    if (!isEditorAuthorized(req)) {
      return res.status(401).json({ error: 'Unauthorized — editor sign-in required.' });
    }
    try {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body || '{}'); } catch { body = {}; }
      }
      const id = String(body?.id || req.query?.id || '').trim();
      if (!id) return res.status(400).json({ error: 'Source id required' });
      const delRes = await db.execute({
        sql: "UPDATE sources SET status = 'archived' WHERE id = ? AND status != 'archived'",
        args: [id],
      });
      if ((delRes?.rowsAffected || 0) === 0) {
        return res.status(404).json({ error: 'Source not found' });
      }
      return res.status(200).json({ ok: true, id });
    } catch (err) {
      console.error('Sources DELETE error:', err);
      return res.status(500).json({ error: 'Failed to remove source' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
