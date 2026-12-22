#!/usr/bin/env node
import { probeAllStations } from '../api/_lib/radioProbe.js';

const jsonMode = process.argv.includes('--json');

const report = await probeAllStations({ timeoutMs: 8000 });

if (jsonMode) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`Nepal FM Radio Health Check — ${report.checkedAt}\n`);
  const rows = [];
  for (const station of report.stations) {
    for (const s of station.streams) {
      rows.push({
        station: `${station.id} (${station.freq})`,
        stream: s.label,
        proto: s.isHttps ? 'HTTPS' : 'HTTP!',
        status: s.ok ? `OK ${s.status}` : `FAIL (${s.error})`,
        kbps: s.bitrateKbps ?? '-',
        ms: s.latencyMs,
        acao: s.acao || '-',
        icyName: s.icyName || '-',
      });
    }
  }
  console.table(rows);
}

const failingStations = report.stations.filter((s) => !s.ok);
if (failingStations.length > 0) {
  if (!jsonMode) {
    console.error(
      `\nERROR: ${failingStations.length} station(s) have no working HTTPS stream: ` +
      failingStations.map((s) => s.id).join(', ')
    );
  }
  process.exitCode = 1;
} else if (!jsonMode) {
  const degraded = report.stations.flatMap((s) =>
    s.streams.filter((r) => !r.ok || !r.isHttps).map((r) => `${s.id}/${r.label}: ${r.error || 'non-HTTPS'}`)
  );
  if (degraded.length > 0) {
    console.warn(`\nWARNING: Degraded fallback stream(s):\n- ${degraded.join('\n- ')}`);
  }
  console.log(`\nPASS: All ${report.stations.length} stations have at least one working HTTPS stream.`);
}
