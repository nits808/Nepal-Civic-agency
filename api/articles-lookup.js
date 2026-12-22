import { getTursoClient } from './_lib/turso.js';
import { computeSourceHash } from './_lib/translator.js';

function isMissingTranslationsError(err) {
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('article_translations') || msg.includes('no such table');
}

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
    const articles = articlesRes.rows.map(a => {
      const { _t_title_ne, _t_description_ne, _t_source_hash, ...rest } = a;
      const expectedHash = computeSourceHash(a.title, a.description);
      const validTranslation = Boolean(
        _t_title_ne &&
        (!_t_source_hash || _t_source_hash === expectedHash)
      );

      const mins = Math.floor((now - new Date(a.date).getTime()) / 60000);
      let timeAgo = 'recently';
      if (!isNaN(mins) && mins >= 0) {
        if (mins < 1) timeAgo = 'just now';
        else if (mins < 60) timeAgo = `${mins}m ago`;
        else if (mins < 1440) timeAgo = `${Math.floor(mins / 60)}h ago`;
        else timeAgo = `${Math.floor(mins / 1440)}d ago`;
      }

      let cleanDesc = (a.description || '')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .trim();
      if (!cleanDesc || cleanDesc === a.source || cleanDesc.includes('news.google.com') || cleanDesc.length < 15) {
        cleanDesc = `${(a.title || '').split(' - ')[0].trim()} — Read full coverage on ${a.source || 'News'}.`;
      }

      return {
        ...rest,
        description: cleanDesc,
        title_ne: validTranslation ? _t_title_ne : null,
        description_ne: validTranslation ? (_t_description_ne || null) : null,
        timeAgo,
        imageUrl: a.og_image || a.image_url || `/images/${a.category || 'politics'}-fallback.svg`,
        hasRealImage: !!(a.og_image || a.image_url),
      };
    });

    const foundIdSet = new Set(articles.map(a => a.id));
    const missing_ids = cleanIds.filter(id => !foundIdSet.has(id));

    return res.status(200).json({
      ok: true,
      count: articles.length,
      articles,
      missing_ids
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
}
