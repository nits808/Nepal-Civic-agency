// ═══════════════════════════════════════════════════════════════
// Nepal Civic Agency — Unified AI Endpoint (#12 / 12 Vercel Functions)
// Supports:
//   GET  /api/ai — AI provider readiness & capabilities
//   POST /api/ai { action: 'translate', targetLang: 'ne'|'en', articles: [...] }
//   POST /api/ai { action: 'chat', message, history, lang, filters, clientArticles }
//   POST /api/ai { action: 'summarize', lang: 'en'|'ne', title, articles: [...] }
// ═══════════════════════════════════════════════════════════════

import { getTursoClient } from './_lib/turso.js';
import * as defaultAiClient from './_lib/aiClient.js';
import { translateArticlesBatch } from './_lib/translator.js';
import { answerArticleQuestion } from './_lib/articleRag.js';
import { decodeHtmlEntities, fetchFullArticleText, buildCleanExtractiveSummary } from './_lib/articleText.js';

const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 30;
const MAX_TRACKED_IPS = 2000;

function createSlidingWindowRateLimiter({
  windowMs = RATE_WINDOW_MS,
  maxRequests = RATE_MAX_REQUESTS,
  maxEntries = MAX_TRACKED_IPS,
} = {}) {
  const hits = new Map();
  let lastPrune = Date.now();

  function prune(now) {
    for (const [ip, timestamps] of hits.entries()) {
      const recent = timestamps.filter(ts => now - ts < windowMs);
      if (recent.length === 0) {
        hits.delete(ip);
      } else {
        hits.set(ip, recent);
      }
    }
    lastPrune = now;
  }

  return {
    allow(ip) {
      const now = Date.now();
      if (now - lastPrune > windowMs || hits.size > maxEntries) {
        prune(now);
      }
      // If still above maxEntries after pruning active windows, evict oldest
      while (hits.size >= maxEntries && !hits.has(ip)) {
        const oldestKey = hits.keys().next().value;
        if (oldestKey === undefined) break;
        hits.delete(oldestKey);
      }

      const prev = hits.get(ip) || [];
      const active = prev.filter(ts => now - ts < windowMs);
      if (active.length >= maxRequests) {
        hits.set(ip, active);
        return false;
      }
      active.push(now);
      hits.set(ip, active);
      return true;
    },
  };
}

function defaultGetDb() {
  const url = process.env.TURSO_DATABASE_URL?.trim();
  if (!url) return null;
  return getTursoClient();
}

function getClientIp(req) {
  const xff = req?.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  if (Array.isArray(xff) && xff.length > 0) {
    return String(xff[0]).split(',')[0].trim();
  }
  return req?.ip || req?.socket?.remoteAddress || 'unknown';
}

function parseBody(req) {
  const raw = req?.body;
  if (raw === undefined || raw === null) return { ok: true, data: {} };
  if (typeof raw === 'string') {
    if (!raw.trim()) return { ok: true, data: {} };
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: 'Request body must be a JSON object' };
      }
      return { ok: true, data: parsed };
    } catch {
      return { ok: false, error: 'Invalid JSON body' };
    }
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return { ok: true, data: raw };
  }
  return { ok: false, error: 'Request body must be a JSON object' };
}

function validateTranslatePayload(body) {
  const targetLang = body.targetLang === undefined ? 'ne' : body.targetLang;
  if (targetLang !== 'ne' && targetLang !== 'en') {
    return { ok: false, error: 'targetLang must be "ne" or "en"' };
  }

  if (!Array.isArray(body.articles) || body.articles.length === 0) {
    return { ok: false, error: 'articles must be a non-empty array' };
  }
  if (body.articles.length > 30) {
    return { ok: false, error: 'articles batch size cannot exceed 30 items' };
  }

  const normalized = [];
  for (let i = 0; i < body.articles.length; i++) {
    const item = body.articles[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: `articles[${i}] must be an object` };
    }
    if (typeof item.id !== 'string' || !item.id.trim() || item.id.length > 200) {
      return { ok: false, error: `articles[${i}].id must be a non-empty string (<= 200 chars)` };
    }
    if (item.title !== undefined && typeof item.title !== 'string') {
      return { ok: false, error: `articles[${i}].title must be a string` };
    }
    if (typeof item.title === 'string' && item.title.length > 300) {
      return { ok: false, error: `articles[${i}].title cannot exceed 300 characters` };
    }
    if (item.description !== undefined && item.description !== null && typeof item.description !== 'string') {
      return { ok: false, error: `articles[${i}].description must be a string` };
    }
    if (typeof item.description === 'string' && item.description.length > 1200) {
      return { ok: false, error: `articles[${i}].description cannot exceed 1200 characters` };
    }
    normalized.push({
      id: item.id.trim(),
      title: String(item.title || ''),
      description: String(item.description || ''),
    });
  }

  return { ok: true, targetLang, articles: normalized };
}

function validateChatPayload(body) {
  if (typeof body.message !== 'string' || !body.message.trim()) {
    return { ok: false, error: 'message must be a non-empty string' };
  }
  const message = body.message.trim();
  if (message.length > 1000) {
    return { ok: false, error: 'message cannot exceed 1000 characters' };
  }

  const lang = body.lang === undefined ? 'en' : body.lang;
  if (lang !== 'en' && lang !== 'ne') {
    return { ok: false, error: 'lang must be "en" or "ne"' };
  }

  let history = [];
  if (body.history !== undefined) {
    if (!Array.isArray(body.history)) {
      return { ok: false, error: 'history must be an array' };
    }
    if (body.history.length > 12) {
      return { ok: false, error: 'history cannot exceed 12 turns' };
    }
    for (let i = 0; i < body.history.length; i++) {
      const turn = body.history[i];
      if (!turn || typeof turn !== 'object' || Array.isArray(turn)) {
        return { ok: false, error: `history[${i}] must be an object` };
      }
      const turnText = turn.text ?? turn.content;
      if (typeof turnText !== 'string') {
        return { ok: false, error: `history[${i}].text must be a string` };
      }
      if (turnText.length > 1000) {
        return { ok: false, error: `history[${i}].text cannot exceed 1000 characters` };
      }
      history.push({
        role: turn.role === 'bot' || turn.role === 'assistant' || turn.role === 'model' ? 'assistant' : 'user',
        text: turnText.trim(),
      });
    }
  }

  let filters = {};
  if (body.filters !== undefined) {
    if (!body.filters || typeof body.filters !== 'object' || Array.isArray(body.filters)) {
      return { ok: false, error: 'filters must be an object' };
    }
    if (body.filters.category !== undefined && typeof body.filters.category !== 'string') {
      return { ok: false, error: 'filters.category must be a string' };
    }
    if (body.filters.province !== undefined && typeof body.filters.province !== 'string') {
      return { ok: false, error: 'filters.province must be a string' };
    }
    filters = {
      ...(body.filters.category ? { category: body.filters.category.trim().slice(0, 60) } : {}),
      ...(body.filters.province ? { province: body.filters.province.trim().slice(0, 60) } : {}),
    };
  }

  let clientArticles = [];
  if (body.clientArticles !== undefined) {
    if (!Array.isArray(body.clientArticles)) {
      return { ok: false, error: 'clientArticles must be an array' };
    }
    if (body.clientArticles.length > 30) {
      return { ok: false, error: 'clientArticles cannot exceed 30 items' };
    }
    clientArticles = body.clientArticles
      .filter(a => a && typeof a === 'object' && typeof a.title === 'string')
      .map((a, idx) => ({
        id: typeof a.id === 'string' && a.id.trim() ? a.id.trim().slice(0, 200) : `client-${idx + 1}`,
        title: String(a.title || '').slice(0, 300),
        description: String(a.description || '').slice(0, 1200),
        category: typeof a.category === 'string' ? a.category.slice(0, 60) : 'politics',
        province: typeof a.province === 'string' ? a.province.slice(0, 60) : 'Bagmati',
        district: typeof a.district === 'string' ? a.district.slice(0, 60) : 'Kathmandu',
        source: typeof a.source === 'string' ? a.source.slice(0, 120) : 'Nepal Civic Agency',
        date: typeof a.date === 'string' ? a.date.slice(0, 60) : '',
        timeAgo: typeof a.timeAgo === 'string' ? a.timeAgo.slice(0, 40) : '',
        link: typeof a.link === 'string' ? a.link.slice(0, 500) : '',
      }));
  }

  return { ok: true, message, lang, history, filters, clientArticles };
}

function validateSummarizePayload(body) {
  const lang = body.lang === 'ne' ? 'ne' : 'en';
  if (body.lang !== undefined && body.lang !== 'en' && body.lang !== 'ne') {
    return { ok: false, error: 'lang must be "en" or "ne"' };
  }
  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 320) : '';
  if (!Array.isArray(body.articles) || body.articles.length === 0) {
    return { ok: false, error: 'articles must be a non-empty array' };
  }
  const articles = body.articles
    .slice(0, 10)
    .filter(a => a && typeof a === 'object')
    .map(a => ({
      title: decodeHtmlEntities(String(a.title || '')).trim().slice(0, 300),
      description: decodeHtmlEntities(String(a.description || '')).trim().slice(0, 1500),
      source: decodeHtmlEntities(String(a.source || 'News Outlet')).trim().slice(0, 100),
      date: String(a.date || '').trim().slice(0, 40),
      url: typeof a.url === 'string' && /^https?:\/\//i.test(a.url.trim()) ? a.url.trim().slice(0, 600) : '',
    }))
    .filter(a => a.title || a.description);

  const primaryUrl = (typeof body.url === 'string' && /^https?:\/\//i.test(body.url.trim()))
    ? body.url.trim().slice(0, 600)
    : (articles[0]?.url || '');

  if (articles.length === 0) {
    return { ok: false, error: 'articles must include at least one title or description' };
  }

  return { ok: true, lang, title: decodeHtmlEntities(title), articles, primaryUrl };
}

function buildSummarizePrompt({ lang, title, articles }) {
  const evidence = articles
    .map((a, i) => {
      const parts = [`[${i + 1}] (${a.source}${a.date ? `, ${a.date.slice(0, 10)}` : ''}) ${a.title}`];
      if (a.description) parts.push(`Excerpt: ${a.description}`);
      return parts.join('\n');
    })
    .join('\n\n');

  const systemPrompt = lang === 'ne'
    ? [
        'तपाईं नेपाल सिभिक एजेन्सीका वरिष्ठ सम्पादक हुनुहुन्छ।',
        'दिइएका स्रोत समाचारहरू मात्र प्रयोग गरी शुद्ध, सरल र पत्रकारिता शैलीको नेपाली (देवनागरी) मा पूर्ण र सटीक सारांश तयार गर्नुहोस्।',
        'अंग्रेजी शब्द वा अनुमान नराख्नुहोस्। वाक्य अधुरो नछोड्नुहोस्।',
        'तलको JSON संरचनामा मात्र जवाफ दिनुहोस्:',
        '{"summary":"२ वाक्यको स्पष्ट मुख्य सारांश","detailedSummary":"स्रोत समाचारहरूका सबै मुख्य तथ्य, पृष्ठभूमि, संख्या, संलग्न निकाय र प्रभाव समेटिएको २ देखि ३ पूर्ण अनुच्छेदको विस्तृत समाचार सारांश (वाक्यहरू बीच \\n\\n प्रयोग गर्नुहोस्)","keyPoints":["मुख्य तथ्य १","मुख्य तथ्य २","मुख्य तथ्य ३","मुख्य तथ्य ४"],"whyItMatters":"सार्वजनिक वा नीतिगत प्रभाव १ वाक्यमा"}',
      ].join('\n')
    : [
        'You are a senior editor at Nepal Civic Agency.',
        'Synthesize ONLY the facts present in the source reports below. Never invent numbers, names, dates, or claims. Never cut sentences off halfway.',
        'Do NOT write generic filler like "Verified across X outlets" or "Institutions mentioned". Every sentence and bullet must state concrete facts, decisions, figures, actors, or developments from the reports.',
        'Respond strictly in JSON matching this schema:',
        '{"summary":"2 crisp journalistic sentences covering the core news","detailedSummary":"2 to 3 complete, thorough paragraphs separated by \\n\\n covering all reported facts, context, key actors, figures, and developments without truncation","keyPoints":["Concrete fact 1","Concrete fact 2","Concrete fact 3","Concrete fact 4"],"whyItMatters":"1 concise sentence on public or civic impact"}',
      ].join('\n');

  const userPrompt = [
    title ? `Story Headline: ${title}` : '',
    'Source Reports:',
    evidence,
  ].filter(Boolean).join('\n\n');

  return { systemPrompt, userPrompt };
}

export function createAiHandler({
  getDb = defaultGetDb,
  aiClient = defaultAiClient,
  rateLimiter,
} = {}) {
  let limiter = null;
  if (rateLimiter === false) {
    limiter = { allow: () => ({ allowed: true }) };
  } else if (typeof rateLimiter === 'function') {
    limiter = {
      allow: async (ip) => {
        const result = await rateLimiter(ip);
        if (typeof result === 'boolean') return { allowed: result };
        if (result && typeof result === 'object') {
          return {
            allowed: Boolean(result.allowed),
            retryAfterSec: result.retryAfterSec,
          };
        }
        return { allowed: Boolean(result) };
      },
    };
  } else if (rateLimiter && typeof rateLimiter.allow === 'function') {
    limiter = {
      allow: async (ip) => {
        const result = await rateLimiter.allow(ip);
        if (typeof result === 'boolean') return { allowed: result };
        if (result && typeof result === 'object') return result;
        return { allowed: Boolean(result) };
      },
    };
  } else if (rateLimiter && typeof rateLimiter === 'object') {
    limiter = createSlidingWindowRateLimiter(rateLimiter);
  } else {
    limiter = createSlidingWindowRateLimiter();
  }

  return async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }

    if (req.method === 'GET') {
      const status = aiClient.getAiStatus();
      return res.status(200).json({
        ok: true,
        aiConfigured: Boolean(status.configured),
        provider: status.provider,
        model: status.model,
        capabilities: ['chat', 'translate', 'summarize'],
      });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ ok: false, error: 'Method not allowed' });
    }

    const parsed = parseBody(req);
    if (!parsed.ok) {
      return res.status(400).json({ ok: false, error: parsed.error });
    }
    const body = parsed.data;

    // Rate limiting check
    const ip = getClientIp(req);
    const rateResult = await limiter.allow(ip);
    const isAllowed = typeof rateResult === 'boolean' ? rateResult : Boolean(rateResult?.allowed);
    if (!isAllowed) {
      if (rateResult && Number.isFinite(rateResult.retryAfterSec)) {
        res.setHeader('Retry-After', String(Math.max(1, Math.ceil(rateResult.retryAfterSec))));
      }
      const isNe = body.lang === 'ne' || body.targetLang === 'ne';
      return res.status(429).json({
        ok: false,
        error: isNe
          ? 'धेरै अनुरोधहरू पठाइयो। कृपया एक मिनेटपछि पुनः प्रयास गर्नुहोस्।'
          : 'Too many requests. Please try again in a minute.',
      });
    }

    const action = body.action || 'chat';

    let db = null;
    try {
      db = await getDb();
    } catch {
      db = null;
    }

    try {
      if (action === 'translate') {
        const validation = validateTranslatePayload(body);
        if (!validation.ok) {
          return res.status(400).json({ ok: false, error: validation.error });
        }

        const result = await translateArticlesBatch(
          db,
          validation.articles,
          validation.targetLang,
          { aiClient, totalBudgetMs: 7500 }
        );

        return res.status(200).json({
          ok: true,
          targetLang: validation.targetLang,
          translations: result.translations,
          provider: result.provider,
          fallbackUsed: result.fallbackUsed,
        });
      }

      if (action === 'chat') {
        const validation = validateChatPayload(body);
        if (!validation.ok) {
          return res.status(400).json({ ok: false, error: validation.error });
        }

        const result = await answerArticleQuestion({
          db,
          message: validation.message,
          history: validation.history,
          lang: validation.lang,
          filters: validation.filters,
          clientArticles: validation.clientArticles,
          aiClient,
          totalBudgetMs: 7500,
        });

        return res.status(200).json({
          ok: true,
          reply: result.reply,
          lang: result.lang,
          citations: result.citations,
          meta: result.meta,
        });
      }

      if (action === 'summarize') {
        const validation = validateSummarizePayload(body);
        if (!validation.ok) {
          return res.status(400).json({ ok: false, error: validation.error });
        }

        // If the primary RSS snippet is short or cut off mid-sentence, fetch the real publisher article text
        let enrichedArticles = validation.articles;
        let extractedFullText = '';
        const firstDesc = validation.articles[0]?.description || '';
        const looksTruncated = firstDesc.length < 450 || !/[.!?।]["'”’)]*$/.test(firstDesc.trim());
        if (validation.primaryUrl && looksTruncated) {
          try {
            extractedFullText = await fetchFullArticleText(validation.primaryUrl, { timeoutMs: 4000 });
            if (extractedFullText && extractedFullText.length > firstDesc.length + 80) {
              enrichedArticles = [
                {
                  ...validation.articles[0],
                  description: extractedFullText.slice(0, 3200),
                },
                ...validation.articles.slice(1),
              ];
            }
          } catch {
            extractedFullText = '';
          }
        }

        const extractiveFallback = extractedFullText
          ? buildCleanExtractiveSummary(extractedFullText)
          : { summary: null, detailedSummary: null };

        if (!aiClient.isAiConfigured?.()) {
          if (extractiveFallback.detailedSummary) {
            res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
            return res.status(200).json({
              ok: true,
              lang: validation.lang,
              provider: 'article-extract',
              model: null,
              fallbackUsed: false,
              summary: extractiveFallback.summary,
              detailedSummary: extractiveFallback.detailedSummary,
              keyPoints: [],
              whyItMatters: null,
            });
          }
          return res.status(200).json({
            ok: true,
            lang: validation.lang,
            provider: 'local-fallback',
            model: null,
            fallbackUsed: true,
            summary: null,
            detailedSummary: null,
            keyPoints: [],
            whyItMatters: null,
          });
        }

        const { systemPrompt, userPrompt } = buildSummarizePrompt({
          ...validation,
          articles: enrichedArticles,
        });
        const aiRes = await aiClient.generateText({
          systemPrompt,
          messages: [{ role: 'user', text: userPrompt }],
          temperature: 0.15,
          maxOutputTokens: 1100,
          jsonMode: true,
          totalBudgetMs: 7000,
          maxAttempts: 2,
        });

        const parsedJson = aiRes.ok ? aiClient.extractJson(aiRes.text) : null;
        const summary = typeof parsedJson?.summary === 'string' ? parsedJson.summary.trim() : '';
        const detailedSummary = typeof parsedJson?.detailedSummary === 'string' ? parsedJson.detailedSummary.trim() : '';
        const keyPoints = Array.isArray(parsedJson?.keyPoints)
          ? parsedJson.keyPoints.map(p => String(p || '').trim()).filter(Boolean).slice(0, 5)
          : [];
        const whyItMatters = typeof parsedJson?.whyItMatters === 'string' ? parsedJson.whyItMatters.trim() : '';

        if (!aiRes.ok || (!summary && !detailedSummary && keyPoints.length === 0)) {
          if (extractiveFallback.detailedSummary) {
            res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
            return res.status(200).json({
              ok: true,
              lang: validation.lang,
              provider: 'article-extract',
              model: null,
              fallbackUsed: false,
              summary: extractiveFallback.summary,
              detailedSummary: extractiveFallback.detailedSummary,
              keyPoints: [],
              whyItMatters: null,
            });
          }
          return res.status(200).json({
            ok: true,
            lang: validation.lang,
            provider: 'local-fallback',
            model: null,
            fallbackUsed: true,
            summary: null,
            detailedSummary: null,
            keyPoints: [],
            whyItMatters: null,
          });
        }

        res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
        return res.status(200).json({
          ok: true,
          lang: validation.lang,
          provider: aiRes.provider,
          model: aiRes.model,
          fallbackUsed: false,
          summary: summary || extractiveFallback.summary || null,
          detailedSummary: detailedSummary || extractiveFallback.detailedSummary || null,
          keyPoints,
          whyItMatters: whyItMatters || null,
        });
      }

      return res.status(400).json({ ok: false, error: `Unsupported action: ${String(action)}` });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: err?.message || 'Internal AI handler error',
      });
    }
  };
}

export default createAiHandler();
