// ═══════════════════════════════════════════════════════════════
// Nepal Civic Agency — Free-Tier Hosted AI Client
// Primary: Google Gemini Developer API (REST, zero extra deps)
// Secondary (optional): Groq, OpenRouter
// Enforces strict <= 7.5s total request deadline for Vercel Hobby
// ═══════════════════════════════════════════════════════════════

const DEFAULT_GEMINI_MODELS = [
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-3-flash-preview',
  'gemini-3.5-flash-lite',
];

const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-20b';
const DEFAULT_OPENROUTER_MODEL = 'google/gemini-2.0-flash-exp:free';

function readEnvKey(name) {
  const val = process.env[name];
  return typeof val === 'string' ? val.trim() : '';
}

export function getGeminiCandidateModels() {
  const configured = readEnvKey('GEMINI_MODEL');
  const raw = [configured, ...DEFAULT_GEMINI_MODELS].filter(Boolean);
  return [...new Set(raw)];
}

export function isAiConfigured() {
  return Boolean(
    readEnvKey('GEMINI_API_KEY') ||
    readEnvKey('GROQ_API_KEY') ||
    readEnvKey('OPENROUTER_API_KEY')
  );
}

export function getAiStatus() {
  const geminiKey = readEnvKey('GEMINI_API_KEY');
  if (geminiKey) {
    return {
      configured: true,
      provider: 'gemini',
      model: getGeminiCandidateModels()[0] || 'gemini-2.5-flash-lite',
    };
  }

  const groqKey = readEnvKey('GROQ_API_KEY');
  if (groqKey) {
    return {
      configured: true,
      provider: 'groq',
      model: readEnvKey('GROQ_MODEL') || DEFAULT_GROQ_MODEL,
    };
  }

  const openRouterKey = readEnvKey('OPENROUTER_API_KEY');
  if (openRouterKey) {
    return {
      configured: true,
      provider: 'openrouter',
      model: readEnvKey('OPENROUTER_MODEL') || DEFAULT_OPENROUTER_MODEL,
    };
  }

  return {
    configured: false,
    provider: 'local-fallback',
    model: null,
  };
}

export function extractJson(text) {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (!trimmed) return null;

  // 1. Direct parse
  try {
    return JSON.parse(trimmed);
  } catch {}

  // 2. Fenced code block ```json ... ``` or ``` ... ```
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch {}
  }

  // 3. First JSON array or object span
  const firstArr = trimmed.indexOf('[');
  const firstObj = trimmed.indexOf('{');
  const startCandidates = [firstArr, firstObj].filter(i => i >= 0);
  if (startCandidates.length > 0) {
    const start = Math.min(...startCandidates);
    const openChar = trimmed[start];
    const closeChar = openChar === '[' ? ']' : '}';
    const end = trimmed.lastIndexOf(closeChar);
    if (end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {}
    }
  }

  return null;
}

function normalizeMessages(messages = []) {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter(m => m && typeof (m.text ?? m.content) === 'string' && (m.text ?? m.content).trim().length > 0)
    .map(m => ({
      role: (m.role === 'assistant' || m.role === 'bot' || m.role === 'model') ? 'assistant' : 'user',
      text: String(m.text ?? m.content).trim(),
    }));
}

async function callGemini({
  apiKey,
  model,
  systemPrompt,
  messages,
  temperature,
  maxOutputTokens,
  jsonMode,
  timeoutMs,
  fetchImpl,
}) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const contents = messages.map(m => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.text }],
  }));

  const body = {
    ...(systemPrompt ? { system_instruction: { parts: [{ text: systemPrompt }] } } : {}),
    contents: contents.length > 0 ? contents : [{ role: 'user', parts: [{ text: systemPrompt || 'Hello' }] }],
    generationConfig: {
      temperature,
      maxOutputTokens,
      ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
    },
  };

  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    let errDetail = `HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson?.error?.message) {
        errDetail = `HTTP ${res.status}: ${String(errJson.error.message).slice(0, 180)}`;
      }
    } catch {}
    const err = new Error(errDetail);
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts;
  const text = Array.isArray(parts)
    ? parts.map(p => (typeof p?.text === 'string' ? p.text : '')).join('').trim()
    : '';

  if (!text) {
    throw new Error('Empty Gemini response');
  }
  return text;
}

async function callOpenAiCompatible({
  endpoint,
  apiKey,
  model,
  systemPrompt,
  messages,
  temperature,
  maxOutputTokens,
  jsonMode,
  timeoutMs,
  fetchImpl,
  extraHeaders = {},
}) {
  const openAiMessages = [];
  if (systemPrompt) {
    openAiMessages.push({ role: 'system', content: systemPrompt });
  }
  for (const m of messages) {
    openAiMessages.push({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.text,
    });
  }

  const body = {
    model,
    messages: openAiMessages,
    temperature,
    max_tokens: maxOutputTokens,
    ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
  };

  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      ...extraHeaders,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  const text = String(data?.choices?.[0]?.message?.content || '').trim();
  if (!text) {
    throw new Error('Empty AI completion response');
  }
  return text;
}

export async function generateText({
  systemPrompt = '',
  messages = [],
  temperature = 0.2,
  maxOutputTokens = 1200,
  jsonMode = false,
  totalBudgetMs = 7500,
  maxAttempts = 2,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (!isAiConfigured()) {
    return {
      ok: false,
      text: '',
      provider: 'local-fallback',
      model: null,
      error: 'No AI API key configured',
    };
  }

  const safeBudgetMs = Math.min(Math.max(Number(totalBudgetMs) || 7500, 1), 7500);
  const safeMaxAttempts = Math.min(Math.max(Math.floor(Number(maxAttempts) || 2), 1), 4);
  const deadline = Date.now() + safeBudgetMs;
  const normalizedMessages = normalizeMessages(messages);

  const candidates = [];
  const geminiKey = readEnvKey('GEMINI_API_KEY');
  if (geminiKey) {
    for (const model of getGeminiCandidateModels()) {
      candidates.push({ provider: 'gemini', model, apiKey: geminiKey });
    }
  }

  const groqKey = readEnvKey('GROQ_API_KEY');
  if (groqKey) {
    candidates.push({
      provider: 'groq',
      model: readEnvKey('GROQ_MODEL') || DEFAULT_GROQ_MODEL,
      apiKey: groqKey,
    });
  }

  const openRouterKey = readEnvKey('OPENROUTER_API_KEY');
  if (openRouterKey) {
    candidates.push({
      provider: 'openrouter',
      model: readEnvKey('OPENROUTER_MODEL') || DEFAULT_OPENROUTER_MODEL,
      apiKey: openRouterKey,
    });
  }

  let attempts = 0;
  let lastError = 'AI request did not execute';
  let skipGemini = false;

  for (const candidate of candidates) {
    if (attempts >= safeMaxAttempts) break;
    if (candidate.provider === 'gemini' && skipGemini) continue;

    const remaining = deadline - Date.now();
    if (remaining < 400) {
      lastError = 'Request time budget exhausted';
      break;
    }

    const attemptTimeoutMs = Math.min(3500, remaining);
    attempts += 1;

    try {
      let text = '';
      if (candidate.provider === 'gemini') {
        text = await callGemini({
          apiKey: candidate.apiKey,
          model: candidate.model,
          systemPrompt,
          messages: normalizedMessages,
          temperature,
          maxOutputTokens,
          jsonMode,
          timeoutMs: attemptTimeoutMs,
          fetchImpl,
        });
      } else if (candidate.provider === 'groq') {
        text = await callOpenAiCompatible({
          endpoint: 'https://api.groq.com/openai/v1/chat/completions',
          apiKey: candidate.apiKey,
          model: candidate.model,
          systemPrompt,
          messages: normalizedMessages,
          temperature,
          maxOutputTokens,
          jsonMode,
          timeoutMs: attemptTimeoutMs,
          fetchImpl,
        });
      } else if (candidate.provider === 'openrouter') {
        text = await callOpenAiCompatible({
          endpoint: 'https://openrouter.ai/api/v1/chat/completions',
          apiKey: candidate.apiKey,
          model: candidate.model,
          systemPrompt,
          messages: normalizedMessages,
          temperature,
          maxOutputTokens,
          jsonMode,
          timeoutMs: attemptTimeoutMs,
          fetchImpl,
          extraHeaders: {
            'HTTP-Referer': 'https://nepal-civic-agency.vercel.app',
            'X-Title': 'Nepal Civic Agency',
          },
        });
      }

      return {
        ok: true,
        text,
        provider: candidate.provider,
        model: candidate.model,
      };
    } catch (err) {
      lastError = err?.message || 'AI provider error';
      // Unauthorized/forbidden on Gemini won't recover on another Gemini model
      if (candidate.provider === 'gemini' && (err?.status === 401 || err?.status === 403)) {
        skipGemini = true;
      }
    }
  }

  return {
    ok: false,
    text: '',
    provider: 'local-fallback',
    model: null,
    error: lastError,
  };
}
