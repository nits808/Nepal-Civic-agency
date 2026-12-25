import { getTursoClient } from './_lib/turso.js';
import { clusterArticles } from '../backend/clustering.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  try {
    const db = getTursoClient();
    const limit = Math.min(Math.max(parseInt(req.query?.limit, 10) || 300, 1), 600);
    const thresholdRaw = parseFloat(req.query?.threshold);
    const threshold = Number.isFinite(thresholdRaw) ? Math.min(Math.max(thresholdRaw, 0.1), 0.9) : 0.35;
    const category = req.query?.category || undefined;

    let sql = 'SELECT * FROM articles WHERE 1=1';
    const args = [];
    if (category) {
      sql += ' AND category = ?';
      args.push(category);
    }
    sql += ' ORDER BY date DESC LIMIT ?';
    args.push(limit);

    const articlesRes = await db.execute({ sql, args });
    const now = Date.now();
    const enriched = articlesRes.rows.map((a) => {
      const mins = Math.floor((now - new Date(a.date).getTime()) / 60000);
      return {
        ...a,
        timeAgo: !Number.isNaN(mins) && mins >= 0
          ? mins < 1 ? 'just now'
          : mins < 60 ? `${mins}m ago`
          : mins < 1440 ? `${Math.floor(mins / 60)}h ago`
          : `${Math.floor(mins / 1440)}d ago`
          : 'recently',
        imageUrl: a.og_image || a.image_url || `/images/${a.category || 'politics'}-fallback.svg`,
        hasRealImage: !!(a.og_image || a.image_url),
      };
    });

    const clusters = clusterArticles(enriched, threshold);
    res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300');
    return res.status(200).json({
      clusters: clusters.slice(0, 100),
      total: clusters.length,
      multiSourceCount: clusters.filter((c) => c.sourceCount > 1).length,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Clusters error:', err);
    return res.status(500).json({ error: 'Clustering failed' });
  }
}
