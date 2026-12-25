import { getTursoClient } from './_lib/turso.js';
import { mapArticleRow, isMissingTranslationsError } from './_lib/articleMapper.js';

const ARCHIVE_STATS_TTL_MS = 5 * 60 * 1000;
let archiveStatsCache = { ts: 0, url: '', data: null };

async function getArchiveStats(db) {
  const url = process.env.TURSO_DATABASE_URL?.trim() || '';
  if (url && archiveStatsCache.url === url && archiveStatsCache.data && Date.now() - archiveStatsCache.ts < ARCHIVE_STATS_TTL_MS) {
    return archiveStatsCache.data;
  }
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
    const [totalRes, catRes, provRes, dayRes] = await Promise.all([
      db.execute('SELECT COUNT(*) AS total FROM articles'),
      db.execute('SELECT category, COUNT(*) AS count FROM articles GROUP BY category'),
      db.execute('SELECT province, COUNT(*) AS count FROM articles GROUP BY province'),
      db.execute({
        sql: 'SELECT substr(date, 1, 10) AS day, COUNT(*) AS count FROM articles WHERE date >= ? GROUP BY day ORDER BY day ASC',
        args: [sevenDaysAgo],
      }),
    ]);
    const total = Number(totalRes?.rows?.[0]?.total || 0);
    const byCategory = {};
    for (const r of (catRes?.rows || [])) {
      if (r.category) byCategory[String(r.category)] = Number(r.count || 0);
    }
    const byProvince = {};
    for (const r of (provRes?.rows || [])) {
      if (r.province) byProvince[String(r.province)] = Number(r.count || 0);
    }
    const byDay = (dayRes?.rows || [])
      .filter((r) => r.day && /^\d{4}-\d{2}-\d{2}$/.test(String(r.day)))
      .map((r) => ({ day: String(r.day), count: Number(r.count || 0) }));
    const data = { total, byCategory, byProvince, byDay };
    if (url && total > 0) {
      archiveStatsCache = { ts: Date.now(), url, data };
    }
    return data;
  } catch {
    return null;
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  // Handle POST /api/articles or /api/articles/lookup (Batch ID Lookup)
  if (req.method === 'POST') {
    try {
      let body = req.body;
      if (typeof body === 'string') {
        try {
          body = JSON.parse(body || '{}');
        } catch {
          return res.status(400).json({ ok: false, error: 'Invalid JSON body' });
        }
      } else {
        body = body || {};
      }
      const article_ids = body.article_ids || body.ids;

      if (!Array.isArray(article_ids) || article_ids.length === 0) {
        return res.status(400).json({ error: 'article_ids must be a non-empty array of strings' });
      }

      const cleanIds = [...new Set(article_ids.filter(id => typeof id === 'string' && id.trim()))].slice(0, 100);
      if (cleanIds.length === 0) {
        return res.status(400).json({ error: 'No valid article IDs provided' });
      }

      const db = getTursoClient();
      const placeholders = cleanIds.map(() => '?').join(', ');
      let articlesRes;
      try {
        articlesRes = await db.execute({
          sql: `SELECT a.*, t.title_ne AS _t_title_ne, t.description_ne AS _t_description_ne, t.source_hash AS _t_source_hash
                FROM articles a
                LEFT JOIN article_translations t ON a.id = t.article_id
                WHERE a.id IN (${placeholders})`,
          args: cleanIds
        });
      } catch (joinErr) {
        if (!isMissingTranslationsError(joinErr)) throw joinErr;
        articlesRes = await db.execute({
          sql: `SELECT * FROM articles WHERE id IN (${placeholders})`,
          args: cleanIds
        });
      }

      const now = Date.now();
      const enriched = articlesRes.rows.map(a => mapArticleRow(a, now));

      const foundIdSet = new Set(enriched.map(a => a.id));
      const missing_ids = cleanIds.filter(id => !foundIdSet.has(id));

      return res.status(200).json({
        ok: true,
        count: enriched.length,
        articles: enriched,
        missing_ids
      });
    } catch (err) {
      console.error('Articles POST lookup error:', err);
      return res.status(500).json({ ok: false, error: 'Failed to look up articles' });
    }
  }

  const { limit = 800, offset = 0, category, province, search, source } = req.query;

  try {
    const db = getTursoClient();
    let whereClause = 'WHERE 1=1';
    const args = [];

    if (source) {
      whereClause += ' AND a.source = ?';
      args.push(source);
    }
    if (search) {
      whereClause += ' AND (a.title LIKE ? OR a.description LIKE ? OR a.source LIKE ?)';
      args.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (category) {
      whereClause += ' AND a.category = ?';
      args.push(category);
    }
    if (province) {
      whereClause += ' AND a.province = ?';
      args.push(province);
    }

    const parsedLimit = parseInt(limit, 10);
    const parsedOffset = parseInt(offset, 10);
    args.push(
      Math.min(Math.max(Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 800, 1), 1200),
      Math.max(Number.isFinite(parsedOffset) ? parsedOffset : 0, 0)
    );

    const joinQuery = `SELECT a.*, t.title_ne AS _t_title_ne, t.description_ne AS _t_description_ne, t.source_hash AS _t_source_hash
      FROM articles a
      LEFT JOIN article_translations t ON a.id = t.article_id
      ${whereClause} ORDER BY a.date DESC LIMIT ? OFFSET ?`;
    const plainQuery = `SELECT a.* FROM articles a ${whereClause} ORDER BY a.date DESC LIMIT ? OFFSET ?`;

    const fetchArticles = async () => {
      try {
        return await db.execute({ sql: joinQuery, args });
      } catch (joinErr) {
        if (!isMissingTranslationsError(joinErr)) throw joinErr;
        return await db.execute({ sql: plainQuery, args });
      }
    };

    const [articlesRes, statusRes, archiveStats] = await Promise.all([
      fetchArticles(),
      db.execute('SELECT * FROM feed_status ORDER BY feed_name'),
      getArchiveStats(db),
    ]);

    const now = Date.now();
    const enriched = articlesRes.rows.map(a => mapArticleRow(a, now));

    const statusMap = {};
    if (Array.isArray(statusRes.rows)) {
      statusRes.rows.forEach(r => {
        const key = r.feed_id || r.id;
        if (key) {
          statusMap[key] = {
            ok: r.status === 'ok' || r.ok === 1 || r.ok === true || (r.article_count || 0) > 0,
            count: r.article_count || 0,
            name: r.feed_name || r.name,
            type: r.feed_type || r.type
          };
        }
      });
    }

    res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=60');
    return res.status(200).json({
      articles: enriched,
      feedStatus: statusMap,
      total: enriched.length,
      archiveStats: archiveStats || null,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    console.error('Articles GET error:', err);
    return res.status(500).json({ error: 'Failed to load articles' });
  }
}
