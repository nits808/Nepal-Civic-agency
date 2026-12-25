import { getTursoClient } from './_lib/turso.js';
import { fetchProjectCoverageFromDb, fetchStoryTimelinesFromDb } from './_lib/projectMatcher.js';

const PROJECT_COVERAGE_TTL_MS = 10 * 60 * 1000;
const coverageCache = new Map();

function parseBody(req) {
  const raw = req?.body;
  if (raw === undefined || raw === null) return { ok: true, data: {} };
  if (typeof raw === 'string') {
    if (!raw.trim()) return { ok: true, data: {} };
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: 'JSON body must be an object' };
      }
      return { ok: true, data: parsed };
    } catch {
      return { ok: false, error: 'Invalid JSON body' };
    }
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return { ok: true, data: raw };
  }
  return { ok: false, error: 'Invalid request body' };
}

function getCacheKey(projects) {
  const url = process.env.TURSO_DATABASE_URL?.trim() || 'no-db';
  const ids = projects.map((p) => `${p?.id}:${Array.isArray(p?.phrases) ? p.phrases.length : 0}`).sort().join('|');
  return `${url}::${ids}`;
}

export function createSearchHandler({ getDb = () => getTursoClient() } = {}) {
  return async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }

    // Batch project coverage OR multi-day story timeline lookup over the full Turso archive
    if (req.method === 'POST') {
      const parsed = parseBody(req);
      if (!parsed.ok) {
        return res.status(400).json({ ok: false, error: parsed.error });
      }
      const { mode, projects, topics } = parsed.data;
      if (mode === 'timelines') {
        if (!Array.isArray(topics) || topics.length === 0) {
          return res.status(400).json({ ok: false, error: 'Expected { mode: "timelines", topics: [...] }' });
        }
        const url = process.env.TURSO_DATABASE_URL?.trim() || 'no-db';
        const key = `tl::${url}::${topics.map((t) => `${t?.id}:${(t?.tokens || []).join(',')}`).sort().join('|')}`;
        const cached = coverageCache.get(key);
        if (cached && Date.now() - cached.ts < PROJECT_COVERAGE_TTL_MS) {
          res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
          return res.status(200).json({ ...cached.payload, cached: true });
        }
        try {
          const db = getDb();
          if (!db) return res.status(503).json({ ok: false, error: 'Database unavailable' });
          const result = await fetchStoryTimelinesFromDb(db, topics);
          const payload = { ok: true, ...result, timestamp: new Date().toISOString() };
          if (coverageCache.size > 40) coverageCache.clear();
          coverageCache.set(key, { ts: Date.now(), payload });
          res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
          return res.status(200).json(payload);
        } catch (err) {
          console.error('Story timelines search error:', err);
          return res.status(500).json({ ok: false, error: 'Story timeline lookup failed' });
        }
      }
      if (mode !== 'projects' || !Array.isArray(projects) || projects.length === 0) {
        return res.status(400).json({
          ok: false,
          error: 'Expected { mode: "projects", projects: [...] }',
        });
      }

      const key = getCacheKey(projects);
      const cached = coverageCache.get(key);
      if (cached && Date.now() - cached.ts < PROJECT_COVERAGE_TTL_MS) {
        res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
        return res.status(200).json({ ...cached.payload, cached: true });
      }

      try {
        const db = getDb();
        if (!db) {
          return res.status(503).json({ ok: false, error: 'Database unavailable' });
        }
        const coverage = await fetchProjectCoverageFromDb(db, projects);
        const payload = {
          ok: true,
          ...coverage,
          timestamp: new Date().toISOString(),
        };
        if (coverageCache.size > 30) coverageCache.clear();
        coverageCache.set(key, { ts: Date.now(), payload });
        res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
        return res.status(200).json(payload);
      } catch (err) {
        console.error('Project coverage search error:', err);
        return res.status(500).json({ ok: false, error: 'Project coverage lookup failed' });
      }
    }

    const q = String(req.query?.q || '').trim();
    if (!q) {
      return res.status(400).json({ error: 'q parameter required' });
    }

    try {
      const db = getDb();
      const limit = Math.min(Math.max(parseInt(req.query?.limit, 10) || 50, 1), 200);
      const matchMode = String(req.query?.match || '').toLowerCase() === 'all' ? 'AND' : 'OR';
      const tokens = q.split(/\s+/).filter((t) => t.length >= 2).slice(0, 6);
      if (tokens.length === 0) tokens.push(q);

      const whereClauses = tokens.map(() => '(title LIKE ? OR description LIKE ? OR source LIKE ? OR category LIKE ? OR province LIKE ?)');
      const args = [];
      for (const tok of tokens) {
        const like = `%${tok}%`;
        args.push(like, like, like, like, like);
      }
      args.push(limit);

      const sql = `SELECT * FROM articles WHERE ${whereClauses.join(` ${matchMode} `)} ORDER BY date DESC LIMIT ?`;
      const result = await db.execute({ sql, args });

      res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
      return res.status(200).json({
        results: result.rows,
        total: result.rows.length,
        query: q,
        match: matchMode.toLowerCase(),
      });
    } catch (err) {
      console.error('Search error:', err);
      return res.status(500).json({ error: 'Search failed' });
    }
  };
}

export default createSearchHandler();
