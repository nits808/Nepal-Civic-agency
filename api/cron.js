import crypto from 'crypto';
import { RSS_FEEDS } from '../frontend/src/config/feeds.js';
import { normalizeProvinceName } from '../frontend/src/config/geography.js';
import { getTursoClient } from './_lib/turso.js';
import { safeFetch } from './_lib/safeFetch.js';
import { timingSafeKeyEquals } from './_lib/editorSession.js';
import { decodeHtmlEntities } from './_lib/articleText.js';

const MAX_FEED_BYTES = 2 * 1024 * 1024;
const MAX_DESC_CHARS = 600;
const MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;
const MAX_FUTURE_MS = 24 * 60 * 60 * 1000;
const CRON_TIME_BUDGET_MS = 8500;

function trimWordSafe(str, maxLen = MAX_DESC_CHARS) {
  const clean = decodeHtmlEntities(String(str || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(' ');
  return (lastSpace > maxLen * 0.6 ? sliced.slice(0, lastSpace) : sliced).replace(/[,;:\-–—]+$/, '').trim();
}

function clampArticleDate(rawDate) {
  const now = Date.now();
  const parsed = rawDate ? new Date(rawDate) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return new Date(now).toISOString();
  const ms = parsed.getTime();
  if (ms < now - MAX_AGE_MS || ms > now + MAX_FUTURE_MS) return new Date(now).toISOString();
  return parsed.toISOString();
}

const KEYWORDS = {
  disaster:       ['flood','earthquake','landslide','disaster','fire','rescue','casualty','avalanche','storm','मृत्यु','बाढी','पहिरो','भूकम्प'],
  health:         ['health','hospital','disease','covid','vaccine','medical','doctor','patient','dengue','स्वास्थ्य','अस्पताल','बिरामी'],
  economy:        ['economy','budget','trade','inflation','tax','bank','remittance','market','nrb','अर्थतन्त्र','बजेट','बैंक','रेमिट्यान्स'],
  politics:       ['election','parliament','minister','government','vote','cabinet','party','राजनीति','मन्त्री','सरकार','निर्वाचन'],
  infrastructure: ['road','bridge','highway','airport','project','hydro','electricity','railway','tunnel','सडक','पुल','विद्युत','आयोजना'],
  sports:         ['cricket','football','sports','match','tournament','league','खेलकुद','क्रिकेट','फुटबल'],
  education:      ['school','university','education','student','teacher','exam','scholarship','campus'],
  tourism:        ['tourism','tourist','trekking','everest','hotel','travel','heritage','himalaya'],
  environment:    ['environment','pollution','forest','climate','wildlife','conservation','carbon'],
  law:            ['court','justice','police','crime','arrest','judge','verdict','corruption','ciaa'],
  technology:     ['technology','startup','software','cyber','digital','internet','broadband','telecom'],
  international:  ['global','geopolitics','treaty','diplomacy','embassy','foreign','international'],
};

const PROV_KEYWORDS = {
  'Bagmati':        ['kathmandu', 'lalitpur', 'bhaktapur', 'chitwan', 'काठमाडौँ', 'ललितपुर', 'भक्तपुर', 'चितवन'],
  'Gandaki':        ['pokhara', 'kaski', 'gorkha', 'पोखरा', 'कास्की', 'गोरखा'],
  'Lumbini':        ['butwal', 'rupandehi', 'nepalgunj', 'dang', 'बुटवल', 'रुपन्देही', 'नेपालगन्ज', 'दाङ'],
  'Province No. 1': ['biratnagar', 'morang', 'jhapa', 'dharan', 'koshi', 'विराटनगर', 'झापा', 'धरान'],
  'Madhesh':        ['janakpur', 'birgunj', 'parsa', 'dhanusha', 'जनकपुर', 'वीरगन्ज', 'पर्सा'],
  'Karnali':        ['surkhet', 'jumla', 'सुर्खेत', 'जुम्ला'],
  'Sudurpashchim':  ['dhangadhi', 'kailali', 'धनगढी', 'कैलाली'],
};

function classify(text) {
  const t = (text || '').toLowerCase();
  for (const [cat, kws] of Object.entries(KEYWORDS)) {
    if (kws.some(k => t.includes(k))) return cat;
  }
  return 'politics';
}

function detectProvince(text, defaultProv = 'National') {
  const t = (text || '').toLowerCase();
  for (const [prov, kws] of Object.entries(PROV_KEYWORDS)) {
    if (kws.some(k => t.includes(k))) return prov;
  }
  return normalizeProvinceName(defaultProv) || 'National';
}

function extractTag(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return m ? m[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim() : '';
}

function parseFeedXml(xml, feed) {
  const items = [];
  const matches = [...xml.matchAll(/<(item|entry)([\s\S]*?)<\/(item|entry)>/gi)];

  for (const match of matches.slice(0, 20)) {
    const raw = match[0];
    let title = decodeHtmlEntities(extractTag(raw, 'title').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (!title || title.length < 5) continue;

    let link = extractTag(raw, 'link') ||
               raw.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1] ||
               raw.match(/<link>([^<]+)<\/link>/i)?.[1] || '';
    // Prefer href attribute for Atom entries
    const atomHref = raw.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1];
    if (atomHref) link = atomHref;

    let description = extractTag(raw, 'description') || extractTag(raw, 'summary') || '';
    let pubDate = extractTag(raw, 'pubDate') || extractTag(raw, 'published') || extractTag(raw, 'updated') || new Date().toISOString();

    let imageUrl = raw.match(/media:content[^>]+url=["']([^"']+)["']/i)?.[1] ||
                   raw.match(/media:thumbnail[^>]+url=["']([^"']+)["']/i)?.[1] ||
                   raw.match(/enclosure[^>]+url=["']([^"']+)["']/i)?.[1] ||
                   raw.match(/<img[^>]+src=["']([^"']+)["']/i)?.[1] || null;
    if (imageUrl && !/^https?:\/\//i.test(imageUrl)) imageUrl = null;

    const hash = crypto.createHash('md5').update(link || title).digest('hex');
    const id = hash;
    const cleanDesc = trimWordSafe(description, MAX_DESC_CHARS);
    const fullText = `${title} ${cleanDesc}`;
    const category = classify(fullText);
    const province = detectProvince(fullText, feed.province || 'National');
    const isoDate = clampArticleDate(pubDate);

    items.push({
      id,
      title,
      link,
      description: cleanDesc,
      category,
      district: feed.forceDistrict || 'Kathmandu',
      province,
      date: isoDate,
      time_ago: 'recently',
      source: feed.name,
      feed_type: feed.type || 'media',
      image_url: imageUrl,
      has_real_image: imageUrl ? 1 : 0
    });
  }
  return items;
}

async function fetchFeed(feed) {
  try {
    const res = await safeFetch(feed.url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) NCIG-Bot/4.0',
        'Accept': 'application/rss+xml, application/xml, text/xml, */*'
      },
      signal: AbortSignal.timeout(3500)
    });
    if (!res.ok) return { ok: false, items: [], error: `HTTP ${res.status}` };
    const ab = await res.arrayBuffer();
    if (ab.byteLength > MAX_FEED_BYTES) {
      return { ok: false, items: [], error: 'Feed response too large' };
    }
    const xml = Buffer.from(ab).toString('utf8');
    const items = parseFeedXml(xml, feed);
    return { ok: true, items, error: null };
  } catch (e) {
    return { ok: false, items: [], error: e?.message || 'Fetch error' };
  }
}

export default async function handler(req, res) {
  const cronSecret = process.env.CRON_SECRET?.trim() || '';
  const authHeader = String(req.headers?.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!cronSecret || !timingSafeKeyEquals(bearer, cronSecret)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized' });
  }

  const deadline = Date.now() + CRON_TIME_BUDGET_MS;

  try {
    const client = getTursoClient();

    let customSources = [];
    try {
      const srcRes = await client.execute("SELECT * FROM sources WHERE status = 'active'");
      customSources = srcRes.rows || [];
    } catch (_) {}

    // Deduplicate RSS_FEEDS vs Turso sources by id and normalized URL
    const seenIds = new Set();
    const seenUrls = new Set();
    const allFeeds = [];
    for (const f of [...RSS_FEEDS, ...customSources]) {
      const normUrl = String(f.url || '').trim().toLowerCase();
      if (!normUrl || seenIds.has(f.id) || seenUrls.has(normUrl)) continue;
      seenIds.add(f.id);
      seenUrls.add(normUrl);
      allFeeds.push(f);
    }

    let totalParsed = 0;
    let totalInserted = 0;
    let feedsCrawled = 0;

    const BATCH_SIZE = 16;
    for (let i = 0; i < allFeeds.length; i += BATCH_SIZE) {
      if (Date.now() >= deadline) break;
      const chunk = allFeeds.slice(i, i + BATCH_SIZE);
      feedsCrawled += chunk.length;
      const results = await Promise.all(chunk.map(async (f) => ({ feed: f, ...(await fetchFeed(f)) })));
      const articles = results.flatMap(r => r.items);
      totalParsed += articles.length;

      // Record feed_status for each crawled feed
      const statusStmts = results.map(r => ({
        sql: `INSERT INTO feed_status (feed_id, feed_name, feed_type, ok, article_count, last_fetched, error_msg)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(feed_id) DO UPDATE SET
                feed_name = excluded.feed_name,
                feed_type = excluded.feed_type,
                ok = excluded.ok,
                article_count = excluded.article_count,
                last_fetched = excluded.last_fetched,
                error_msg = excluded.error_msg`,
        args: [
          r.feed.id, r.feed.name, r.feed.type || 'media',
          r.ok ? 1 : 0, r.items.length, new Date().toISOString(), r.error,
        ],
      }));
      if (statusStmts.length > 0) {
        await client.batch(statusStmts, 'write').catch(() => {});
      }

      if (articles.length > 0) {
        const statements = articles.map(a => ({
          sql: `INSERT OR IGNORE INTO articles
                (id, title, link, description, category, district, province, date, time_ago, source, feed_type, image_url, has_real_image, fetched_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, unixepoch())`,
          args: [
            a.id, a.title, a.link, a.description, a.category, a.district,
            a.province, a.date, a.time_ago, a.source, a.feed_type,
            a.image_url, a.has_real_image
          ]
        }));

        try {
          const batchRes = await client.batch(statements, 'write');
          totalInserted += batchRes.filter(r => r.rowsAffected > 0).length;
        } catch (e) {
          console.error('Batch error:', e.message);
        }
      }
    }

    return res.status(200).json({
      ok: true,
      timestamp: new Date().toISOString(),
      feedsCrawled,
      totalFeeds: allFeeds.length,
      articlesParsed: totalParsed,
      newArticlesArchived: totalInserted
    });
  } catch (err) {
    console.error('Cron error:', err);
    return res.status(500).json({ ok: false, error: 'Cron ingestion failed' });
  }
}
