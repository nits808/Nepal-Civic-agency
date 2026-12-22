import React, { useState, useRef, useEffect } from 'react';
import { CAT_ICONS } from './data.js';
import { ANALYTICS_API_BASE_URL } from './config.js';

const BACKEND = ANALYTICS_API_BASE_URL;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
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

function formatDate(d) {
  const dt = new Date(d);
  return Number.isNaN(dt.getTime()) ? 'recent' : dt.toLocaleDateString();
}

function searchClientArticles(articles, query) {
  const list = Array.isArray(articles) ? articles : [];
  const q = query.trim().toLowerCase();
  if (!q) return [];
  if (q === 'latest news' || q === 'latest') {
    return list.slice(0, 8);
  }
  const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
  if (!tokens.length) tokens.push(q);

  return list
    .map((a) => {
      const hay = `${a.title || ''} ${a.description || ''} ${a.category || ''} ${a.source || ''} ${a.province || ''} ${a.district || ''}`.toLowerCase();
      let score = 0;
      if (hay.includes(q)) score += 3;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += 1;
      }
      return { a, score };
    })
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, 8)
    .map((x) => x.a);
}

export function ChatPage({ articles = [] }) {
  const [msgs, setMsgs] = useState([{
    role: 'bot',
    text: `👋 नमस्ते! I'm the Nepal Civic Intelligence Assistant.\n\nAsk me anything about live Nepal news:\n• "Latest news"\n• "भ्रष्टाचार"\n• "Disaster reports"\n• "News in Kathmandu"\n• "Health updates"`,
  }]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const endRef = useRef(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs, loading]);

  const sugs = ['Latest news', 'भ्रष्टाचार', 'Disaster reports', 'News in Kathmandu', 'Health updates', 'Economic news'];

  const send = async (q) => {
    const text = (q ?? input).trim();
    if (!text || loading) return;
    setInput('');
    setMsgs((prev) => [...prev, { role: 'user', text }]);
    setLoading(true);

    let results = [];
    let total = 0;
    let usedLocal = false;

    try {
      const res = await fetch(`${BACKEND}/api/search?q=${encodeURIComponent(text)}`, {
        signal: AbortSignal.timeout(4000),
      });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const data = await res.json();
        if (Array.isArray(data.results)) {
          results = data.results;
          total = data.total ?? results.length;
        }
      } else {
        usedLocal = true;
      }
    } catch {
      usedLocal = true;
    }

    if (usedLocal || results.length === 0) {
      const localMatches = searchClientArticles(articles, text);
      if (localMatches.length > 0) {
        results = localMatches;
        total = localMatches.length;
        usedLocal = true;
      }
    }

    let reply = '';
    if (!results.length) {
      reply = `No articles matched **"${text}"**.\n\nTry asking:\n• "Latest news"\n• A topic: *health, economy, politics, disaster*\n• Nepali keywords: *भूकम्प, बाढी, भ्रष्टाचार*`;
    } else {
      const modeTag = usedLocal ? ' (live feed)' : '';
      reply = `**🔍 Results for "${text}"** (${total} found${modeTag})\n\n` +
        results.slice(0, 6).map((a, i) => {
          const icon = CAT_ICONS[a.category] || '📰';
          return `${i + 1}. **${a.title}**\n   ${icon} ${a.category} • ${a.source} • ${formatDate(a.date)}`;
        }).join('\n\n');
    }

    setMsgs((prev) => [...prev, { role: 'bot', text: reply }]);
    setLoading(false);
  };

  return (
    <div className="page">
      <div className="page-title">🤖 News Assistant</div>
      <div className="chat-wrap">
        <div className="chat-suggestions">
          {sugs.map((s, i) => (
            <button key={i} type="button" className="chat-sug-btn" onClick={() => send(s)}>💡 {s}</button>
          ))}
        </div>
        <div className="chat-msgs">
          {msgs.map((m, i) => (
            <div key={i} className={`msg ${m.role}`}>
              <MdText text={m.text} />
            </div>
          ))}
          {loading && <div className="msg bot"><i>Searching news archive...</i></div>}
          <div ref={endRef} />
        </div>
        <div className="chat-input-row">
          <input
            className="chat-in"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && send()}
            placeholder="Search news, policies, disasters, provinces..."
          />
          <button type="button" className="chat-send" onClick={() => send()} disabled={loading}>Send ➔</button>
        </div>
      </div>
    </div>
  );
}
