import { getTursoClient } from './_lib/turso.js';
import { mapArticleRow, isMissingTranslationsError } from './_lib/articleMapper.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  // Parse IDs from POST body or GET query (?article_ids=... or ?ids=...)
  let article_ids = [];
  if (req.method === 'POST') {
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
    article_ids = body.article_ids || body.ids;
  } else if (req.method === 'GET') {
    const qIds = req.query.article_ids || req.query.ids;
    if (typeof qIds === 'string') {
      article_ids = qIds.split(',').map(s => s.trim());
    } else if (Array.isArray(qIds)) {
      article_ids = qIds;
    }
  } else {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!Array.isArray(article_ids) || article_ids.length === 0) {
    return res.status(400).json({ error: 'article_ids must be a non-empty array of strings' });
  }

  const cleanIds = [...new Set(article_ids.filter(id => typeof id === 'string' && id.trim()))].slice(0, 100);
  if (cleanIds.length === 0) {
    return res.status(400).json({ error: 'No valid article IDs provided' });
  }

  try {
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
    const articles = articlesRes.rows.map(a => mapArticleRow(a, now));

    const foundIdSet = new Set(articles.map(a => a.id));
    const missing_ids = cleanIds.filter(id => !foundIdSet.has(id));

    return res.status(200).json({
      ok: true,
      count: articles.length,
      articles,
      missing_ids
    });
  } catch (err) {
    console.error('Articles lookup error:', err);
    return res.status(500).json({ ok: false, error: 'Failed to look up articles' });
  }
}
