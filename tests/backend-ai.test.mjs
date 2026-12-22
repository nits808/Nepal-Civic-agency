import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient } from '@libsql/client';

import aiHandler, { createAiHandler } from '../api/ai.js';
import articlesHandler from '../api/articles.js';
import articlesLookupHandler from '../api/articles-lookup.js';
import { extractJson, generateText, isAiConfigured } from '../api/_lib/aiClient.js';
import { computeSourceHash } from '../api/_lib/translator.js';
import { ensureTranslationSchema } from '../api/_lib/turso.js';

function createMockReq({ method = 'GET', query = {}, body = undefined, headers = {}, ip = '127.0.0.1' } = {}) {
  return {
    method,
    query,
    body,
    headers: {
      'x-forwarded-for': ip,
      ...headers,
    },
    socket: { remoteAddress: ip },
  };
}

function createMockRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    rawBody: undefined,
    ended: false,
    setHeader(k, v) {
      this.headers[String(k).toLowerCase()] = v;
      return this;
    },
    getHeader(k) {
      return this.headers[String(k).toLowerCase()];
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      this.ended = true;
      return this;
    },
    send(payload) {
      this.rawBody = payload;
      this.ended = true;
      return this;
    },
    end(payload) {
      if (payload !== undefined) this.rawBody = payload;
      this.ended = true;
      return this;
    },
  };
  return res;
}

const HAS_LATIN_RE = /[A-Za-z]/;
const HAS_DEVANAGARI_DIGITS_RE = /[०-९]/;

function assertPureNepaliString(val, label) {
  assert.equal(typeof val, 'string', `${label} must be a string`);
  assert.ok(val.trim().length > 0, `${label} must not be empty`);
  assert.ok(!HAS_LATIN_RE.test(val), `${label} leaked English/Latin characters: ${val}`);
}

const SEED_ARTICLES = [
  {
    id: 'art-jajarkot-1',
    title: 'Earthquake relief funds reach Jajarkot reconstruction sites',
    link: 'https://kathmandupost.com/national/2026/12/20/jajarkot-relief',
    description: 'The National Disaster Risk Reduction Authority disbursed Rs 500 million for 1200 temporary shelters in Jajarkot district of Karnali province.',
    category: 'disaster',
    district: 'Jajarkot',
    province: 'Karnali',
    date: '2026-12-22T06:00:00.000Z',
    source: 'The Kathmandu Post',
    feed_type: 'media',
  },
  {
    id: 'art-economy-2',
    title: 'Nepal Rastra Bank updates hydropower loan policy for Gandaki projects',
    link: 'https://myrepublica.nagariknetwork.com/news/nrb-hydropower-gandaki',
    description: 'Central bank officials confirmed Rs 12 billion credit facility for 3 hydropower plants in Kaski and Lamjung districts.',
    category: 'economy',
    district: 'Kaski',
    province: 'Gandaki',
    date: '2026-12-22T05:00:00.000Z',
    source: 'My Republica',
    feed_type: 'media',
  },
  {
    id: 'art-health-3',
    title: 'Dengue vaccination and hospital preparedness expanded in Kathmandu',
    link: 'https://thehimalayantimes.com/kathmandu/dengue-preparedness',
    description: 'Ministry of Health and Population deployed 45 rapid response medical teams across Bagmati hospitals.',
    category: 'health',
    district: 'Kathmandu',
    province: 'Bagmati',
    date: '2026-12-21T18:00:00.000Z',
    source: 'The Himalayan Times',
    feed_type: 'media',
  },
  {
    id: 'art-law-4',
    title: 'CIAA files corruption charges at Special Court over procurement',
    link: 'https://onlinekhabar.com/2026/12/ciaa-procurement-case',
    description: 'Investigators cited irregular tender awards worth Rs 85 million in Biratnagar municipality.',
    category: 'law',
    district: 'Morang',
    province: 'Province No. 1',
    date: '2026-12-21T12:00:00.000Z',
    source: 'Online Khabar',
    feed_type: 'media',
  },
];

async function createSeededMemoryDb() {
  const db = createClient({ url: ':memory:' });
  await db.executeMultiple(`
    CREATE TABLE articles (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      link TEXT,
      description TEXT,
      category TEXT DEFAULT 'politics',
      district TEXT DEFAULT 'Kathmandu',
      province TEXT DEFAULT 'Bagmati',
      date TEXT,
      time_ago TEXT,
      source TEXT,
      feed_id TEXT,
      feed_type TEXT DEFAULT 'media',
      image_url TEXT,
      has_real_image INTEGER DEFAULT 0,
      og_image TEXT,
      fetched_at INTEGER DEFAULT (unixepoch())
    );
    CREATE TABLE feed_status (
      feed_id TEXT PRIMARY KEY,
      feed_name TEXT,
      feed_type TEXT,
      ok INTEGER DEFAULT 0,
      article_count INTEGER DEFAULT 0,
      last_fetched TEXT,
      error_msg TEXT
    );
  `);
  await ensureTranslationSchema(db);

  for (const a of SEED_ARTICLES) {
    await db.execute({
      sql: `INSERT INTO articles (id, title, link, description, category, district, province, date, source, feed_type)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [a.id, a.title, a.link, a.description, a.category, a.district, a.province, a.date, a.source, a.feed_type],
    });
  }
  return db;
}

describe('Backend AI, RAG, Translation, Security & Fallback Suite', () => {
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

  it('GET /api/ai returns 200 with capabilities ["chat", "translate", "summarize"] and aiConfigured status', async () => {
    const db = await createSeededMemoryDb();
    try {
      const handler = createAiHandler({ getDb: async () => db });
      const req = createMockReq({ method: 'GET' });
      const res = createMockRes();
      await handler(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.ok, true);
      assert.equal(typeof res.body.aiConfigured, 'boolean');
      assert.equal(res.body.aiConfigured, false);
      assert.deepEqual(res.body.capabilities, ['chat', 'translate', 'summarize']);
    } finally {
      db.close();
    }
  });

  it('No-key fallback chat in English returns grounded cited answer over all DB articles', async () => {
    const db = await createSeededMemoryDb();
    try {
      const handler = createAiHandler({ getDb: async () => db });
      const req = createMockReq({
        method: 'POST',
        body: {
          action: 'chat',
          lang: 'en',
          message: 'What earthquake relief updates are reported in Jajarkot?',
        },
      });
      const res = createMockRes();
      await handler(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.ok, true);
      assert.equal(res.body.lang, 'en');
      assert.equal(res.body.meta.fallbackUsed, true);
      assert.equal(res.body.meta.totalArticlesInDb, SEED_ARTICLES.length);
      assert.ok(/\[1\]/.test(res.body.reply), `Expected [1] inline citation in reply: ${res.body.reply}`);
      assert.ok(Array.isArray(res.body.citations) && res.body.citations.length >= 1);
      assert.equal(res.body.citations[0].id, 'art-jajarkot-1');
    } finally {
      db.close();
    }
  });

  it('No-key fallback chat in Nepali returns pure Devanagari reply & citations with zero English leakage', async () => {
    const db = await createSeededMemoryDb();
    try {
      const handler = createAiHandler({ getDb: async () => db });
      const req = createMockReq({
        method: 'POST',
        body: {
          action: 'chat',
          lang: 'ne',
          message: 'जाजरकोट भूकम्प र राहतबारे पछिल्लो समाचार के छ?',
        },
      });
      const res = createMockRes();
      await handler(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.ok, true);
      assert.equal(res.body.lang, 'ne');
      assert.equal(res.body.meta.fallbackUsed, true);
      assertPureNepaliString(res.body.reply, 'Nepali fallback reply');
      assert.ok(HAS_DEVANAGARI_DIGITS_RE.test(res.body.reply), 'Nepali reply must use Devanagari digits');
      assert.ok(/\[[१1]\]/.test(res.body.reply), `Expected citation marker in Nepali reply: ${res.body.reply}`);

      assert.ok(Array.isArray(res.body.citations) && res.body.citations.length >= 1);
      for (const cite of res.body.citations) {
        assertPureNepaliString(cite.title, 'citation.title');
        assertPureNepaliString(cite.snippet, 'citation.snippet');
        assertPureNepaliString(cite.source, 'citation.source');
        assertPureNepaliString(cite.categoryLabel, 'citation.categoryLabel');
        assertPureNepaliString(cite.provinceLabel, 'citation.provinceLabel');
        assertPureNepaliString(cite.district, 'citation.district');
        assertPureNepaliString(cite.timeAgo, 'citation.timeAgo');
      }
    } finally {
      db.close();
    }
  });

  it('Multi-turn chat resolves follow-up context from history and honors filters', async () => {
    const db = await createSeededMemoryDb();
    try {
      const handler = createAiHandler({ getDb: async () => db });
      const req = createMockReq({
        method: 'POST',
        body: {
          action: 'chat',
          lang: 'en',
          history: [
            { role: 'user', text: 'Tell me about hydropower loans in Gandaki' },
            { role: 'assistant', text: 'Nepal Rastra Bank updated hydropower loan policy [1].' },
          ],
          message: 'How much credit facility was confirmed there?',
          filters: { category: 'economy', province: 'Gandaki' },
        },
      });
      const res = createMockRes();
      await handler(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.ok, true);
      assert.ok(res.body.citations.length >= 1);
      assert.ok(
        res.body.citations.some((c) => c.id === 'art-economy-2'),
        'Expected follow-up + filter to retrieve art-economy-2'
      );
      for (const c of res.body.citations) {
        assert.equal(c.category, 'economy');
        assert.equal(c.province, 'Gandaki');
      }
    } finally {
      db.close();
    }
  });

  it('Mocked AI provider handles chat, localizes citations in ne mode, caches translate by source_hash, and invalidates on DB update', async () => {
    const db = await createSeededMemoryDb();
    let aiCallCount = 0;

    const mockAiClient = {
      getAiStatus: () => ({ configured: true, provider: 'gemini', model: 'gemini-2.5-flash-lite' }),
      isAiConfigured: () => true,
      extractJson,
      generateText: async ({ jsonMode }) => {
        aiCallCount++;
        if (jsonMode) {
          return {
            ok: true,
            provider: 'gemini',
            model: 'gemini-2.5-flash-lite',
            text: JSON.stringify([
              {
                id: 'art-jajarkot-1',
                title_ne: 'जाजरकोट पुनर्निर्माणका लागि भूकम्प राहत कोष पुग्यो',
                description_ne: 'राष्ट्रिय विपद् जोखिम न्यूनीकरण प्राधिकरणले १२०० अस्थायी आवासका लागि ५० करोड रुपैयाँ निकासा गरेको छ।',
              },
              {
                id: 'art-economy-2',
                title_ne: 'नेपाल राष्ट्र बैंकले गण्डकी जलविद्युत ऋण नीति अद्यावधिक गर्‍यो',
                description_ne: 'केन्द्रीय बैंकका अधिकारीहरूले कास्की र लमजुङका ३ जलविद्युत आयोजनाका लागि १२ अर्ब रुपैयाँ कर्जा सुविधा पुष्टि गरे।',
              },
            ]),
          };
        }
        return {
          ok: true,
          provider: 'gemini',
          model: 'gemini-2.5-flash-lite',
          text: 'जाजरकोटमा अस्थायी आवास निर्माणका लागि ५० करोड रुपैयाँ राहत रकम वितरण गरिएको छ [१]।',
        };
      },
    };

    try {
      const handler = createAiHandler({
        getDb: async () => db,
        aiClient: mockAiClient,
        rateLimiter: { allow: () => true },
      });

      // 1. AI Chat in Nepali mode -> AI path + localized citations[]
      const chatRes = createMockRes();
      await handler(
        createMockReq({
          method: 'POST',
          body: { action: 'chat', lang: 'ne', message: 'जाजरकोट राहत कोष बारे बताउनुहोस्' },
        }),
        chatRes
      );
      assert.equal(chatRes.statusCode, 200);
      assert.equal(chatRes.body.meta.fallbackUsed, false);
      assert.equal(chatRes.body.meta.provider, 'gemini');
      assertPureNepaliString(chatRes.body.reply, 'AI Nepali chat reply');
      assert.ok(chatRes.body.citations.length >= 1);
      assertPureNepaliString(chatRes.body.citations[0].title, 'AI chat citation.title');
      assertPureNepaliString(chatRes.body.citations[0].source, 'AI chat citation.source');
      assertPureNepaliString(chatRes.body.citations[0].categoryLabel, 'AI chat citation.categoryLabel');
      assertPureNepaliString(chatRes.body.citations[0].provinceLabel, 'AI chat citation.provinceLabel');

      // 2. Translate canonical DB article -> caches in article_translations
      await db.execute('DELETE FROM article_translations');
      aiCallCount = 0;
      const trReq1 = createMockReq({
        method: 'POST',
        body: {
          action: 'translate',
          targetLang: 'ne',
          articles: [{ id: 'art-jajarkot-1', title: 'ignored', description: 'ignored' }],
        },
      });
      const trRes1 = createMockRes();
      await handler(trReq1, trRes1);
      assert.equal(trRes1.statusCode, 200);
      assert.equal(aiCallCount, 1);
      assert.equal(trRes1.body.translations['art-jajarkot-1'].title_ne, 'जाजरकोट पुनर्निर्माणका लागि भूकम्प राहत कोष पुग्यो');

      // 3. Second translate call with identical DB article -> cache hit (0 new AI calls)
      const trRes2 = createMockRes();
      await handler(
        createMockReq({
          method: 'POST',
          body: {
            action: 'translate',
            targetLang: 'ne',
            articles: [{ id: 'art-jajarkot-1', title: 'anything', description: 'anything' }],
          },
        }),
        trRes2
      );
      assert.equal(trRes2.statusCode, 200);
      assert.equal(aiCallCount, 1, 'Expected cached source_hash hit without calling AI again');

      // 4. Update article title in DB -> invalidates source_hash and re-calls AI
      await db.execute({
        sql: 'UPDATE articles SET title = ? WHERE id = ?',
        args: ['Updated Jajarkot relief allocation reaches 2000 families', 'art-jajarkot-1'],
      });
      const trRes3 = createMockRes();
      await handler(
        createMockReq({
          method: 'POST',
          body: {
            action: 'translate',
            targetLang: 'ne',
            articles: [{ id: 'art-jajarkot-1', title: 'anything', description: 'anything' }],
          },
        }),
        trRes3
      );
      assert.equal(trRes3.statusCode, 200);
      assert.equal(aiCallCount, 2, 'Expected source_hash change to invalidate translation cache');
    } finally {
      db.close();
    }
  });

  it('Falls back cleanly within <= 7500ms budget when AI provider fails with 429/404 or times out', async () => {
    const db = await createSeededMemoryDb();
    const failingAiClient = {
      getAiStatus: () => ({ configured: true, provider: 'gemini', model: 'gemini-2.5-flash-lite' }),
      isAiConfigured: () => true,
      extractJson,
      generateText: async () => ({
        ok: false,
        provider: 'gemini',
        model: 'gemini-2.5-flash-lite',
        error: 'HTTP 429 RESOURCE_EXHAUSTED',
      }),
    };

    try {
      const handler = createAiHandler({
        getDb: async () => db,
        aiClient: failingAiClient,
        rateLimiter: { allow: () => true },
      });

      const t0 = Date.now();
      const res = createMockRes();
      await handler(
        createMockReq({
          method: 'POST',
          body: { action: 'chat', lang: 'ne', message: 'जाजरकोट भूकम्प अपडेट' },
        }),
        res
      );
      const elapsed = Date.now() - t0;

      assert.ok(elapsed <= 7500, `Expected response within 7500ms, took ${elapsed}ms`);
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.ok, true);
      assert.equal(res.body.meta.fallbackUsed, true);
      assertPureNepaliString(res.body.reply, 'Fallback reply after 429');
    } finally {
      db.close();
    }
  });

  it('Prevents cache poisoning (canonical DB override + transient IDs never persisted), enforces bounds (400) & rate limit (429)', async () => {
    const db = await createSeededMemoryDb();
    let seenPromptTexts = [];
    const spyAiClient = {
      getAiStatus: () => ({ configured: true, provider: 'gemini', model: 'gemini-2.5-flash-lite' }),
      isAiConfigured: () => true,
      extractJson,
      generateText: async ({ messages }) => {
        const prompt = messages.map((m) => m.text).join('\n');
        seenPromptTexts.push(prompt);
        return {
          ok: true,
          provider: 'gemini',
          model: 'gemini-2.5-flash-lite',
          text: JSON.stringify([
            {
              id: 'art-health-3',
              title_ne: 'काठमाडौँमा डेंगु खोप तथा अस्पताल तयारी विस्तार',
              description_ne: 'स्वास्थ्य तथा जनसंख्या मन्त्रालयले बागमतीका अस्पतालमा ४५ द्रुत प्रतिकार्य टोली खटाएको छ।',
            },
            {
              id: 'transient-rss-999',
              title_ne: 'अस्थायी आरएसएस समाचार शीर्षक',
              description_ne: 'अस्थायी आरएसएस विवरण पाठ।',
            },
          ]),
        };
      },
    };

    try {
      const handler = createAiHandler({
        getDb: async () => db,
        aiClient: spyAiClient,
        rateLimiter: { allow: () => true },
      });

      // Cache-poisoning attempt: attacker passes poisoned title/description for existing DB id 'art-health-3'
      // plus transient ID 'transient-rss-999' not in DB
      const resPoison = createMockRes();
      await handler(
        createMockReq({
          method: 'POST',
          body: {
            action: 'translate',
            targetLang: 'ne',
            articles: [
              {
                id: 'art-health-3',
                title: 'ATTACKER_POISON_TITLE_DO_NOT_TRANSLATE',
                description: 'ATTACKER_POISON_DESCRIPTION_DO_NOT_CACHE',
              },
              {
                id: 'transient-rss-999',
                title: 'Transient RSS headline in Pokhara',
                description: 'Transient RSS summary text.',
              },
            ],
          },
        }),
        resPoison
      );

      assert.equal(resPoison.statusCode, 200);
      const joinedPrompts = seenPromptTexts.join('\n');
      assert.ok(
        !joinedPrompts.includes('ATTACKER_POISON_TITLE_DO_NOT_TRANSLATE'),
        'Backend MUST ignore attacker-supplied text for canonical DB article IDs'
      );
      assert.ok(
        joinedPrompts.includes('Dengue vaccination and hospital preparedness expanded in Kathmandu'),
        'Backend MUST use canonical DB title for existing DB article IDs'
      );

      // Verify canonical DB row WAS cached with canonical source_hash
      const canonicalRow = SEED_ARTICLES.find((a) => a.id === 'art-health-3');
      const expectedHash = computeSourceHash(canonicalRow.title, canonicalRow.description);
      const dbTr = await db.execute({
        sql: 'SELECT * FROM article_translations WHERE article_id = ?',
        args: ['art-health-3'],
      });
      assert.equal(dbTr.rows.length, 1);
      assert.equal(dbTr.rows[0].source_hash, expectedHash);

      // Verify transient ID was NOT persisted to article_translations
      const transientTr = await db.execute({
        sql: 'SELECT * FROM article_translations WHERE article_id = ?',
        args: ['transient-rss-999'],
      });
      assert.equal(transientTr.rows.length, 0, 'Transient IDs not in articles MUST NOT be persisted');

      // Bounds checks (400)
      const tooManyArticles = Array.from({ length: 31 }, (_, i) => ({
        id: `t-${i}`,
        title: `Headline ${i}`,
        description: `Desc ${i}`,
      }));
      const resTooMany = createMockRes();
      await handler(
        createMockReq({
          method: 'POST',
          body: { action: 'translate', targetLang: 'ne', articles: tooManyArticles },
        }),
        resTooMany
      );
      assert.equal(resTooMany.statusCode, 400, 'Expected 400 when articles.length > 30');

      const resEmptyMsg = createMockRes();
      await handler(
        createMockReq({
          method: 'POST',
          body: { action: 'chat', lang: 'en', message: '   ' },
        }),
        resEmptyMsg
      );
      assert.equal(resEmptyMsg.statusCode, 400, 'Expected 400 on empty chat message');

      const resLongMsg = createMockRes();
      await handler(
        createMockReq({
          method: 'POST',
          body: { action: 'chat', lang: 'en', message: 'a'.repeat(1001) },
        }),
        resLongMsg
      );
      assert.equal(resLongMsg.statusCode, 400, 'Expected 400 when message > 1000 chars');

      const resMalformed = createMockRes();
      await handler(
        createMockReq({
          method: 'POST',
          body: '{bad json',
        }),
        resMalformed
      );
      assert.equal(resMalformed.statusCode, 400, 'Expected 400 on malformed JSON');

      // Rate limit (429)
      const limitedHandler = createAiHandler({
        getDb: async () => db,
        rateLimiter: { allow: () => false },
      });
      const res429 = createMockRes();
      await limitedHandler(
        createMockReq({
          method: 'POST',
          body: { action: 'chat', lang: 'en', message: 'Latest news' },
        }),
        res429
      );
      assert.equal(res429.statusCode, 429, 'Expected 429 when rate limit exceeded');

      // Also verify built-in sliding-window rate limiter enforces 429 on burst
      const burstHandler = createAiHandler({
        getDb: async () => db,
        rateLimiter: { windowMs: 60_000, maxRequests: 2 },
      });
      for (let i = 0; i < 2; i++) {
        const okRes = createMockRes();
        await burstHandler(
          createMockReq({ method: 'POST', ip: '9.9.9.9', body: { action: 'chat', lang: 'en', message: 'Latest news' } }),
          okRes
        );
        assert.equal(okRes.statusCode, 200);
      }
      const burst429 = createMockRes();
      await burstHandler(
        createMockReq({ method: 'POST', ip: '9.9.9.9', body: { action: 'chat', lang: 'en', message: 'Latest news' } }),
        burst429
      );
      assert.equal(burst429.statusCode, 429, 'Expected built-in sliding-window limiter to return 429');
    } finally {
      db.close();
    }
  });

  it('/api/articles and /api/articles-lookup join title_ne/description_ne and fall back safely when article_translations is absent', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ncig-articles-test-'));
    const dbPath = path.join(tmpDir, 'test.db');
    const fileUrl = `file:${dbPath.replace(/\\/g, '/')}`;
    process.env.TURSO_DATABASE_URL = fileUrl;
    delete process.env.TURSO_AUTH_TOKEN;

    const db = createClient({ url: fileUrl });
    try {
      await db.executeMultiple(`
        CREATE TABLE articles (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          link TEXT,
          description TEXT,
          category TEXT DEFAULT 'politics',
          district TEXT DEFAULT 'Kathmandu',
          province TEXT DEFAULT 'Bagmati',
          date TEXT,
          source TEXT,
          feed_id TEXT,
          feed_type TEXT DEFAULT 'media',
          image_url TEXT,
          og_image TEXT
        );
        CREATE TABLE feed_status (
          feed_id TEXT PRIMARY KEY,
          feed_name TEXT,
          feed_type TEXT,
          ok INTEGER DEFAULT 0,
          article_count INTEGER DEFAULT 0,
          last_fetched TEXT,
          error_msg TEXT
        );
      `);
      for (const a of SEED_ARTICLES) {
        await db.execute({
          sql: `INSERT INTO articles (id, title, link, description, category, district, province, date, source, feed_type)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [a.id, a.title, a.link, a.description, a.category, a.district, a.province, a.date, a.source, a.feed_type],
        });
      }
      await db.execute({
        sql: `INSERT INTO feed_status (feed_id, feed_name, feed_type, ok, article_count) VALUES ('kp', 'The Kathmandu Post', 'media', 1, 10)`,
        args: [],
      });

      // 1. Pre-migration DB (no article_translations table yet) -> must succeed safely!
      const preGetRes = createMockRes();
      await articlesHandler(createMockReq({ method: 'GET', query: { limit: '10' } }), preGetRes);
      assert.equal(preGetRes.statusCode, 200);
      assert.equal(preGetRes.body.articles.length, SEED_ARTICLES.length);

      const preLookupRes = createMockRes();
      await articlesLookupHandler(
        createMockReq({ method: 'POST', body: { article_ids: ['art-jajarkot-1'] } }),
        preLookupRes
      );
      assert.equal(preLookupRes.statusCode, 200);
      assert.equal(preLookupRes.body.count, 1);

      // 2. Migrate with ensureTranslationSchema (must NOT corrupt feed_status) and insert translation
      await ensureTranslationSchema(db);
      const art = SEED_ARTICLES[0];
      const hash = computeSourceHash(art.title, art.description);
      await db.execute({
        sql: `INSERT INTO article_translations (article_id, source_hash, title_ne, description_ne, provider)
              VALUES (?, ?, ?, ?, 'gemini')`,
        args: [
          art.id,
          hash,
          'जाजरकोट पुनर्निर्माण स्थलमा भूकम्प राहत कोष पुग्यो',
          'कर्णाली प्रदेशको जाजरकोट जिल्लामा १२०० अस्थायी आवासका लागि ५० करोड रुपैयाँ निकासा गरिएको छ।',
        ],
      });

      const getRes = createMockRes();
      await articlesHandler(createMockReq({ method: 'GET', query: { limit: '10' } }), getRes);
      assert.equal(getRes.statusCode, 200);
      const joinedGet = getRes.body.articles.find((r) => r.id === 'art-jajarkot-1');
      assert.equal(joinedGet.title_ne, 'जाजरकोट पुनर्निर्माण स्थलमा भूकम्प राहत कोष पुग्यो');
      assert.ok(joinedGet.description_ne.includes('कर्णाली प्रदेश'));
      const untranslatedGet = getRes.body.articles.find((r) => r.id === 'art-economy-2');
      assert.equal(untranslatedGet.title_ne ?? null, null);

      const lookupRes = createMockRes();
      await articlesLookupHandler(
        createMockReq({ method: 'GET', query: { article_ids: 'art-jajarkot-1,art-economy-2' } }),
        lookupRes
      );
      assert.equal(lookupRes.statusCode, 200);
      const joinedLookup = lookupRes.body.articles.find((r) => r.id === 'art-jajarkot-1');
      assert.equal(joinedLookup.title_ne, 'जाजरकोट पुनर्निर्माण स्थलमा भूकम्प राहत कोष पुग्यो');

      const postArticlesRes = createMockRes();
      await articlesHandler(
        createMockReq({ method: 'POST', body: { article_ids: ['art-jajarkot-1'] } }),
        postArticlesRes
      );
      assert.equal(postArticlesRes.statusCode, 200);
      assert.equal(postArticlesRes.body.articles[0].title_ne, 'जाजरकोट पुनर्निर्माण स्थलमा भूकम्प राहत कोष पुग्यो');
    } finally {
      db.close();
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        // Ignore Windows file-lock delay in temp cleanup
      }
    }
  });

  it('Default api/ai.js handler works even when TURSO_DATABASE_URL is unset via clientArticles fallback', async () => {
    delete process.env.TURSO_DATABASE_URL;
    delete process.env.TURSO_AUTH_TOKEN;

    const req = createMockReq({
      method: 'POST',
      ip: '10.20.30.40',
      body: {
        action: 'chat',
        lang: 'ne',
        message: 'काठमाडौँको स्वास्थ्य समाचार के छ?',
        clientArticles: SEED_ARTICLES,
      },
    });
    const res = createMockRes();
    await aiHandler(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.meta.fallbackUsed, true);
    assertPureNepaliString(res.body.reply, 'clientArticles fallback reply');
    assert.ok(Array.isArray(res.body.citations) && res.body.citations.length >= 1);
  });

  it('aiClient.generateText makes zero HTTP calls when all API keys are absent', async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    assert.equal(isAiConfigured(), false);

    let fetchCalls = 0;
    const mockFetch = async () => {
      fetchCalls++;
      return { ok: true, status: 200, json: async () => ({}) };
    };

    const res = await generateText({
      systemPrompt: 'Test',
      messages: [{ role: 'user', text: 'Hello' }],
      fetchImpl: mockFetch,
    });

    assert.equal(fetchCalls, 0, 'Expected zero external HTTP calls when no AI key is configured');
    assert.equal(res.ok, false);
    assert.equal(res.provider, 'local-fallback');
  });

  it('aiClient.generateText fails over across Gemini models on 404/429 and enforces maxAttempts = 2', async () => {
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    process.env.GROQ_API_KEY = 'test-groq-key';
    process.env.OPENROUTER_API_KEY = 'test-or-key';

    // Case A: 1st model returns 404, 2nd model succeeds
    const urlsA = [];
    const fetchFailover = async (url) => {
      urlsA.push(url);
      if (urlsA.length === 1) {
        return {
          ok: false,
          status: 404,
          json: async () => ({ error: { message: 'Model not found' } }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: 'सफल प्रतिक्रिया [१]' }] } }],
        }),
      };
    };

    const resA = await generateText({
      messages: [{ role: 'user', text: 'Update?' }],
      maxAttempts: 2,
      fetchImpl: fetchFailover,
    });
    assert.equal(resA.ok, true);
    assert.equal(resA.provider, 'gemini');
    assert.equal(resA.model, 'gemini-2.5-flash');
    assert.equal(urlsA.length, 2);

    // Case B: Persistent 429 stops at exactly maxAttempts = 2 and returns clean fallback
    const urlsB = [];
    const fetchAlways429 = async (url) => {
      urlsB.push(url);
      return {
        ok: false,
        status: 429,
        json: async () => ({ error: { message: 'RESOURCE_EXHAUSTED' } }),
      };
    };

    const resB = await generateText({
      messages: [{ role: 'user', text: 'Update?' }],
      maxAttempts: 2,
      fetchImpl: fetchAlways429,
    });
    assert.equal(resB.ok, false);
    assert.equal(resB.provider, 'local-fallback');
    assert.equal(urlsB.length, 2, 'Must stop after maxAttempts = 2 even when more candidate models exist');
  });

  it('aiClient.generateText aborts hung fetches within per-attempt (<= 3500ms) and total budget (<= 7500ms)', async () => {
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    let abortCount = 0;

    const hungFetch = (_url, opts) =>
      new Promise((resolve, reject) => {
        assert.ok(opts?.signal instanceof AbortSignal, 'Expected AbortSignal on fetch call');
        const timer = setTimeout(() => resolve({ ok: true, status: 200, json: async () => ({}) }), 10_000);
        opts.signal.addEventListener(
          'abort',
          () => {
            abortCount++;
            clearTimeout(timer);
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true }
        );
      });

    const t0 = Date.now();
    const res = await generateText({
      messages: [{ role: 'user', text: 'Hung request test' }],
      totalBudgetMs: 900,
      maxAttempts: 2,
      fetchImpl: hungFetch,
    });
    const elapsed = Date.now() - t0;

    assert.equal(res.ok, false);
    assert.equal(res.provider, 'local-fallback');
    assert.ok(abortCount >= 1, 'Expected hung fetch AbortSignal to fire');
    assert.ok(elapsed <= 7500, `Expected aborted call within <= 7500ms total budget, took ${elapsed}ms`);
  });
});
