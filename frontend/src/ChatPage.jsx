import React, { useState, useRef, useEffect, useMemo } from 'react';
import { CAT_ICONS } from './data.js';
import { ANALYTICS_API_BASE_URL } from './config.js';
import { useLanguage } from './context/LanguageContext.jsx';
import { useModal } from './ModalContext.jsx';
import {
  ensurePureNepaliText,
  hasLatin,
  localizeArticle as locArticleHelper,
  localizeCategory,
  localizeProvince,
  localizeSourceName,
} from './i18n/translator.js';

const BACKEND = ANALYTICS_API_BASE_URL;

const EN_WELCOME = `👋 Namaste! I'm the Nepal Civic Intelligence Assistant.

Ask me anything about live or archived Nepal news — I search the full article corpus and provide grounded answers with citations:
• "Summarize recent disaster and flood reports"
• "What are the latest economy and budget updates?"
• "Show corruption or CIAA investigation news"
• "What is happening in Kathmandu or Bagmati?"`;

const NE_WELCOME = `👋 नमस्ते! म नेपाल नागरिक सूचना सहायक हुँ।

म तपाईंलाई नेपालका ताजा तथा अभिलेखित समाचारहरू खोजेर स्रोतसहित सटीक उत्तर दिन सक्छु:
• "भूकम्प र बाढी पहिरो सम्बन्धी पछिल्ला समाचार के छन्?"
• "अर्थतन्त्र र बजेट बारे ताजा अपडेट दिनुहोस्"
• "भ्रष्टाचार र अख्तियार अनुसन्धानका समाचार देखाउनुहोस्"
• "काठमाडौँ र बागमती प्रदेशमा मुख्य घटना के के छन्?"`;

const EN_SUGGESTIONS = [
  'Latest Nepal news summary',
  'Disaster and flood updates',
  'Economy and budget news',
  'Corruption & CIAA probes',
  'News in Kathmandu',
  'Health & hospital updates',
];

const NE_SUGGESTIONS = [
  'आजका मुख्य समाचारको संक्षेप',
  'बाढी र विपद् सम्बन्धी अपडेट',
  'अर्थतन्त्र र बजेट समाचार',
  'भ्रष्टाचार र अख्तियार छानबिन',
  'काठमाडौँ उपत्यकाका समाचार',
  'स्वास्थ्य तथा अस्पताल अपडेट',
];

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function safeExternalUrl(url) {
  if (!url || typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

function MdText({ text }) {
  return (
    <div>
      {String(text || '').split('\n').map((line, i) => {
        const escaped = escapeHtml(line);
        const formatted = escaped
          .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
          .replace(/\*(.+?)\*/g, '<i>$1</i>');
        return (
          <div
            key={i}
            style={{ lineHeight: 1.65, marginBottom: line === '' ? 6 : 0 }}
            dangerouslySetInnerHTML={{ __html: formatted || '&nbsp;' }}
          />
        );
      })}
    </div>
  );
}

function searchClientArticles(articles, query, localizeFn) {
  const list = Array.isArray(articles) ? articles : [];
  const q = query.trim().toLowerCase();
  if (!q) return [];
  if (q === 'latest news' || q === 'latest' || q.includes('मुख्य समाचार')) {
    return list.slice(0, 6);
  }
  const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
  if (!tokens.length) tokens.push(q);

  return list
    .map((a) => {
      const loc = localizeFn(a);
      const hay = `${a.title || ''} ${a.description || ''} ${a.category || ''} ${a.source || ''} ${a.province || ''} ${a.district || ''} ${loc.title || ''} ${loc.description || ''} ${loc.categoryLabel || ''} ${loc.provinceLabel || ''} ${loc.districtLabel || ''}`.toLowerCase();
      let score = 0;
      if (hay.includes(q)) score += 3;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 1;
      }
      return { a, score };
    })
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, 6)
    .map((x) => x.a);
}

function buildLocalFallbackResponse(articles, query, effectiveLang, localizeFn, formatNumber, formatTimeAgo) {
  const isNe = effectiveLang === 'ne';
  const matches = searchClientArticles(articles, query, localizeFn);

  if (!matches.length) {
    return {
      reply: isNe
        ? `"${query}" सँग मिल्ने समाचार हालको फिडमा भेटिएन।\n\nकृपया यी विषयमा सोधेर हेर्नुहोस्:\n• "आजका मुख्य समाचार"\n• "बाढी, भूकम्प, स्वास्थ्य, अर्थतन्त्र वा भ्रष्टाचार"`
        : `No articles matched **"${query}"** in the current feed.\n\nTry asking:\n• "Latest Nepal news summary"\n• A topic: *health, economy, politics, disaster, corruption*`,
      citations: [],
      meta: { provider: 'local-fallback', fallbackUsed: true, matchedCount: 0, totalArticlesInDb: articles.length },
    };
  }

  const citations = matches.map((raw, idx) => {
    const loc = localizeFn(raw);
    return {
      num: idx + 1,
      id: raw.id,
      title: loc.title,
      source: loc.source || localizeSourceName(raw.source, effectiveLang),
      category: raw.category || 'politics',
      categoryLabel: localizeCategory(raw.category || 'politics', effectiveLang),
      province: raw.province || 'National',
      provinceLabel: localizeProvince(raw.province || 'National', effectiveLang),
      district: loc.district || raw.district || '',
      date: raw.date,
      timeAgo: formatTimeAgo(raw.timeAgo || raw.date),
      link: raw.link || '',
      snippet: (loc.description || '').slice(0, 180),
    };
  });

  const bullets = citations
    .map((c) => `[${formatNumber(c.num)}] **${c.title}** — ${c.source} (${c.categoryLabel}, ${c.timeAgo})`)
    .join('\n\n');

  const header = isNe
    ? `**" ${query} "** सम्बन्धी उपलब्ध ${formatNumber(citations.length)} मुख्य समाचारहरू (प्रत्यक्ष फिडबाट):\n\n`
    : `**Grounded summary for "${query}"** (${citations.length} matched reports from live feed):\n\n`;

  return {
    reply: `${header}${bullets}`,
    citations,
    meta: {
      provider: 'local-fallback',
      fallbackUsed: true,
      matchedCount: citations.length,
      totalArticlesInDb: articles.length,
    },
  };
}

export function ChatPage({ articles = [] }) {
  const {
    effectiveLang,
    isNe,
    formatNumber,
    formatTimeAgo,
    localizeArticle,
    translationCache,
    t,
  } = useLanguage();
  const { openModal } = useModal();

  const [msgs, setMsgs] = useState([
    {
      role: 'bot',
      isWelcome: true,
      text: isNe ? NE_WELCOME : EN_WELCOME,
      citations: [],
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const endRef = useRef(null);

  useEffect(() => {
    setMsgs((prev) => prev.map((m) => (
      m.isWelcome ? { ...m, text: isNe ? NE_WELCOME : EN_WELCOME } : m
    )));
  }, [isNe]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs, loading]);

  const sugs = useMemo(() => (isNe ? NE_SUGGESTIONS : EN_SUGGESTIONS), [isNe]);

  const openCitationStory = (cit) => {
    if (cit?.id) {
      window.location.hash = `#/story?id=${encodeURIComponent(cit.id)}&lang=${encodeURIComponent(effectiveLang)}`;
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    openModal({
      id: cit?.id,
      title: cit?.title,
      description: cit?.snippet || '',
      source: cit?.source,
      category: cit?.category || 'politics',
      province: cit?.province,
      district: cit?.district,
      timeAgo: cit?.timeAgo,
      link: cit?.link || cit?.url,
    });
  };

  const send = async (q) => {
    const text = (q ?? input).trim();
    if (!text || loading) return;
    setInput('');

    const historyForApi = msgs
      .filter((m) => !m.isWelcome && m.text)
      .slice(-10)
      .map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', text: m.text.slice(0, 900) }));

    setMsgs((prev) => [...prev, { role: 'user', text, lang: effectiveLang }]);
    setLoading(true);

    let botPayload = null;
    try {
      const compactClientArticles = articles.slice(0, 30).map((a) => ({
        id: a.id,
        title: String(a.title || '').slice(0, 240),
        description: String(a.description || '').slice(0, 500),
        category: a.category,
        province: a.province,
        district: a.district,
        source: a.source,
        date: a.date,
        link: a.link,
      }));

      const res = await fetch(`${BACKEND}/api/ai`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(9500),
        body: JSON.stringify({
          action: 'chat',
          message: text,
          history: historyForApi,
          lang: effectiveLang,
          clientArticles: compactClientArticles,
        }),
      });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const data = await res.json();
        if (data?.ok && typeof data.reply === 'string') {
          const rawCits = Array.isArray(data.citations) ? data.citations : [];
          // Defense-in-depth client localization on citations in Nepali mode
          const normalizedCits = rawCits.map((c, idx) => {
            if (!isNe) return { ...c, num: c.num ?? idx + 1 };
            const loc = locArticleHelper({
              id: c.id,
              title: c.title,
              description: c.snippet || c.description || '',
              source: c.source,
              category: c.category || 'politics',
              province: c.provinceLabel || c.province || '',
              district: c.district || '',
              timeAgo: c.timeAgo || c.date,
              date: c.date,
              link: c.link || c.url,
            }, 'ne', translationCache);
            return {
              ...c,
              num: c.num ?? idx + 1,
              title: loc.title,
              snippet: loc.description,
              source: loc.source,
              categoryLabel: loc.categoryLabel,
              provinceLabel: loc.provinceLabel,
              district: loc.districtLabel,
              timeAgo: loc.timeAgo,
            };
          });
          botPayload = {
            reply: data.reply,
            citations: normalizedCits,
            meta: data.meta || null,
          };
        }
      }
    } catch {
      // Fall back cleanly to client-side grounded search
    }

    if (!botPayload) {
      botPayload = buildLocalFallbackResponse(
        articles,
        text,
        effectiveLang,
        localizeArticle,
        formatNumber,
        formatTimeAgo
      );
    }

    setMsgs((prev) => [
      ...prev,
      {
        role: 'bot',
        lang: effectiveLang,
        text: botPayload.reply,
        citations: botPayload.citations || [],
        meta: botPayload.meta || null,
      },
    ]);
    setLoading(false);
  };

  return (
    <div className="page">
      <div className="page-title">🤖 {t('nav.chat')}</div>
      <div className="chat-wrap">
        <div className="chat-suggestions">
          {sugs.map((s, i) => (
            <button key={i} type="button" className="chat-sug-btn" onClick={() => send(s)}>
              💡 {s}
            </button>
          ))}
        </div>

        <div className="chat-msgs">
          {msgs.map((m, i) => {
            const displayText = isNe && !m.isWelcome && (m.lang !== 'ne' || hasLatin(m.text) || /[0-9]/.test(m.text))
              ? String(m.text || '')
                  .split('\n')
                  .map((line) => (line.trim() ? ensurePureNepaliText(line) : ''))
                  .join('\n')
              : m.text;

            const displayCitations = isNe && Array.isArray(m.citations)
              ? m.citations.map((c, idx) => {
                  const loc = locArticleHelper({
                    id: c.id,
                    title: c.title,
                    description: c.snippet || c.description || '',
                    source: c.source,
                    category: c.category || 'politics',
                    province: c.province || c.provinceLabel || '',
                    district: c.district || '',
                    timeAgo: c.timeAgo || c.date,
                    date: c.date,
                    link: c.link || c.url,
                  }, 'ne', translationCache);
                  return {
                    ...c,
                    num: c.num ?? idx + 1,
                    title: loc.title,
                    snippet: loc.description,
                    source: loc.source,
                    categoryLabel: loc.categoryLabel,
                    provinceLabel: loc.provinceLabel,
                    district: loc.districtLabel,
                    timeAgo: loc.timeAgo,
                  };
                })
              : (m.citations || []);

            return (
            <div key={i} className={`msg ${m.role}`}>
              <MdText text={displayText} />

              {m.role === 'bot' && displayCitations.length > 0 && (
                <div
                  className="chat-citations"
                  style={{
                    marginTop: 10,
                    paddingTop: 8,
                    borderTop: '1px solid var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ fontSize: '0.68rem', fontWeight: 800, color: 'var(--text-3)' }}>
                    {isNe ? `📚 सन्दर्भ स्रोतहरू (${formatNumber(displayCitations.length)})` : `📚 Source Citations (${displayCitations.length})`}
                  </div>
                  {displayCitations.map((c, ci) => {
                    const extUrl = safeExternalUrl(c.link || c.url);
                    const catKey = c.category || 'politics';
                    return (
                      <div
                        key={c.id || ci}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '6px 9px',
                          borderRadius: 8,
                          background: 'var(--bg-raised)',
                          border: '1px solid var(--border)',
                          fontSize: '0.74rem',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => openCitationStory(c)}
                          style={{
                            flex: 1,
                            textAlign: 'left',
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            cursor: 'pointer',
                            color: 'var(--text-1)',
                            fontFamily: 'inherit',
                            fontSize: '0.74rem',
                          }}
                        >
                          <div style={{ fontWeight: 700, lineHeight: 1.35 }}>
                            [{formatNumber(c.num ?? ci + 1)}] {c.title}
                          </div>
                          <div style={{ fontSize: '0.66rem', color: 'var(--text-3)', marginTop: 2 }}>
                            {CAT_ICONS[catKey] || '📰'} {c.categoryLabel || localizeCategory(catKey, effectiveLang)}
                            {' · '}{c.source}
                            {c.provinceLabel || c.province ? ` · ${c.provinceLabel || localizeProvince(c.province, effectiveLang)}` : ''}
                            {c.timeAgo ? ` · ${c.timeAgo}` : ''}
                          </div>
                        </button>
                        {extUrl && (
                          <a
                            href={extUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={isNe ? 'मूल वेबसाइटमा खोल्नुहोस्' : 'Open original source'}
                            style={{
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              color: 'var(--royal-light)',
                              textDecoration: 'none',
                              padding: '3px 6px',
                              borderRadius: 6,
                              border: '1px solid var(--border)',
                              flexShrink: 0,
                            }}
                          >
                            ↗
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            );
          })}
          {loading && (
            <div className="msg bot">
              <i>{isNe ? 'समाचार संग्रह विश्लेषण गरिँदैछ…' : 'Searching & analyzing news archive...'}</i>
            </div>
          )}
          <div ref={endRef} />
        </div>

        <div className="chat-input-row">
          <input
            className="chat-in"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && send()}
            placeholder={isNe
              ? 'नेपालका समाचार, नीति, विपद्, प्रदेश बारे सोध्नुहोस्…'
              : 'Ask about Nepal news, policies, disasters, provinces...'}
          />
          <button type="button" className="chat-send" onClick={() => send()} disabled={loading}>
            {isNe ? 'पठाउनुहोस् ➔' : 'Send ➔'}
          </button>
        </div>
      </div>
    </div>
  );
}
