import { getTursoClient } from './_lib/turso.js';
import { computeSentimentReport } from '../backend/sentiment.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  try {
    const db = getTursoClient();
    const limit = Math.min(Math.max(parseInt(req.query?.limit, 10) || 400, 1), 800);
    const province = req.query?.province || undefined;
    const category = req.query?.category || undefined;

    let sql = 'SELECT * FROM articles WHERE 1=1';
    const args = [];
    if (province) {
      sql += ' AND province = ?';
      args.push(province);
    }
    if (category) {
      sql += ' AND category = ?';
      args.push(category);
    }
    sql += ' ORDER BY date DESC LIMIT ?';
    args.push(limit);

    const articlesRes = await db.execute({ sql, args });
    const report = computeSentimentReport(articlesRes.rows);

    res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300');
    return res.status(200).json(report);
  } catch (err) {
    console.error('Sentiment error:', err);
    return res.status(500).json({ error: 'Sentiment computation failed' });
  }
}
