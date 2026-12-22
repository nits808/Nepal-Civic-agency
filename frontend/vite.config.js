import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { probeAllStations } from '../api/_lib/radioProbe.js';
import { safeFetch } from '../api/_lib/safeFetch.js';
import { resolveOgImage } from '../api/_lib/ogImage.js';

const RADIO_CACHE_MS = 5 * 60 * 1000;
let radioStatusCache = { ts: 0, payload: null };

const radioStatusPlugin = () => ({
  name: 'radio-status',
  configureServer(server) {
    server.middlewares.use('/api/radio-status', async (_req, res) => {
      try {
        if (!radioStatusCache.payload || Date.now() - radioStatusCache.ts > RADIO_CACHE_MS) {
          const report = await probeAllStations({ timeoutMs: 2500, stopOnFirstOk: true, hostPacingMs: 200 });
          const stations = {};
          for (const s of report.stations) {
            stations[s.id] = {
              ok: s.ok,
              activeUrlIndex: s.activeUrlIndex,
              bitrateKbps: s.bitrateKbps,
              latencyMs: s.latencyMs,
            };
          }
          radioStatusCache = {
            ts: Date.now(),
            payload: { checkedAt: report.checkedAt, stations },
          };
        }
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.statusCode = 200;
        res.end(JSON.stringify(radioStatusCache.payload));
      } catch (err) {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: err?.message || 'Radio status check failed' }));
      }
    });
  },
});

const rssProxyPlugin = () => ({
  name: 'rss-proxy',
  configureServer(server) {
    server.middlewares.use('/api/rss', async (req, res) => {
      try {
        const reqUrl = new URL(req.url, `http://${req.headers.host}`);
        const targetUrl = reqUrl.searchParams.get('url');
        const mode = reqUrl.searchParams.get('mode');
        if (!targetUrl) {
          res.statusCode = 400;
          return res.end('Missing url parameter');
        }

        if (mode === 'og') {
          try {
            const imageUrl = await resolveOgImage(targetUrl, { timeoutMs: 5500 });
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.statusCode = 200;
            return res.end(JSON.stringify({ ok: Boolean(imageUrl), imageUrl: imageUrl || null }));
          } catch {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.statusCode = 200;
            return res.end(JSON.stringify({ ok: false, imageUrl: null }));
          }
        }

        let parsed;
        try {
          parsed = new URL(targetUrl);
        } catch {
          res.statusCode = 400;
          return res.end('Invalid URL');
        }

        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          res.statusCode = 403;
          return res.end('Forbidden protocol');
        }

        const host = parsed.hostname.toLowerCase();
        if (
          host === 'localhost' ||
          host === '127.0.0.1' ||
          host === '::1' ||
          host.startsWith('10.') ||
          host.startsWith('192.168.') ||
          host.startsWith('169.254.') ||
          /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host)
        ) {
          res.statusCode = 403;
          return res.end('Access to private network denied');
        }

        const fetchRes = await safeFetch(
          targetUrl,
          {
            headers: {
              'User-Agent': 'Mozilla/5.0 (compatible; NCIG-Bot/4.0)',
              Accept: 'application/rss+xml, application/xml, text/xml, application/atom+xml, application/json, text/plain;q=0.8',
            },
            signal: AbortSignal.timeout(8000),
          },
          { maxRedirects: 3, maxBytes: 2 * 1024 * 1024 }
        );

        const contentType = fetchRes.headers.get('content-type') || 'application/xml';
        const allowedHeader = /(xml|rss|atom|json|text\/plain)/i.test(contentType);

        const arrayBuffer = await fetchRes.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);

        let outContentType = contentType;
        if (!allowedHeader) {
          const head = buffer.subarray(0, 512).toString('utf8');
          if (/^(\uFEFF)?\s*(<\?xml|<rss|<feed|<rdf:RDF)\b/i.test(head)) {
            outContentType = 'application/xml; charset=utf-8';
          } else {
            res.statusCode = 415;
            return res.end('Unsupported upstream content type');
          }
        }

        res.setHeader('Content-Type', outContentType);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.statusCode = fetchRes.status;
        res.end(buffer);
      } catch (err) {
        res.statusCode = 500;
        res.end('Proxy Error: ' + err.message);
      }
    });
  },
});

export default defineConfig({
  plugins: [react(), rssProxyPlugin(), radioStatusPlugin()],
  server: {
    port: 5173,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true,
      },
      '/bundles': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://127.0.0.1:4000',
        ws: true,
      },
    },
  },
});
