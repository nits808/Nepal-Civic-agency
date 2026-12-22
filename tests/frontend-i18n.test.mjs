import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');

const HAS_LATIN_RE = /[A-Za-z]/;
const HAS_DEVANAGARI_RE = /[\u0900-\u097F]/;
const HAS_DEVANAGARI_DIGITS_RE = /[०-९]/;

const NAMED_HTML_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  middot: '·',
  rarr: '→',
  larr: '←',
  times: '×',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
};

function decodeHtmlEntities(str) {
  return String(str || '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, code) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const cp = parseInt(code.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    if (code.startsWith('#')) {
      const cp = parseInt(code.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    return NAMED_HTML_ENTITIES[code.toLowerCase()] ?? m;
  });
}

function extractVisibleText(html) {
  const withoutScripts = String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ');
  const textOnly = withoutScripts.replace(/<[^>]+>/g, ' ');
  return decodeHtmlEntities(textOnly).replace(/\s+/g, ' ').trim();
}

function extractInputPlaceholders(html) {
  const out = [];
  const re = /\bplaceholder="([^"]*)"/gi;
  let m;
  while ((m = re.exec(String(html || ''))) !== null) {
    out.push(decodeHtmlEntities(m[1]));
  }
  return out;
}

function assertNoEnglishText(html, contextLabel) {
  const visible = extractVisibleText(html);
  const latinMatch = visible.match(/[A-Za-z][A-Za-z0-9\-']*/g);
  assert.ok(
    !latinMatch,
    `[${contextLabel}] Leftover English text in visible output: ${JSON.stringify(latinMatch?.slice(0, 12))}\nSample: ${visible.slice(0, 400)}`
  );
  for (const ph of extractInputPlaceholders(html)) {
    assert.ok(
      !HAS_LATIN_RE.test(ph),
      `[${contextLabel}] Leftover English placeholder: "${ph}"`
    );
  }
}

function installDomShims(initialHash = '#/?lang=ne') {
  const store = new Map([['ncig_newsroom_lang_v1', 'ne']]);
  const listeners = new Map();

  const localStorageShim = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(String(k), String(v)); },
    removeItem: (k) => { store.delete(String(k)); },
    clear: () => { store.clear(); },
  };

  const docEl = {
    lang: 'en',
    attributes: {},
    setAttribute(k, v) { this.attributes[k] = String(v); },
    getAttribute(k) { return this.attributes[k] ?? null; },
  };

  const windowShim = {
    location: {
      hash: initialHash,
      origin: 'http://localhost:5173',
      host: 'localhost:5173',
      protocol: 'http:',
      href: `http://localhost:5173/${initialHash}`,
    },
    history: {
      replaceState(_s, _t, url) {
        if (typeof url === 'string' && url.includes('#')) {
          windowShim.location.hash = url.slice(url.indexOf('#'));
        }
      },
    },
    innerWidth: 1280,
    localStorage: localStorageShim,
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    scrollTo: () => {},
    print: () => {},
  };

  const documentShim = {
    documentElement: docEl,
    title: 'Nepal Civic Intelligence Graph v4.0',
    hidden: false,
    body: { style: {}, dataset: {} },
    getElementById: () => null,
  };

  globalThis.window = windowShim;
  globalThis.document = documentShim;
  globalThis.localStorage = localStorageShim;
  if (!globalThis.navigator) {
    Object.defineProperty(globalThis, 'navigator', {
      value: { clipboard: { writeText: async () => {} } },
      configurable: true,
    });
  }
  globalThis.fetch = async () => ({
    ok: false,
    status: 503,
    headers: { get: () => 'application/json' },
    json: async () => ({}),
    text: async () => '',
  });

  return { windowShim, documentShim, localStorageShim };
}

function createTestMockVitePlugin() {
  return {
    name: 'ncig-ssr-test-mocks',
    enforce: 'pre',
    resolveId(id) {
      if (id === 'leaflet') return '\0mock-leaflet';
      if (id === 'leaflet/dist/leaflet.css') return '\0mock-leaflet-css';
      if (id === 'recharts') return '\0mock-recharts';
      return null;
    },
    load(id) {
      if (id === '\0mock-leaflet-css') return 'export default {};';
      if (id === '\0mock-leaflet') {
        return `
          const noop = () => ({ addTo: () => ({}), clearLayers: () => ({}), bindTooltip: () => ({}), setView: () => ({}), remove: () => {} });
          export default {
            Icon: { Default: { prototype: {} } },
            map: noop,
            tileLayer: noop,
            layerGroup: noop,
            circleMarker: noop,
            marker: noop,
            divIcon: () => ({}),
          };
        `;
      }
      if (id === '\0mock-recharts') {
        return `
          import React from 'react';
          const ChartCtx = React.createContext({ data: [] });
          const Box = ({ children }) => React.createElement('div', { className: 'mock-recharts' }, children);
          const ChartBox = ({ data = [], children }) =>
            React.createElement(ChartCtx.Provider, { value: { data } }, React.createElement('div', { className: 'mock-recharts' }, children));
          export const ResponsiveContainer = Box;
          export const PieChart = ChartBox;
          export const BarChart = ChartBox;
          export const LineChart = ChartBox;
          export const Pie = ({ data = [], nameKey = 'name', children }) =>
            React.createElement('g', null,
              data.map((d, i) => React.createElement('text', { key: i }, String(d?.[nameKey] ?? ''))),
              children
            );
          export const Cell = () => null;
          export const Bar = () => null;
          export const Line = () => null;
          export const CartesianGrid = () => null;
          export const ReferenceLine = () => null;
          export const Tooltip = () => null;
          export const Legend = () => null;
          export const XAxis = ({ tickFormatter, dataKey }) => {
            const { data } = React.useContext(ChartCtx);
            const vals = (Array.isArray(data) && data.length > 0)
              ? data.slice(0, 3).map((d) => d?.[dataKey])
              : [];
            return React.createElement('g', null, vals.map((v, i) => {
              const out = tickFormatter ? tickFormatter(v) : v;
              return React.createElement('text', { key: i }, String(out ?? ''));
            }));
          };
          export const YAxis = ({ tickFormatter, dataKey, type }) => {
            const { data } = React.useContext(ChartCtx);
            if (type === 'category' && dataKey && Array.isArray(data) && data.length > 0) {
              return React.createElement('g', null, data.slice(0, 3).map((d, i) => {
                const v = d?.[dataKey];
                const out = tickFormatter ? tickFormatter(v) : v;
                return React.createElement('text', { key: i }, String(out ?? ''));
              }));
            }
            const out = tickFormatter ? tickFormatter(42) : '';
            return React.createElement('text', null, String(out ?? ''));
          };
        `;
      }
      return null;
    },
  };
}

const SAMPLE_ENGLISH_ARTICLES = [
  {
    id: 'en-art-1',
    title: 'Earthquake tremors felt across Jajarkot as relief trucks arrive',
    description: 'Emergency teams distributed 450 relief kits and Rs 20 million in emergency aid across Karnali villages.',
    category: 'disaster',
    district: 'Jajarkot',
    province: 'Karnali',
    date: '2026-12-22T07:30:00.000Z',
    timeAgo: '2h ago',
    source: 'The Kathmandu Post',
    feedType: 'media',
    link: 'https://kathmandupost.com/national/jajarkot-relief',
  },
  {
    id: 'en-art-2',
    title: 'Nepal Rastra Bank reviews hydropower financing policy in Bagmati',
    description: 'Central bank officials held discussions with 12 commercial banks on infrastructure lending.',
    category: 'economy',
    district: 'Kathmandu',
    province: 'Bagmati',
    date: '2026-12-22T05:15:00.000Z',
    timeAgo: '4h ago',
    source: 'My Republica',
    feedType: 'media',
    link: 'https://myrepublica.nagariknetwork.com/news/nrb-policy',
  },
  {
    id: 'en-art-3',
    title: 'Health Ministry expands dengue clinic network in Pokhara and Biratnagar',
    description: 'Doctors confirmed 180 recoveries and opened 5 new diagnostic wards.',
    category: 'health',
    district: 'Kaski',
    province: 'Gandaki',
    date: '2026-12-21T20:00:00.000Z',
    timeAgo: '14h ago',
    source: 'Unknown Regional Dispatch',
    feedType: 'regional',
    link: 'https://example.com/health-pokhara',
  },
];

describe('Frontend Pure Nepali Localization & SSR Verification', () => {
  let viteServer;
  let React;
  let renderToStaticMarkup;
  let shims;

  before(async () => {
    shims = installDomShims('#/?lang=ne');
    React = (await import('react')).default;
    ({ renderToStaticMarkup } = await import('react-dom/server'));
    viteServer = await createServer({
      root: FRONTEND_DIR,
      server: { middlewareMode: true },
      appType: 'custom',
      optimizeDeps: { noDiscovery: true },
      ssr: { noExternal: ['leaflet', 'recharts'] },
      plugins: [createTestMockVitePlugin()],
    });
  });

  after(async () => {
    if (viteServer) await viteServer.close();
  });

  it('formatters.js converts digits, dates, times, relative ages, and seismic strings purely to Nepali Devanagari', async () => {
    const fmt = await viteServer.ssrLoadModule('/src/i18n/formatters.js');

    assert.equal(fmt.toDevanagariDigits('2026-12-22 14:30'), '२०२६-१२-२२ १४:३०');
    assert.equal(fmt.formatNumber(12345, 'ne'), '१२,३४५');

    const dateNe = fmt.formatDate('2026-12-22T10:15:00Z', 'ne');
    assert.ok(!HAS_LATIN_RE.test(dateNe), `formatDate(ne) leaked English: ${dateNe}`);
    assert.ok(HAS_DEVANAGARI_DIGITS_RE.test(dateNe), `formatDate(ne) missing Devanagari digits: ${dateNe}`);

    const timeNe = fmt.formatTime('2026-12-22T14:15:00Z', 'ne');
    assert.ok(!HAS_LATIN_RE.test(timeNe), `formatTime(ne) leaked English: ${timeNe}`);
    assert.ok(HAS_DEVANAGARI_DIGITS_RE.test(timeNe), `formatTime(ne) missing Devanagari digits: ${timeNe}`);

    for (const rel of ['just now', '15m ago', '3h ago', '2d ago', 'recently']) {
      const out = fmt.formatTimeAgo(rel, 'ne');
      assert.ok(!HAS_LATIN_RE.test(out), `formatTimeAgo('${rel}', 'ne') leaked English: ${out}`);
      assert.ok(HAS_DEVANAGARI_RE.test(out), `formatTimeAgo('${rel}', 'ne') should be Devanagari: ${out}`);
    }

    const seismicPlace = fmt.formatSeismicPlace('45 km WNW of Pokhara, Nepal', 'ne');
    assert.ok(!HAS_LATIN_RE.test(seismicPlace), `formatSeismicPlace leaked English: ${seismicPlace}`);
    const seismicDepth = fmt.formatSeismicDepth(12.5, 'ne');
    assert.ok(!HAS_LATIN_RE.test(seismicDepth), `formatSeismicDepth leaked English: ${seismicDepth}`);
    const mag = fmt.formatMagnitude(4.8, 'ne');
    assert.ok(!HAS_LATIN_RE.test(mag), `formatMagnitude leaked English: ${mag}`);
  });

  it('dictionaries.js covers all 77 districts, 7 provinces, and 12 categories in Nepali', async () => {
    const geo = await viteServer.ssrLoadModule('/src/config/geography.js');
    const dict = await viteServer.ssrLoadModule('/src/i18n/dictionaries.js');
    const constants = await viteServer.ssrLoadModule('/src/config/constants.js');

    for (const dist of Object.keys(geo.DIST_MAP)) {
      const ne = dict.DISTRICT_LABELS_NE[dist];
      assert.ok(ne && !HAS_LATIN_RE.test(ne), `Missing/English Nepali label for district "${dist}": ${ne}`);
    }
    for (const prov of geo.PROVINCES) {
      const ne = dict.PROVINCE_LABELS_NE[prov.name];
      assert.ok(ne && !HAS_LATIN_RE.test(ne), `Missing/English Nepali label for province "${prov.name}": ${ne}`);
    }
    for (const cat of Object.keys(constants.KEYWORDS)) {
      const ne = dict.CAT_LABELS_NE[cat];
      assert.ok(ne && !HAS_LATIN_RE.test(ne), `Missing/English Nepali label for category "${cat}": ${ne}`);
    }
  });

  it('translator.js localizeArticle & ensurePureNepaliText eliminate all Latin letters across English articles', async () => {
    const tr = await viteServer.ssrLoadModule('/src/i18n/translator.js');
    const dataMod = await viteServer.ssrLoadModule('/src/data.js');

    for (const art of SAMPLE_ENGLISH_ARTICLES) {
      const locArt = tr.localizeArticle(art, 'ne', {});
      for (const field of ['title', 'description', 'source', 'categoryLabel', 'provinceLabel', 'districtLabel', 'timeAgo', 'locationLabel']) {
        const val = locArt[field];
        assert.equal(typeof val, 'string', `localizeArticle.${field} must be string`);
        assert.ok(val.trim().length > 0, `localizeArticle.${field} must not be empty`);
        assert.ok(!HAS_LATIN_RE.test(val), `localizeArticle.${field} leaked English: ${val}`);
      }
      assert.ok(HAS_DEVANAGARI_DIGITS_RE.test(locArt.timeAgo), `timeAgo must use Devanagari digits: ${locArt.timeAgo}`);
    }

    const pure = tr.ensurePureNepaliText('Hydropower Project Phase 2 in Lamjung (2026) — 45 MW');
    assert.ok(!HAS_LATIN_RE.test(pure), `ensurePureNepaliText leaked English: ${pure}`);
    assert.ok(HAS_DEVANAGARI_DIGITS_RE.test(pure), `ensurePureNepaliText missing Devanagari digits: ${pure}`);

    const impactNe = dataMod.scorePublicImpact('relief subsidy grant scholarship', 'ne');
    assert.ok(!HAS_LATIN_RE.test(impactNe.effectLine), `scorePublicImpact(ne) leaked English: ${impactNe.effectLine}`);
    const locNe = dataMod.articleLocation({}, 'ne');
    assert.ok(!HAS_LATIN_RE.test(locNe), `articleLocation(ne) leaked English: ${locNe}`);
  });

  it('SSR renders all 16 public pages and widgets in Nepali mode with ZERO leftover English text', async () => {
    shims.localStorageShim.setItem('ncig_newsroom_lang_v1', 'ne');
    shims.windowShim.location.hash = `#/story?id=${encodeURIComponent(SAMPLE_ENGLISH_ARTICLES[0].id)}&lang=ne`;

    const { LanguageProvider } = await viteServer.ssrLoadModule('/src/context/LanguageContext.jsx');
    const { EditorAuthProvider } = await viteServer.ssrLoadModule('/src/context/EditorAuthContext.jsx');
    const { ModalProvider } = await viteServer.ssrLoadModule('/src/ModalContext.jsx');

    const wrapProviders = (el) =>
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(EditorAuthProvider, null, React.createElement(ModalProvider, null, el))
      );

    const FrontPage = (await viteServer.ssrLoadModule('/src/FrontPage.jsx')).default;
    const { Dashboard } = await viteServer.ssrLoadModule('/src/Dashboard.jsx');
    const { MapPage } = await viteServer.ssrLoadModule('/src/MapPage.jsx');
    const { ProjectsPage } = await viteServer.ssrLoadModule('/src/ProjectsPage.jsx');
    const { AnalyticsPage } = await viteServer.ssrLoadModule('/src/AnalyticsPage.jsx');
    const SentimentPage = (await viteServer.ssrLoadModule('/src/SentimentPage.jsx')).default;
    const { ExplorerPage } = await viteServer.ssrLoadModule('/src/ExplorerPage.jsx');
    const { StoryArticlePage } = await viteServer.ssrLoadModule('/src/StoryArticlePage.jsx');
    const { ChatPage } = await viteServer.ssrLoadModule('/src/ChatPage.jsx');
    const CommandPalette = (await viteServer.ssrLoadModule('/src/CommandPalette.jsx')).default;
    const BreakingTicker = (await viteServer.ssrLoadModule('/src/BreakingTicker.jsx')).default;
    const FmRadioWidget = (await viteServer.ssrLoadModule('/src/FmRadioWidget.jsx')).default;
    const EarthquakeWidget = (await viteServer.ssrLoadModule('/src/EarthquakeWidget.jsx')).default;
    const FeedPostCard = (await viteServer.ssrLoadModule('/src/components/FeedPostCard.jsx')).default;
    const NewsroomArticleView = (await viteServer.ssrLoadModule('/src/components/NewsroomArticleView.jsx')).default;
    const { ErrorBoundary } = await viteServer.ssrLoadModule('/src/ErrorBoundary.jsx');

    const ErrorBoundaryFallbackPreview = () => {
      const eb = new ErrorBoundary({ onReset: () => {} });
      eb.state = ErrorBoundary.getDerivedStateFromError(new Error('Simulated error'));
      return eb.render();
    };

    const targets = [
      ['FrontPage', React.createElement(FrontPage, { articles: SAMPLE_ENGLISH_ARTICLES, loading: false, setPage: () => {}, backendOnline: true })],
      ['Dashboard', React.createElement(Dashboard, { articles: SAMPLE_ENGLISH_ARTICLES, loading: false, lastUpdated: new Date('2026-12-22T10:00:00Z'), refetch: () => {}, progress: { done: 10, total: 10 }, totalFeeds: 10 })],
      ['MapPage', React.createElement(MapPage, { articles: SAMPLE_ENGLISH_ARTICLES })],
      ['ProjectsPage', React.createElement(ProjectsPage, { articles: SAMPLE_ENGLISH_ARTICLES })],
      ['AnalyticsPage', React.createElement(AnalyticsPage, { articles: SAMPLE_ENGLISH_ARTICLES, feedStatus: {} })],
      ['SentimentPage', React.createElement(SentimentPage, { articles: SAMPLE_ENGLISH_ARTICLES })],
      ['ExplorerPage', React.createElement(ExplorerPage, { articles: SAMPLE_ENGLISH_ARTICLES })],
      ['StoryArticlePage', React.createElement(StoryArticlePage, { articles: SAMPLE_ENGLISH_ARTICLES, loading: false, setPage: () => {} })],
      ['ChatPage', React.createElement(ChatPage, { articles: SAMPLE_ENGLISH_ARTICLES })],
      ['CommandPalette', React.createElement(CommandPalette, { articles: SAMPLE_ENGLISH_ARTICLES, setPage: () => {}, isOpen: true, onClose: () => {}, onOpenArticle: () => {} })],
      ['BreakingTicker', React.createElement(BreakingTicker, { articles: SAMPLE_ENGLISH_ARTICLES })],
      ['FmRadioWidget', React.createElement(FmRadioWidget, {})],
      ['EarthquakeWidget', React.createElement(EarthquakeWidget, {})],
      ['FeedPostCard', React.createElement(FeedPostCard, { article: SAMPLE_ENGLISH_ARTICLES[0], liked: false, saved: false, onToggleLike: () => {}, onToggleSave: () => {} })],
      ['NewsroomArticleView', React.createElement(NewsroomArticleView, { articles: SAMPLE_ENGLISH_ARTICLES })],
      ['ErrorBoundary', React.createElement(ErrorBoundaryFallbackPreview)],
    ];

    const origConsoleError = console.error;
    const failures = [];
    try {
      for (const [name, element] of targets) {
        if (name === 'ErrorBoundary') console.error = () => {};
        const html = renderToStaticMarkup(wrapProviders(element));
        console.error = origConsoleError;
        if (!html || html.length === 0) {
          failures.push(`${name}: rendered empty HTML`);
          continue;
        }
        try {
          assertNoEnglishText(html, name);
        } catch (err) {
          failures.push(err.message);
        }
      }
    } finally {
      console.error = origConsoleError;
    }
    assert.equal(failures.length, 0, `English leakage found in ${failures.length} component(s):\n\n${failures.join('\n\n')}`);
  });

  it('App.jsx keeps #/editor in English even when ncig_newsroom_lang_v1 is set to "ne"', async () => {
    shims.localStorageShim.setItem('ncig_newsroom_lang_v1', 'ne');
    shims.windowShim.location.hash = '#/editor';

    const { LanguageProvider } = await viteServer.ssrLoadModule('/src/context/LanguageContext.jsx');
    const { EditorAuthProvider } = await viteServer.ssrLoadModule('/src/context/EditorAuthContext.jsx');
    const { ModalProvider } = await viteServer.ssrLoadModule('/src/ModalContext.jsx');
    const App = (await viteServer.ssrLoadModule('/src/App.jsx')).default;

    const html = renderToStaticMarkup(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(
          EditorAuthProvider,
          null,
          React.createElement(ModalProvider, null, React.createElement(App))
        )
      )
    );

    assert.ok(!html.includes('data-testid="global-lang-toggle"'), 'Public language toggle must NOT render on #/editor');
    const visible = extractVisibleText(html);
    assert.ok(
      visible.includes('Civic Intelligence Graph') || visible.includes('Navigation'),
      'Expected English shell/navigation on #/editor'
    );
  });
});
