import { probeAllStations } from './lib/radioProbe.js';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    return res.status(204).end();
  }

  try {
    const report = await probeAllStations({ timeoutMs: 4500, stopOnFirstOk: true });
    const stations = {};

    for (const s of report.stations) {
      stations[s.id] = {
        ok: s.ok,
        activeUrlIndex: s.activeUrlIndex,
        bitrateKbps: s.bitrateKbps,
        latencyMs: s.latencyMs,
      };
    }

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    return res.status(200).json({
      checkedAt: report.checkedAt,
      stations,
    });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Radio status check failed' });
  }
}
