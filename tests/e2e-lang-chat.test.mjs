import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';
import puppeteer from 'puppeteer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');

const HAS_LATIN_RE = /[A-Za-z]/;
const HAS_DEVANAGARI_DIGITS_RE = /[०-९]/;

const SAMPLE_ENGLISH_ARTICLES = [
  {
    id: 'en-art-1',
    title: 'Earthquake relief funds reach Jajarkot reconstruction sites',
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
    title: 'Health Ministry expands dengue clinic network in Pokhara',
    description: 'Doctors confirmed 180 recoveries and opened 5 new diagnostic wards.',
    category: 'health',
    district: 'Kaski',
    province: 'Gandaki',
    date: '2026-12-21T20:00:00.000Z',
    timeAgo: '14h ago',
    source: 'The Himalayan Times',
    feedType: 'media',
    link: 'https://thehimalayantimes.com/kathmandu/dengue-clinic',
  },
];

async function clickLangToggle(page, targetLang) {
  await page.waitForSelector('[data-testid="global-lang-toggle"]', { timeout: 10000 });
  const clicked = await page.evaluate((lang) => {
    const root = document.querySelector('[data-testid="global-lang-toggle"]');
    if (!root) return false;
    const buttons = Array.from(root.querySelectorAll('button'));
    if (buttons.length > 0) {
      const target = buttons.find((b) => {
        const txt = (b.textContent || '').trim();
        return lang === 'ne' ? /ने|नेपाली/.test(txt) : /EN|English|अं|अंग्रेजी/i.test(txt);
      });
      if (target) {
        target.click();
        return true;
      }
    }
    root.click();
    return true;
  }, targetLang);
  assert.ok(clicked, `Failed to click language toggle for "${targetLang}"`);
}

async function assertZeroVisibleEnglishOnPage(page, routeLabel) {
  const report = await page.evaluate(() => {
    const bodyText = (document.body?.innerText || '').trim();
    const svgTexts = Array.from(document.querySelectorAll('svg text'))
      .map((el) => (el.textContent || '').trim())
      .filter(Boolean);
    const placeholders = Array.from(document.querySelectorAll('input[placeholder], textarea[placeholder]'))
      .map((el) => el.getAttribute('placeholder') || '')
      .filter(Boolean);
    return { bodyText, svgTexts, placeholders, title: document.title, htmlLang: document.documentElement.lang };
  });

  assert.equal(report.htmlLang, 'ne', `[${routeLabel}] Expected <html lang="ne">, got "${report.htmlLang}"`);
  assert.ok(!HAS_LATIN_RE.test(report.title), `[${routeLabel}] document.title leaked English: "${report.title}"`);

  const bodyWords = report.bodyText.match(/[A-Za-z][A-Za-z0-9\-']*/g);
  assert.ok(
    !bodyWords,
    `[${routeLabel}] Visible DOM text leaked English words: ${JSON.stringify(bodyWords?.slice(0, 15))}\nText sample: ${report.bodyText.slice(0, 400)}`
  );

  for (const t of report.svgTexts) {
    assert.ok(!HAS_LATIN_RE.test(t), `[${routeLabel}] SVG <text> leaked English: "${t}"`);
  }
  for (const ph of report.placeholders) {
    assert.ok(!HAS_LATIN_RE.test(ph), `[${routeLabel}] Input placeholder leaked English: "${ph}"`);
  }
}

describe('Browser E2E Persistence, Pure Nepali Rendering, #/editor Isolation & Bilingual Chat', () => {
  let previewServer;
  let browser;
  let baseUrl;
  let aiChatRequests = [];

  before(async () => {
    await build({ root: FRONTEND_DIR, logLevel: 'silent' });
    previewServer = await preview({
      root: FRONTEND_DIR,
      preview: { port: 0, strictPort: false, host: '127.0.0.1' },
      logLevel: 'silent',
    });
    baseUrl = previewServer.resolvedUrls.local[0].replace(/\/+$/, '');
    browser = await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });
  });

  after(async () => {
    if (browser) await browser.close();
    if (previewServer) await previewServer.close();
  });

  async function setupInterceptedPage() {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    await page.setRequestInterception(true);

    page.on('request', (req) => {
      const url = req.url();
      const parsed = new URL(url);

      if (parsed.origin !== new URL(baseUrl).origin) {
        if (url.includes('earthquake.usgs.gov')) {
          return req.respond({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ features: [] }),
          });
        }
        return req.abort();
      }

      if (parsed.pathname === '/api/health') {
        return req.respond({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ status: 'ok', service: 'ncig-backend', engine: 'turso-libsql', wsEnabled: false }),
        });
      }

      if (parsed.pathname === '/api/articles') {
        return req.respond({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            articles: SAMPLE_ENGLISH_ARTICLES,
            feedStatus: {
              kp: { ok: true, count: 12, name: 'The Kathmandu Post', type: 'media' },
            },
            total: SAMPLE_ENGLISH_ARTICLES.length,
            timestamp: new Date().toISOString(),
          }),
        });
      }

      if (parsed.pathname === '/api/sentiment') {
        return req.respond({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            overall: 18,
            label: { label: 'Positive', emoji: '🟡', color: '#84cc16' },
            totalArticles: 3,
            scoredArticles: 3,
            byCategory: {
              economy: { avg: 25, count: 1, sentiment: { label: 'Positive', emoji: '🟡', color: '#84cc16' } },
              disaster: { avg: -20, count: 1, sentiment: { label: 'Negative', emoji: '🟠', color: '#f59e0b' } },
            },
            byProvince: {
              Bagmati: { avg: 25, count: 1, sentiment: { label: 'Positive', emoji: '🟡', color: '#84cc16' } },
              Karnali: { avg: -20, count: 1, sentiment: { label: 'Negative', emoji: '🟠', color: '#f59e0b' } },
            },
            trend: [
              { hour: '01 PM', score: 10, count: 2 },
              { hour: '02 PM', score: 18, count: 3 },
            ],
            topPositive: [
              { ...SAMPLE_ENGLISH_ARTICLES[1], sentiment: { score: 25, impact: 40, label: 'Positive', emoji: '🟡', topSignals: [{ phrase: 'hydropower', weight: 3 }] } },
            ],
            topNegative: [
              { ...SAMPLE_ENGLISH_ARTICLES[0], sentiment: { score: -20, impact: 50, label: 'Negative', emoji: '🟠', topSignals: [{ phrase: 'earthquake', weight: -5 }] } },
            ],
            topKeywords: [
              { phrase: 'hydropower', count: 2, weight: 3, sentiment: { label: 'Positive', color: '#84cc16' } },
              { phrase: 'earthquake', count: 1, weight: -5, sentiment: { label: 'Negative', color: '#f59e0b' } },
            ],
            generatedAt: new Date().toISOString(),
          }),
        });
      }

      if (parsed.pathname === '/api/clusters') {
        return req.respond({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ clusters: [], total: 0, multiSourceCount: 0 }),
        });
      }

      if (parsed.pathname === '/api/radio-status') {
        return req.respond({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ checkedAt: new Date().toISOString(), stations: {} }),
        });
      }

      if (parsed.pathname === '/api/editor-auth') {
        return req.respond({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, authenticated: false, configured: true }),
        });
      }

      if (parsed.pathname === '/api/ai') {
        if (req.method() === 'GET') {
          return req.respond({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: true, aiConfigured: false, provider: 'local-fallback', model: null, capabilities: ['chat', 'translate'] }),
          });
        }

        let payload = {};
        try { payload = JSON.parse(req.postData() || '{}'); } catch {}

        if (payload.action === 'translate') {
          const translations = {};
          for (const a of payload.articles || []) {
            translations[a.id] = {
              title_ne: 'जाजरकोट पुनर्निर्माण स्थलमा भूकम्प राहत कोष पुग्यो',
              description_ne: 'कर्णालीका गाउँहरूमा ४५० राहत सामग्री र २ करोड रुपैयाँ आपतकालीन सहायता वितरण गरिएको छ।',
              provider: 'local-dictionary',
            };
          }
          return req.respond({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: true, targetLang: 'ne', translations, provider: 'local-dictionary', fallbackUsed: true }),
          });
        }

        aiChatRequests.push(payload);
        const isNe = payload.lang === 'ne';
        return req.respond({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            lang: isNe ? 'ne' : 'en',
            reply: isNe
              ? 'जाजरकोट पुनर्निर्माणका लागि ४५० राहत सामग्री र २ करोड रुपैयाँ सहायता वितरण गरिएको छ [१]।'
              : 'Emergency teams disbursed Rs 20 million and 450 relief kits in Jajarkot [1].',
            citations: [
              isNe
                ? {
                    num: 1,
                    id: 'en-art-1',
                    title: 'जाजरकोट पुनर्निर्माण स्थलमा भूकम्प राहत कोष पुग्यो',
                    source: 'द काठमाडौँ पोस्ट',
                    category: 'disaster',
                    categoryLabel: 'विपद्',
                    province: 'Karnali',
                    provinceLabel: 'कर्णाली प्रदेश',
                    district: 'जाजरकोट',
                    date: '2026-12-22T07:30:00.000Z',
                    timeAgo: '२ घण्टा अघि',
                    link: 'https://kathmandupost.com/national/jajarkot-relief',
                    snippet: 'कर्णालीका गाउँहरूमा ४५० राहत सामग्री र २ करोड रुपैयाँ सहायता वितरण गरिएको छ।',
                  }
                : {
                    num: 1,
                    id: 'en-art-1',
                    title: 'Earthquake relief funds reach Jajarkot reconstruction sites',
                    source: 'The Kathmandu Post',
                    category: 'disaster',
                    categoryLabel: 'Disaster',
                    province: 'Karnali',
                    provinceLabel: 'Karnali',
                    district: 'Jajarkot',
                    date: '2026-12-22T07:30:00.000Z',
                    timeAgo: '2h ago',
                    link: 'https://kathmandupost.com/national/jajarkot-relief',
                    snippet: 'Emergency teams distributed 450 relief kits and Rs 20 million in Jajarkot.',
                  },
            ],
            meta: {
              provider: 'local-fallback',
              model: null,
              fallbackUsed: true,
              totalArticlesInDb: 3,
              matchedCount: 1,
              lang: isNe ? 'ne' : 'en',
            },
          }),
        });
      }

      return req.continue();
    });

    return page;
  }

  it('Persists Nepali toggle in localStorage & hash, eliminates English across public routes, and isolates #/editor', async () => {
    const page = await setupInterceptedPage();
    try {
      await page.goto(`${baseUrl}/#/`, { waitUntil: 'networkidle0' });
      await page.waitForSelector('[data-testid="global-lang-toggle"]', { timeout: 10000 });

      // Switch to Nepali
      await clickLangToggle(page, 'ne');
      await page.waitForFunction(
        () => localStorage.getItem('ncig_newsroom_lang_v1') === 'ne' && document.documentElement.lang === 'ne',
        { timeout: 5000 }
      );

      const initialState = await page.evaluate(() => ({
        stored: localStorage.getItem('ncig_newsroom_lang_v1'),
        hash: window.location.hash,
        lang: document.documentElement.lang,
        title: document.title,
      }));
      assert.equal(initialState.stored, 'ne');
      assert.ok(initialState.hash.includes('lang=ne'), `Expected ?lang=ne in hash, got ${initialState.hash}`);
      assert.equal(initialState.lang, 'ne');
      assert.ok(!HAS_LATIN_RE.test(initialState.title), `Expected localized title, got ${initialState.title}`);

      // Reload & verify persistence
      await page.reload({ waitUntil: 'networkidle0' });
      await page.waitForFunction(() => document.documentElement.lang === 'ne', { timeout: 5000 });

      // Check every public route in Nepali mode
      const publicRoutes = [
        '#/front?lang=ne',
        '#/dashboard?lang=ne',
        '#/map?lang=ne',
        '#/projects?lang=ne',
        '#/analytics?lang=ne',
        '#/sentiment?lang=ne',
        '#/explorer?lang=ne',
        '#/chat?lang=ne',
        '#/story?id=en-art-1&lang=ne',
      ];

      const routeFailures = [];
      for (const route of publicRoutes) {
        await page.evaluate((r) => { window.location.hash = r; }, route);
        await new Promise((r) => setTimeout(r, 350));
        try {
          await assertZeroVisibleEnglishOnPage(page, route);
        } catch (err) {
          routeFailures.push(err.message);
        }
      }
      assert.equal(
        routeFailures.length,
        0,
        `English leakage on ${routeFailures.length} public route(s):\n\n${routeFailures.join('\n\n')}`
      );

      // Navigate to #/editor -> MUST remain purely English without overwriting saved 'ne' preference
      await page.evaluate(() => { window.location.hash = '#/editor'; });
      await page.waitForFunction(
        () => document.documentElement.lang === 'en' && /Editor Sign In|PRIVATE WORKSTATION|Editor Workstation/i.test(document.body.innerText),
        { timeout: 5000 }
      );

      const editorCheck = await page.evaluate(() => ({
        htmlLang: document.documentElement.lang,
        hasToggle: Boolean(document.querySelector('[data-testid="global-lang-toggle"]')),
        storedPref: localStorage.getItem('ncig_newsroom_lang_v1'),
        bodyText: document.body.innerText,
      }));
      assert.equal(editorCheck.htmlLang, 'en', '#/editor must force <html lang="en">');
      assert.equal(editorCheck.hasToggle, false, '#/editor must not show public language toggle');
      assert.equal(editorCheck.storedPref, 'ne', '#/editor must preserve saved ncig_newsroom_lang_v1 preference');
      assert.ok(
        /Editor Sign In|Editor Workstation|PRIVATE WORKSTATION/i.test(editorCheck.bodyText),
        'Expected English Editor Workstation UI on #/editor'
      );

      // Navigate back to #/ -> Nepali mode restores immediately
      await page.evaluate(() => { window.location.hash = '#/'; });
      await page.waitForFunction(() => document.documentElement.lang === 'ne', { timeout: 5000 });
    } finally {
      await page.close();
    }
  });

  it('Supports multi-turn bilingual Q&A in #/chat with grounded replies & clickable citations in EN and NE', async () => {
    aiChatRequests = [];
    const page = await setupInterceptedPage();
    try {
      await page.goto(`${baseUrl}/#/chat?lang=en`, { waitUntil: 'networkidle0' });
      await page.waitForSelector('.chat-in', { timeout: 10000 });

      // Turn 1 (English)
      await page.type('.chat-in', 'Earthquake relief in Jajarkot');
      await page.click('.chat-send');
      await page.waitForFunction(() => document.body.innerText.includes('Rs 20 million'), { timeout: 5000 });

      // Turn 2 (English follow-up -> verifies history is sent)
      await page.type('.chat-in', 'How many relief kits were distributed?');
      await page.click('.chat-send');
      await page.waitForFunction(() => {
        const msgs = document.querySelectorAll('.msg.bot');
        return msgs.length >= 3;
      }, { timeout: 5000 });

      assert.equal(aiChatRequests.length, 2);
      assert.equal(aiChatRequests[1].lang, 'en');
      assert.ok(Array.isArray(aiChatRequests[1].history) && aiChatRequests[1].history.length >= 2, 'Expected multi-turn history in turn 2 payload');

      // Switch to Nepali and test multi-turn Q&A
      await clickLangToggle(page, 'ne');
      await page.waitForFunction(() => document.documentElement.lang === 'ne', { timeout: 5000 });

      await page.type('.chat-in', 'जाजरकोट भूकम्प राहत अपडेट');
      await page.click('.chat-send');
      await page.waitForFunction(() => document.body.innerText.includes('४५० राहत सामग्री'), { timeout: 5000 });

      await page.type('.chat-in', 'कति रकम वितरण भयो?');
      await page.click('.chat-send');
      await page.waitForFunction(() => document.querySelectorAll('.msg.bot').length >= 5, { timeout: 5000 });

      const lastReq = aiChatRequests[aiChatRequests.length - 1];
      assert.equal(lastReq.lang, 'ne');
      assert.ok(Array.isArray(lastReq.history) && lastReq.history.length >= 2);

      // Verify zero English leakage on #/chat in Nepali mode + Devanagari citation numerals
      await assertZeroVisibleEnglishOnPage(page, '#/chat?lang=ne');
      const chatText = await page.evaluate(() => document.querySelector('.chat-msgs')?.innerText || '');
      assert.ok(HAS_DEVANAGARI_DIGITS_RE.test(chatText), 'Expected Devanagari numerals in Nepali chat & citations');

      // Click internal citation -> navigates to #/story?id=en-art-1...
      const clickedCitation = await page.evaluate(() => {
        const candidates = Array.from(document.querySelectorAll('.chat-msgs button, .chat-msgs a'));
        const internal = candidates.find((el) => {
          const text = el.textContent || '';
          const href = el.getAttribute('href') || '';
          return text.includes('जाजरकोट') || href.includes('story');
        });
        if (!internal) return false;
        internal.click();
        return true;
      });
      assert.ok(clickedCitation, 'Expected clickable citation element in chat');
      await page.waitForFunction(() => window.location.hash.includes('#/story') && window.location.hash.includes('en-art-1'), { timeout: 5000 });
    } finally {
      await page.close();
    }
  });
});
