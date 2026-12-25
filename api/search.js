import { getTursoClient } from './_lib/turso.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const q = String(req.query?.q || '').trim();
  if (!q) {
    return res.status(400).json({ error: 'q parameter required' });
  }

  try {
    const db = getTursoClient();
    const limit = Math.min(Math.max(parseInt(req.query?.limit, 10) || 50, 1), 200);
    const tokens = q.split(/\s+/).filter((t) => t.length >= 2).slice(0, 6);
    if (tokens.length === 0) tokens.push(q);

    const whereClauses = tokens.map(() => '(title LIKE ? OR description LIKE ? OR source LIKE ? OR category LIKE ? OR province LIKE ?)');
    const args = [];
    for (const tok of tokens) {
      const like = `%${tok}%`;
      args.push(like, like, like, like, like);
    }
    args.push(limit);

    const sql = `SELECT * FROM articles WHERE ${whereClauses.join(' OR ')} ORDER BY date DESC LIMIT ?`;
    const result = await db.execute({ sql, args });

    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
    return res.status(200).json({
      results: result.rows,
      total: result.rows.length,
      query: q,
    });
  } catch (err) {
    console.error('Search error:', err);
    return res.status(500).json({ error: 'Search failed' });
  }
}
