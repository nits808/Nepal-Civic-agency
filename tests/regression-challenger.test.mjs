import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@libsql/client';

import { createAiHandler } from '../api/ai.js';
import articlesHandler from '../api/articles.js';
import articlesLookupHandler from '../api/articles-lookup.js';
import * as aiClientMod from '../api/_lib/aiClient.js';
import { answerArticleQuestion } from '../api/_lib/articleRag.js';
import {
  computeSourceHash,
  translateArticlesBatch,
  translateFallbackEnToNe,
} from '../api/_lib/translator.js';
import { ensureTranslationSchema } from '../api/_lib/turso.js';

import {
  ensurePureNepaliText,
  localizeArticle,
} from '../frontend/src/i18n/translator.js';
import { formatTimeAgo } from '../frontend/src/i18n/formatters.js';
import { buildOriginalStoryArticle } from '../frontend/src/utils/storySynthesisEngine.js';
import { generateNewsroomArticle } from '../frontend/src/utils/newsroomEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const HAS_LATIN_RE = /[A-Za-z]/;
const HAS_ASCII_DIGIT_RE = /[0-9]/;

function assertPureDevanagari(val, label) {
  assert.equal(typeof val, 'string', `${label} must be a string`);
  assert.ok(!HAS_LATIN_RE.test(val), `${label} leaked Latin characters: ${val}`);
  assert.ok(!HAS_ASCII_DIGIT_RE.test(val), `${label} leaked ASCII digits: ${val}`);
}

function createMockReq({ method = 'POST', query = {}, body = undefined, headers = {}, ip = '127.0.0.1' } = {}) {
  return {
    method,
    query,
    body,
    headers: { 'x-forwarded-for': ip, ...headers },
    socket: { remoteAddress: ip },
  };
}

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    rawBody: undefined,
    setHeader(k, v) {
      this.headers[String(k).toLowerCase()] = v;
      return this;
    },
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
    send(b) {
      this.rawBody = b;
      return this;
    },
    end(b) {
      if (b !== undefined) this.rawBody = b;
      return this;
    },
  };
}

const ADVERSARIAL_ARTICLES = [
  {
    id: 'adv-1',
    title: 'USAID &amp; IMF back $45.2M GDP/VAT reform amid COVID-19 recovery (2026-12-22)',
    description:
      'Anti-corruption &amp; cross-border panel met at 14:35 PM. See https://nepal.gov.np/report?id=42 for 99.5% data. PM&#39;s office confirmed 4.8 magnitude tremor.',
    category: 'civic-tech',
    district: 'UnknownDistrict-99',
    province: 'Special Zone 8',
    source: 'Himalayan Civic Observer',
    date: '2026-12-22T14:35:00Z',
    timeAgo: '14:35 PM',
    link: 'https://example.com/adv-1',
  },
  {
    id: 'adv-2',
    title: 'नेपाल सरकारको UNESCO र COVID-19 सम्झौता 2026 — anti-corruption अभियान',
    description: null,
    category: '',
    district: null,
    province: '',
    source: null,
    date: '2026-12-22T09:00:00Z',
    timeAgo: '',
    link: 'https://example.com/adv-2',
  },
  {
    id: 'adv-3',
    title: 'Nepal Rastra Bank reviews $45.2M IMF credit line and VAT rules in Kathmandu',
    description:
      '<b>Officials</b> said &amp; confirmed 12.5% growth at https://nrb.org.np/policy.html after 4.8 magnitude shock.',
    category: 'economy',
    district: 'Kathmandu',
    province: 'Bagmati',
    source: 'Unknown Wire Press',
    date: '2026-12-22T07:00:00Z',
    timeAgo: '3h ago',
    link: 'https://example.com/adv-3',
  },
];

describe('Gate 2 Challenger Regression Suite', () => {
  let savedEnv = {};

  before(() => {
    savedEnv = {
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      GROQ_API_KEY: process.env.GROQ_API_KEY,
      OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
      GEMINI_MODEL: process.env.GEMINI_MODEL,
      TURSO_DATABASE_URL: process.env.TURSO_DATABASE_URL,
      TURSO_AUTH_TOKEN: process.env.TURSO_AUTH_TOKEN,
    };
  });

  beforeEach(() => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.GEMINI_MODEL;
  });

  after(() => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('REGRESSION: backend/server.js imports getDB from ./db.js before referencing it in /api/ai', () => {
    const srvSrc = fs.readFileSync(path.join(ROOT_DIR, 'backend/server.js'), 'utf8');
    if (/\bgetDB\b/.test(srvSrc)) {
      assert.match(
        srvSrc,
        /import\s*\{[^}]*\bgetDB\b[^}]*\}\s*from\s*['"]\.\/db\.js['"]/,
        'backend/server.js references getDB without importing it from ./db.js'
      );
    }
  });

  it('REGRESSION: translateArticlesBatch succeeds when custom aiClient omits extractJson', async () => {
    const minimalAiClient = {
      getAiStatus: () => ({ configured: true, provider: 'gemini', model: 'mock' }),
      isAiConfigured: () => true,
      generateText: async () => ({
        ok: true,
        provider: 'gemini',
        model: 'mock',
        text: JSON.stringify([
          { id: 'c1', title_ne: 'संसद् बैठक सुरु', description_ne: 'बजेट छलफल जारी छ।' },
        ]),
      }),
    };

    const res = await translateArticlesBatch(
      null,
      [{ id: 'c1', title: 'Parliament session starts', description: 'Budget debate continues.' }],
      'ne',
      { aiClient: minimalAiClient }
    );
    assert.equal(res.translations.c1.title_ne, 'संसद् बैठक सुरु');
  });

  it('REGRESSION: ensurePureNepaliText strips HTML tags and decodes HTML entities before transliteration', () => {
    const raw = 'Breaking &amp; Urgent: PM&#39;s &quot;New&quot; Deal &nbsp; <b>Update</b> &ndash; 2026';
    const out = ensurePureNepaliText(raw);
    assertPureDevanagari(out, 'ensurePureNepaliText(html)');
    assert.ok(!out.includes('&अमप;'), `Corrupted &amp; entity leaked into output: ${out}`);
    assert.ok(!out.includes('&कुओत;'), `Corrupted &quot; entity leaked into output: ${out}`);
    assert.ok(!out.includes('<ब>'), `Corrupted <b> HTML tag leaked into output: ${out}`);
  });

  it('REGRESSION: formatTimeAgo, localizeArticle, buildOriginalStoryArticle, and generateNewsroomArticle leak zero English on non-relative timeAgo and unknown categories', () => {
    const ta = formatTimeAgo('14:35 PM', 'ne');
    assertPureDevanagari(ta, 'formatTimeAgo("14:35 PM", "ne")');

    for (const art of ADVERSARIAL_ARTICLES) {
      const loc = localizeArticle(art, 'ne', {});
      for (const f of ['title', 'description', 'source', 'categoryLabel', 'provinceLabel', 'districtLabel', 'timeAgo', 'locationLabel']) {
        assertPureDevanagari(String(loc[f] || ''), `localizeArticle(${art.id}).${f}`);
      }

      const story = buildOriginalStoryArticle(art.id, ADVERSARIAL_ARTICLES, { lang: 'ne' });
      assertPureDevanagari(story.catLabel, `buildOriginalStoryArticle(${art.id}).catLabel`);
      assertPureDevanagari(story.timeAgo, `buildOriginalStoryArticle(${art.id}).timeAgo`);
      for (const c of story.citations) {
        assertPureDevanagari(c.title, `story.citation.title`);
        assertPureDevanagari(c.timeAgo, `story.citation.timeAgo`);
      }
    }

    const newsroom = generateNewsroomArticle(ADVERSARIAL_ARTICLES, { lang: 'ne', windowHours: 0 });
    assertPureDevanagari(newsroom.headline, 'newsroom.headline');
    if (newsroom.leadStory) {
      assertPureDevanagari(newsroom.leadStory.timeAgo, 'newsroom.leadStory.timeAgo');
    }
    for (const c of newsroom.citations) {
      assertPureDevanagari(c.timeAgo, 'newsroom.citation.timeAgo');
    }
  });

  it('Adversarial EN -> NE inputs produce zero Latin/ASCII-digit leaks in translateFallbackEnToNe and articleRag', async () => {
    const inputs = [
      'USAID, IMF, UNESCO, COVID-19, GDP and VAT reforms announced',
      'Anti-corruption cross-border non-governmental sub-metropolitan taskforce',
      'Visit https://nepal.gov.np/budget?year=2026&page=2 or http://example.org/test-path.html',
      'Budget of $45.2M approved on 2026-12-22 at 14:35 PM; 4.8 magnitude quake; 99.5% turnout',
      'नेपाल सरकारको USAID र IMF सम्झौता 2026 मा स्वीकृत',
      'Breaking &amp; Urgent: PM&#39;s &quot;New&quot; Deal &nbsp; <b>Update</b>',
      '',
      null,
    ];
    for (const txt of inputs) {
      assertPureDevanagari(translateFallbackEnToNe(txt), `translateFallbackEnToNe(${String(txt)})`);
    }

    const db = createClient({ url: ':memory:' });
    try {
      await db.executeMultiple(
        'CREATE TABLE articles (id TEXT PRIMARY KEY, title TEXT, link TEXT, description TEXT, category TEXT, district TEXT, province TEXT, date TEXT, time_ago TEXT, source TEXT);'
      );
      await ensureTranslationSchema(db);
      for (const a of ADVERSARIAL_ARTICLES) {
        await db.execute({
          sql: 'INSERT INTO articles (id, title, link, description, category, district, province, date, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          args: [a.id, a.title, a.link, a.description, a.category, a.district, a.province, a.date, a.source],
        });
      }

      const ragRes = await answerArticleQuestion({
        db,
        message: 'USAID IMF COVID-19 $45.2M 2026-12-22 बारे बताउनुहोस्',
        lang: 'ne',
      });
      assertPureDevanagari(ragRes.reply, 'articleRag.reply');
      for (const c of ragRes.citations) {
        assertPureDevanagari(c.title, 'articleRag.citation.title');
        assertPureDevanagari(c.snippet, 'articleRag.citation.snippet');
        assertPureDevanagari(c.source, 'articleRag.citation.source');
        assertPureDevanagari(c.categoryLabel, 'articleRag.citation.categoryLabel');
        assertPureDevanagari(c.provinceLabel, 'articleRag.citation.provinceLabel');
        assertPureDevanagari(c.district, 'articleRag.citation.district');
        assertPureDevanagari(c.timeAgo, 'articleRag.citation.timeAgo');
      }
    } finally {
      db.close();
    }
  });

  it('Adversarial AI/RAG security: cache-poisoning guard, source_hash staleness across endpoints, slow-provider timeout fallback, malformed JSON recovery, and bounds/rate-limit', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ncig-challenger-'));
    const dbPath = path.join(tmpDir, 'test.db');
    const fileUrl = `file:${dbPath.replace(/\\/g, '/')}`;
    process.env.TURSO_DATABASE_URL = fileUrl;
    delete process.env.TURSO_AUTH_TOKEN;

    const db = createClient({ url: fileUrl });
    try {
      await db.executeMultiple(`
        CREATE TABLE articles (
          id TEXT PRIMARY KEY, title TEXT NOT NULL, link TEXT, description TEXT,
          category TEXT DEFAULT 'politics', district TEXT DEFAULT 'Kathmandu', province TEXT DEFAULT 'Bagmati',
          date TEXT, source TEXT, feed_id TEXT, feed_type TEXT DEFAULT 'media', image_url TEXT, og_image TEXT
        );
        CREATE TABLE feed_status (
          feed_id TEXT PRIMARY KEY, feed_name TEXT, feed_type TEXT, ok INTEGER DEFAULT 0, article_count INTEGER DEFAULT 0
        );
      `);
      await ensureTranslationSchema(db);
      await db.execute({
        sql: 'INSERT INTO articles (id, title, link, description, category, district, province, date, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        args: ['c-1', 'Canonical Budget Debate', 'https://example.com/c1', 'Lawmakers reviewed Rs 1.8T plan.', 'economy', 'Kathmandu', 'Bagmati', '2026-12-22T10:00:00Z', 'The Kathmandu Post'],
      });

      let promptsSeen = '';
      let calls = 0;
      const aiMock = {
        ...aiClientMod,
        getAiStatus: () => ({ configured: true, provider: 'gemini', model: 'mock' }),
        isAiConfigured: () => true,
        generateText: async ({ messages }) => {
          calls++;
          promptsSeen += messages.map((m) => m.text).join('\n');
          return {
            ok: true,
            provider: 'gemini',
            model: 'mock',
            text: JSON.stringify([
              { id: 'c-1', title_ne: 'बजेट छलफल', description_ne: 'सांसदहरूले योजना समीक्षा गरे।' },
              { id: 'transient-x', title_ne: 'अस्थायी शीर्षक', description_ne: 'अस्थायी विवरण' },
            ]),
          };
        },
      };

      const handler = createAiHandler({
        getDb: async () => db,
        aiClient: aiMock,
        rateLimiter: { windowMs: 60_000, maxRequests: 3 },
      });

      // 1. Cache-poisoning attempt
      const resPoison = createMockRes();
      await handler(
        createMockReq({
          ip: '10.10.0.1',
          body: {
            action: 'translate',
            targetLang: 'ne',
            articles: [
              { id: 'c-1', title: 'POISONED_TITLE', description: 'POISONED_DESC' },
              { id: 'transient-x', title: 'Transient article', description: 'Transient desc' },
            ],
          },
        }),
        resPoison
      );
      assert.equal(resPoison.statusCode, 200);
      assert.ok(!promptsSeen.includes('POISONED_TITLE'));
      assert.ok(promptsSeen.includes('Canonical Budget Debate'));
      const transientRows = await db.execute({ sql: 'SELECT * FROM article_translations WHERE article_id = ?', args: ['transient-x'] });
      assert.equal(transientRows.rows.length, 0);

      // 2. source_hash staleness invalidates /api/articles, /api/articles-lookup & re-translates
      await db.execute({ sql: 'UPDATE articles SET title = ? WHERE id = ?', args: ['Updated Budget Passed', 'c-1'] });
      const artRes = createMockRes();
      await articlesHandler(createMockReq({ method: 'GET', query: { limit: '10' } }), artRes);
      assert.equal(artRes.body.articles.find((a) => a.id === 'c-1').title_ne, null);

      const lookupRes = createMockRes();
      await articlesLookupHandler(createMockReq({ method: 'POST', body: { article_ids: ['c-1'] } }), lookupRes);
      assert.equal(lookupRes.body.articles.find((a) => a.id === 'c-1').title_ne, null);

      const callsBefore = calls;
      const reRes = createMockRes();
      await handler(
        createMockReq({
          ip: '10.10.0.2',
          body: { action: 'translate', targetLang: 'ne', articles: [{ id: 'c-1', title: 'x', description: 'y' }] },
        }),
        reRes
      );
      assert.equal(reRes.statusCode, 200);
      assert.equal(calls, callsBefore + 1);

      // 3. Malformed JSON recovery
      for (const badText of ['{broken', 'not json', '{"not":"array"}', '']) {
        assert.doesNotThrow(() => aiClientMod.extractJson(badText));
        const badClient = {
          ...aiClientMod,
          getAiStatus: () => ({ configured: true, provider: 'gemini', model: 'mock' }),
          isAiConfigured: () => true,
          generateText: async () => ({ ok: true, provider: 'gemini', model: 'mock', text: badText }),
        };
        const tr = await translateArticlesBatch(
          null,
          [{ id: 'm1', title: 'Kathmandu traffic alert', description: 'Jam near Kalanki.' }],
          'ne',
          { aiClient: badClient }
        );
        assert.equal(tr.fallbackUsed, true);
        assertPureDevanagari(tr.translations.m1.title_ne, 'malformed fallback title');
      }

      // 4. Slow/hung provider (>4000ms) aborts within <= 7500ms budget and falls back cleanly
      process.env.GEMINI_API_KEY = 'fake-key';
      const slowFetch = (_url, opts) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => resolve({ ok: true, status: 200, json: async () => ({}) }), 10_000);
          opts?.signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(timer);
              reject(new DOMException('Aborted', 'AbortError'));
            },
            { once: true }
          );
        });
      const slowAi = {
        ...aiClientMod,
        generateText: (args) => aiClientMod.generateText({ ...args, fetchImpl: slowFetch }),
      };
      const slowHandler = createAiHandler({ getDb: async () => db, aiClient: slowAi, rateLimiter: false });
      const t0 = Date.now();
      const slowRes = createMockRes();
      await slowHandler(createMockReq({ body: { action: 'chat', lang: 'ne', message: 'बजेट' } }), slowRes);
      const elapsed = Date.now() - t0;
      assert.equal(slowRes.statusCode, 200);
      assert.equal(slowRes.body.meta.fallbackUsed, true);
      assert.ok(elapsed <= 7800, `Slow provider took ${elapsed}ms (> 7800ms)`);

      // 5. Bounds (400) & Rate limit (429)
      const r400a = createMockRes();
      await handler(createMockReq({ ip: '10.10.0.3', body: { action: 'chat', lang: 'en', message: 'a'.repeat(1001) } }), r400a);
      assert.equal(r400a.statusCode, 400);

      const r400b = createMockRes();
      await handler(
        createMockReq({
          ip: '10.10.0.4',
          body: { action: 'chat', lang: 'en', message: 'hi', history: Array.from({ length: 13 }, () => ({ role: 'user', text: 'x' })) },
        }),
        r400b
      );
      assert.equal(r400b.statusCode, 400);

      const rateStatuses = [];
      for (let i = 0; i < 4; i++) {
        const rr = createMockRes();
        await handler(createMockReq({ ip: '10.10.0.99', body: { action: 'chat', lang: 'en', message: 'budget' } }), rr);
        rateStatuses.push(rr.statusCode);
      }
      assert.deepEqual(rateStatuses, [200, 200, 200, 429]);
    } finally {
      db.close();
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {}
    }
  });
});
