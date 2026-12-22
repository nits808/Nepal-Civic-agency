// ═══════════════════════════════════════════════════════════════
// Shared Radio Stream Probe Helper (pure ESM, zero extra deps)
// IMPORTANT:
//  - Never send a `Range` header (Zeno/SurferNetwork returns 401).
//  - Always send a browser-like `User-Agent` (some hosts reject empty UA).
//  - Cancel the response reader immediately after the first chunk.
// ═══════════════════════════════════════════════════════════════

import { NEPAL_FM_STATIONS } from '../../frontend/src/config/radioStations.js';

const PROBE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const VALID_CONTENT_TYPE_RE = /(audio\/|application\/ogg|mpegurl|octet-stream)/i;

function parseBitrate(icyBr, fallback) {
  if (icyBr) {
    const first = parseInt(String(icyBr).split(',')[0].trim(), 10);
    if (!Number.isNaN(first) && first > 0) return first;
  }
  return fallback ?? null;
}

export async function probeStreamUrl(stream, { timeoutMs = 8000 } = {}) {
  const startedAt = Date.now();
  const isHttps = typeof stream?.url === 'string' && stream.url.startsWith('https://');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);

  try {
    const res = await fetch(stream.url, {
      method: 'GET',
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        'User-Agent': PROBE_UA,
        Accept: 'audio/*,*/*;q=0.8',
      },
    });

    const contentType = res.headers.get('content-type') || '';
    const icyName = res.headers.get('icy-name') || null;
    const icyBr = res.headers.get('icy-br') || null;
    const acao = res.headers.get('access-control-allow-origin') || null;

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return {
        url: stream.url,
        label: stream.label,
        isHttps,
        ok: false,
        status: res.status,
        contentType,
        icyName,
        bitrateKbps: parseBitrate(icyBr, null),
        acao,
        latencyMs: Date.now() - startedAt,
        error: `HTTP ${res.status}`,
      };
    }

    if (!VALID_CONTENT_TYPE_RE.test(contentType)) {
      await res.body?.cancel().catch(() => {});
      return {
        url: stream.url,
        label: stream.label,
        isHttps,
        ok: false,
        status: res.status,
        contentType,
        icyName,
        bitrateKbps: parseBitrate(icyBr, null),
        acao,
        latencyMs: Date.now() - startedAt,
        error: `Unexpected content-type: ${contentType || 'none'}`,
      };
    }

    let bytesRead = 0;
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      try {
        const { value } = await reader.read();
        bytesRead = value?.byteLength || 0;
      } finally {
        await reader.cancel().catch(() => {});
      }
    }

    const ok = bytesRead > 0;
    return {
      url: stream.url,
      label: stream.label,
      isHttps,
      ok,
      status: res.status,
      contentType,
      icyName,
      bitrateKbps: parseBitrate(icyBr, null),
      acao,
      bytesRead,
      latencyMs: Date.now() - startedAt,
      error: ok ? null : 'Empty stream payload',
    };
  } catch (err) {
    const timedOut = err?.name === 'AbortError';
    return {
      url: stream.url,
      label: stream.label,
      isHttps,
      ok: false,
      status: 0,
      contentType: '',
      icyName: null,
      bitrateKbps: null,
      acao: null,
      bytesRead: 0,
      latencyMs: Date.now() - startedAt,
      error: timedOut ? `Timeout after ${timeoutMs}ms` : (err?.message || 'Network error'),
    };
  } finally {
    clearTimeout(timer);
    ctrl.abort();
  }
}

function getHostname(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return url;
  }
}

export async function probeAllStations({ timeoutMs = 8000, stopOnFirstOk = false, hostPacingMs = 200 } = {}) {
  const checkedAt = new Date().toISOString();

  // Group stations by primary hostname so we never burst multiple concurrent
  // connections to the same streaming host (e.g. SoftNEP returns 503 on bursts).
  const byHost = new Map();
  for (const station of NEPAL_FM_STATIONS) {
    const host = getHostname(station.streams[0]?.url || station.id);
    if (!byHost.has(host)) byHost.set(host, []);
    byHost.get(host).push(station);
  }

  const resultsById = new Map();

  await Promise.all(
    Array.from(byHost.values()).map(async (hostStations) => {
      for (let sIdx = 0; sIdx < hostStations.length; sIdx++) {
        const station = hostStations[sIdx];
        const results = [];
        for (let i = 0; i < station.streams.length; i++) {
          if ((sIdx > 0 || i > 0) && hostPacingMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, hostPacingMs));
          }
          const r = await probeStreamUrl(station.streams[i], { timeoutMs });
          results.push(r);
          if (stopOnFirstOk && r.ok && r.isHttps) break;
        }

        const httpsOkIdx = results.findIndex((r) => r.ok && r.isHttps);
        const anyOkIdx = results.findIndex((r) => r.ok);
        const activeIdx = httpsOkIdx >= 0 ? httpsOkIdx : anyOkIdx;
        const active = activeIdx >= 0 ? results[activeIdx] : null;

        resultsById.set(station.id, {
          id: station.id,
          name: station.name,
          freq: station.freq,
          ok: httpsOkIdx >= 0,
          anyOk: anyOkIdx >= 0,
          activeUrlIndex: activeIdx >= 0 ? activeIdx : 0,
          bitrateKbps: active?.bitrateKbps || station.bitrateKbps || null,
          latencyMs: active?.latencyMs ?? null,
          icyName: active?.icyName ?? null,
          streams: results,
        });
      }
    })
  );

  // Preserve original station ordering
  const stationResults = NEPAL_FM_STATIONS.map((s) => resultsById.get(s.id));
  return { checkedAt, stations: stationResults };
}
