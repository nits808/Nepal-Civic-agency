import { probeAllStations } from './_lib/radioProbe.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  try {
    const budgetPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Radio status probe timeout')), 8500)
    );
    const report = await Promise.race([
      probeAllStations({ timeoutMs: 2500, stopOnFirstOk: true, hostPacingMs: 200 }),
      budgetPromise,
    ]);
    const stations = {};

    for (const s of report.stations) {
      stations[s.id] = {
        ok: s.ok,
        activeUrlIndex: s.activeUrlIndex,
        bitrateKbps: s.bitrateKbps,
        latencyMs: s.latencyMs,
      };
    }

    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    return res.status(200).json({
      checkedAt: report.checkedAt,
      stations,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Radio status check failed' });
  }
}
