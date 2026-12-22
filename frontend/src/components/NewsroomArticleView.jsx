import React, { useMemo, useState, useEffect } from 'react';
import {
  CAT_LABELS,
  generateNewsroomArticle,
  newsroomToMarkdown,
  newsroomToPlainText,
} from '../utils/newsroomEngine.js';
import { CAT_COLORS, FALLBACK_IMAGES } from '../data.js';
import { buildDeepLink } from '../utils/socialPostEngine.js';
import { useModal } from '../ModalContext.jsx';
import SocialKitPanel from './SocialKitPanel.jsx';

const LANG_KEY = 'ncig_newsroom_lang_v1';

function readInitialLang() {
  if (typeof window !== 'undefined') {
    const raw = window.location.hash.replace(/^#\/?/, '');
    const query = raw.split('?')[1] || '';
    const paramLang = new URLSearchParams(query).get('lang');
    if (paramLang === 'en' || paramLang === 'ne') return paramLang;
  }
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'en' || saved === 'ne') return saved;
  } catch {
    // ignore storage errors
  }
  return 'en';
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

function jumpToCitation(num, openSources) {
  if (openSources) openSources(true);
  setTimeout(() => {
    const el = document.getElementById(`nr-cite-${num}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('is-highlighted');
    setTimeout(() => el.classList.remove('is-highlighted'), 1600);
  }, 40);
}

function CiteRefs({ nums = [], onJump }) {
  if (!nums.length) return null;
  return (
    <sup className="nr-cite-sup">
      {nums.map((n) => (
        <button
          key={n}
          type="button"
          className="nr-cite-btn"
          onClick={() => onJump(n)}
          title={`Source [${n}]`}
        >
          {n}
        </button>
      ))}
    </sup>
  );
}

export default function NewsroomArticleView({ articles = [] }) {
  const { openSocialPost } = useModal();
  const [lang, setLang] = useState(readInitialLang);
  const [edition, setEdition] = useState('all');
  const [windowHours, setWindowHours] = useState(48);
  const [copyStatus, setCopyStatus] = useState('');
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [leadImgSrc, setLeadImgSrc] = useState('');

  useEffect(() => {
    const onHash = () => {
      const raw = window.location.hash.replace(/^#\/?/, '');
      const query = raw.split('?')[1] || '';
      const paramLang = new URLSearchParams(query).get('lang');
      if ((paramLang === 'en' || paramLang === 'ne') && paramLang !== lang) {
        setLang(paramLang);
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [lang]);

  useEffect(() => {
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      // ignore storage errors
    }
    if (typeof window !== 'undefined') {
      const raw = window.location.hash.replace(/^#\/?/, '');
      const [routePart, queryPart = ''] = raw.split('?');
      if (routePart === 'analytics' || !routePart) {
        const params = new URLSearchParams(queryPart);
        params.set('tab', 'newsroom');
        params.set('lang', lang);
        window.history.replaceState(null, '', `#/analytics?${params.toString()}`);
      }
    }
  }, [lang]);

  const activeCategories = useMemo(() => {
    const counts = {};
    for (const a of articles) {
      if (a?.category) counts[a.category] = (counts[a.category] || 0) + 1;
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .map(([id]) => id);
  }, [articles]);

  const brief = useMemo(
    () => generateNewsroomArticle(articles, { edition, windowHours, lang }),
    [articles, edition, windowHours, lang]
  );

  const fallbackLeadImg = FALLBACK_IMAGES[brief.leadStory?.category] || '/images/default-fallback.svg';

  useEffect(() => {
    const safe = safeExternalUrl(brief.leadStory?.imageUrl);
    setLeadImgSrc(safe || fallbackLeadImg);
  }, [brief.leadStory?.imageUrl, fallbackLeadImg]);

  const isNe = lang === 'ne';

  const flashCopy = (label) => {
    setCopyStatus(label);
    setTimeout(() => setCopyStatus((cur) => (cur === label ? '' : cur)), 2000);
  };

  const handleCopyMarkdown = async () => {
    const md = newsroomToMarkdown(brief);
    if (!md) return;
    try {
      await navigator.clipboard.writeText(md);
      flashCopy('md');
    } catch {
      flashCopy('err');
    }
  };

  const handleCopyText = async () => {
    const txt = newsroomToPlainText(brief);
    if (!txt) return;
    try {
      await navigator.clipboard.writeText(txt);
      flashCopy('txt');
    } catch {
      flashCopy('err');
    }
  };

  const sharePayload = useMemo(() => (brief.empty ? null : {
    kind: 'newsroom',
    lang,
    title: brief.headline,
    summary: brief.leadStory?.headline || brief.deck,
    bullets: brief.takeaways.slice(0, 3).map((t) => t.text),
    category: brief.leadStory?.category || (edition !== 'all' ? edition : 'politics'),
    source: `${brief.meta.sourcesCount} verified outlets`,
    url: buildDeepLink({ kind: 'newsroom', lang }),
  }), [brief, lang, edition]);

  const handleShare = () => {
    if (!sharePayload) return;
    openSocialPost(sharePayload);
  };

  const openOriginalStory = (id) => {
    if (!id) return;
    window.location.hash = `#/story?id=${encodeURIComponent(id)}`;
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const onJump = (num) => jumpToCitation(num, setSourcesOpen);
  const leadHref = safeExternalUrl(brief.leadStory?.url);
  const leadAccent = CAT_COLORS[brief.leadStory?.category] || '#DC143C';

  return (
    <div className={`nr-shell ${isNe ? 'lang-ne' : 'lang-en'}`}>
      {/* Edition Controls Bar */}
      <div className="nr-toolbar no-print">
        <div className="nr-toolbar-group">
          <div className="newsroom-lang-toggle" role="group" aria-label="Edition language">
            <button
              type="button"
              className={lang === 'en' ? 'active' : ''}
              onClick={() => setLang('en')}
              aria-pressed={lang === 'en'}
            >
              English
            </button>
            <button
              type="button"
              className={lang === 'ne' ? 'active' : ''}
              onClick={() => setLang('ne')}
              aria-pressed={lang === 'ne'}
            >
              नेपाली
            </button>
          </div>

          <select
            className="story-select"
            value={edition}
            onChange={(e) => setEdition(e.target.value)}
            aria-label="Select edition desk"
          >
            <option value="all">{CAT_LABELS.all[lang]}</option>
            {activeCategories.map((cat) => (
              <option key={cat} value={cat}>
                {CAT_LABELS[cat]?.[lang] || cat}
              </option>
            ))}
          </select>

          <select
            className="story-select"
            value={windowHours}
            onChange={(e) => setWindowHours(Number(e.target.value))}
            aria-label="Select time window"
          >
            <option value={24}>{isNe ? 'पछिल्लो २४ घण्टा' : 'Last 24h'}</option>
            <option value={48}>{isNe ? 'पछिल्लो ४८ घण्टा' : 'Last 48h'}</option>
            <option value={0}>{isNe ? 'सबै उपलब्ध' : 'All loaded'}</option>
          </select>
        </div>

        <div className="nr-toolbar-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => document.getElementById('social-upload-kit')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            disabled={brief.empty}
          >
            📣 {isNe ? 'सोसल अपलोड किट ↓' : 'Social Upload Kit ↓'}
          </button>
          <button
            type="button"
            className="btn"
            onClick={handleShare}
            disabled={brief.empty}
          >
            {isNe ? 'पपअपमा खोल्नुहोस्' : 'Open Studio'}
          </button>
          <button type="button" className="btn" onClick={handleCopyMarkdown} disabled={brief.empty}>
            {copyStatus === 'md' ? '✓ MD' : isNe ? 'Markdown' : 'Copy MD'}
          </button>
          <button type="button" className="btn" onClick={handleCopyText} disabled={brief.empty}>
            {copyStatus === 'txt' ? '✓ Copied' : isNe ? 'टेक्स्ट' : 'Copy Text'}
          </button>
          <button type="button" className="btn" onClick={() => window.print()} disabled={brief.empty}>
            🖨 {isNe ? 'प्रिन्ट' : 'Print'}
          </button>
        </div>
      </div>

      {/* Broadsheet Publication */}
      <article className="nr-paper">
        {/* Top Masthead */}
        <header className="nr-masthead">
          <div className="nr-masthead-top">
            <span className="nr-masthead-date">{brief.meta.dateFormatted}</span>
            <span className="nr-masthead-edition">
              {isNe ? 'दैनिक नागरिक संस्करण' : 'DAILY CIVIC EDITION'} · {CAT_LABELS[edition]?.[lang] || edition}
            </span>
          </div>

          <div className="nr-wordmark">Nepal Civic Intelligence</div>

          <div className="nr-masthead-meta">
            <span>{isNe ? 'सम्पादकीय विश्लेषण डेस्क' : 'By the Editorial Intelligence Desk'}</span>
            <span>·</span>
            <span>{brief.meta.readMinutes} {isNe ? 'मिनेट पठन' : 'min read'}</span>
            <span>·</span>
            <span>
              {brief.meta.articlesScanned} {isNe ? 'रिपोर्ट' : 'reports'} · {brief.meta.sourcesCount} {isNe ? 'स्रोत' : 'outlets'}
            </span>
            {brief.meta.otherLanguageCount > 0 && (
              <>
                <span>·</span>
                <button
                  type="button"
                  className="nr-alt-lang-btn no-print"
                  onClick={() => setLang(isNe ? 'en' : 'ne')}
                >
                  {isNe
                    ? `English संस्करण (${brief.meta.otherLanguageCount}) →`
                    : `नेपाली संस्करण (${brief.meta.otherLanguageCount}) →`}
                </button>
              </>
            )}
          </div>
        </header>

        {(brief.meta.windowNote || brief.meta.languageFallbackNote || copyStatus === 'err') && (
          <div className="nr-notice-stack">
            {brief.meta.windowNote && <div className="nr-notice">{brief.meta.windowNote}</div>}
            {brief.meta.languageFallbackNote && <div className="nr-notice">{brief.meta.languageFallbackNote}</div>}
            {copyStatus === 'err' && <div className="nr-notice">Clipboard blocked — use Print or select text manually.</div>}
          </div>
        )}

        {/* Curated Edition Title & Deck */}
        <div className="nr-title-block">
          <h1 className="nr-headline">{brief.headline}</h1>
          <p className="nr-deck">{brief.deck}</p>
        </div>

        {!brief.empty && (
          <>
            {/* HERO LEAD STORY — 2-column broadsheet feature */}
            {brief.leadStory && (
              <section className="nr-lead-section" style={{ '--lead-accent': leadAccent }}>
                <div className="nr-lead-grid">
                  <div className="nr-lead-photo-col">
                    <div className="nr-lead-photo-wrap">
                      <img
                        src={leadImgSrc || fallbackLeadImg}
                        alt={brief.leadStory.headline}
                        className="nr-lead-photo"
                        loading="lazy"
                        decoding="async"
                        onError={() => {
                          if (leadImgSrc !== fallbackLeadImg) setLeadImgSrc(fallbackLeadImg);
                        }}
                      />
                    </div>
                    <div className="nr-photo-caption">
                      <span>{brief.leadStory.source}</span>
                      <span>·</span>
                      <span>{brief.leadStory.province}</span>
                      <span>·</span>
                      <span>{brief.leadStory.timeAgo}</span>
                    </div>
                  </div>

                  <div className="nr-lead-copy-col">
                    <div className="nr-kicker-row">
                      <span className="nr-kicker" style={{ color: leadAccent }}>
                        {isNe ? 'मुख्य समाचार' : 'LEAD STORY'} · {brief.leadStory.catLabel}
                      </span>
                      <span
                        className="nr-tone-tag"
                        style={{ color: brief.leadStory.tone.color, borderColor: `${brief.leadStory.tone.color}44` }}
                      >
                        {brief.leadStory.tone.label}
                      </span>
                    </div>

                    <h2 className="nr-lead-headline">
                      {brief.leadStory.headline}
                      <CiteRefs nums={[brief.leadStory.citationNum]} onJump={onJump} />
                    </h2>

                    <div className="nr-consensus-strip">
                      <span className="nr-consensus-dot" />
                      <span>{brief.leadStory.consensusText}</span>
                    </div>

                    <div className="nr-lead-prose">
                      {brief.leadStory.paragraphs.map((p, idx) => (
                        <p key={idx}>
                          {p.text}
                          <CiteRefs nums={p.citationNums} onJump={onJump} />
                        </p>
                      ))}
                    </div>

                    <div className="nr-lead-foot">
                      {brief.leadStory.id ? (
                        <button
                          type="button"
                          className="nr-read-source-link"
                          style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit' }}
                          onClick={() => openOriginalStory(brief.leadStory.id)}
                        >
                          {isNe ? 'पूरा मौलिक लेख पढ्नुहोस् →' : 'Read full original article →'}
                        </button>
                      ) : leadHref ? (
                        <a href={leadHref} target="_blank" rel="noopener noreferrer" className="nr-read-source-link">
                          {isNe ? 'मूल समाचार पढ्नुहोस् ↗' : 'Read full dispatch ↗'}
                        </a>
                      ) : null}
                      {brief.leadStory.sources.length > 1 && (
                        <span className="nr-also-covered">
                          {isNe ? 'स्रोतहरू: ' : 'Also: '}
                          {brief.leadStory.sources.slice(0, 4).join(', ')}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Why It Matters Callout */}
                <div className="nr-why-box">
                  <span className="nr-why-label">
                    {isNe ? 'किन महत्त्वपूर्ण छ' : 'WHY IT MATTERS'}
                  </span>
                  <p>{brief.leadStory.whyItMatters}</p>
                </div>
              </section>
            )}

            {/* WHAT ELSE MATTERS — Clean 2x2 executive briefing cards */}
            {brief.takeaways.length > 0 && (
              <section className="nr-section">
                <div className="nr-section-rule">
                  <h2>{isNe ? 'आजका प्रमुख घटनाक्रम' : 'What Else Matters Today'}</h2>
                </div>
                <div className="nr-brief-grid">
                  {brief.takeaways.map((t, idx) => {
                    const href = safeExternalUrl(t.url);
                    const catClr = CAT_COLORS[t.category] || '#1a6aff';
                    return (
                      <article key={idx} className="nr-brief-card" style={{ borderTopColor: catClr }}>
                        <div className="nr-brief-kicker">
                          <span style={{ color: catClr }}>{t.catLabel}</span>
                          {t.sourceCount > 1 && (
                            <span className="nr-multi-src">
                              {t.sourceCount} {isNe ? 'स्रोत' : 'sources'}
                            </span>
                          )}
                        </div>
                        <h3 className="nr-brief-title">
                          {t.id ? (
                            <a href={`#/story?id=${encodeURIComponent(t.id)}`} onClick={(e) => { e.preventDefault(); openOriginalStory(t.id); }}>
                              {t.text}
                            </a>
                          ) : href ? (
                            <a href={href} target="_blank" rel="noopener noreferrer">{t.text}</a>
                          ) : (
                            t.text
                          )}
                          <CiteRefs nums={t.citationNums} onJump={onJump} />
                        </h3>
                        {t.summary && <p className="nr-brief-summary">{t.summary}</p>}
                        <div className="nr-brief-meta">
                          <span>{t.source}</span>
                          <span>·</span>
                          <span>{t.timeAgo}</span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            {/* KEY NUMBERS */}
            {brief.keyNumbers.length > 0 && (
              <section className="nr-section">
                <div className="nr-section-rule">
                  <h2>{isNe ? 'आजका मुख्य आँकडा' : 'By the Numbers'}</h2>
                </div>
                <div className="nr-numbers-grid">
                  {brief.keyNumbers.map((kn, idx) => (
                    <div key={idx} className="nr-stat-box">
                      <div className="nr-stat-value">{kn.value}</div>
                      <div className="nr-stat-context">
                        {kn.context}
                        <CiteRefs nums={[kn.citationNum]} onJump={onJump} />
                      </div>
                      <div className="nr-stat-src">{kn.source}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* SECTOR DESKS — Balanced 2-col broadsheet columns */}
            {brief.sectorBriefs.length > 0 && (
              <section className="nr-section">
                <div className="nr-section-rule">
                  <h2>{isNe ? 'क्षेत्रगत डेस्क' : 'Around the Desks'}</h2>
                </div>
                <div className="nr-desks-grid">
                  {brief.sectorBriefs.map((sb) => {
                    const clr = CAT_COLORS[sb.category] || '#64748b';
                    return (
                      <div key={sb.category} className="nr-desk-col">
                        <div className="nr-desk-head" style={{ borderBottomColor: clr }}>
                          <span style={{ color: clr }}>{sb.label}</span>
                          <span className="nr-desk-count">
                            {sb.totalStories} {isNe ? 'विषय' : 'stories'}
                          </span>
                        </div>
                        <ul className="nr-desk-list">
                          {sb.items.map((it, idx) => {
                            const href = safeExternalUrl(it.url);
                            return (
                              <li key={idx}>
                                <h4>
                                  {href ? (
                                    <a href={href} target="_blank" rel="noopener noreferrer">{it.headline}</a>
                                  ) : (
                                    it.headline
                                  )}
                                  <CiteRefs nums={[it.citationNum]} onJump={onJump} />
                                </h4>
                                {it.excerpt && <p>{it.excerpt}</p>}
                                <div className="nr-desk-meta">
                                  {it.source} · {it.timeAgo}
                                  {it.sourceCount > 1 ? ` · +${it.sourceCount - 1} ${isNe ? 'अन्य' : 'more'}` : ''}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* REGIONAL SNAPSHOT */}
            {brief.regionalPulse.length > 0 && (
              <section className="nr-section">
                <div className="nr-section-rule">
                  <h2>{isNe ? 'प्रादेशिक समाचार' : 'Across the Provinces'}</h2>
                </div>
                <div className="nr-region-list">
                  {brief.regionalPulse.map((rp) => {
                    const href = safeExternalUrl(rp.url);
                    return (
                      <div key={rp.province} className="nr-region-row">
                        <div className="nr-region-name">
                          <strong>{rp.label}</strong>
                          <span>{rp.count} {isNe ? 'रिपोर्ट' : 'reports'}</span>
                        </div>
                        <div className="nr-region-headline">
                          {href ? (
                            <a href={href} target="_blank" rel="noopener noreferrer">{rp.topHeadline}</a>
                          ) : (
                            rp.topHeadline
                          )}
                          <CiteRefs nums={[rp.citationNum]} onJump={onJump} />
                          <span className="nr-region-src"> — {rp.source}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Collapsible Source Verification Index */}
            {brief.citations.length > 0 && (
              <details
                className="nr-sources-details"
                open={sourcesOpen}
                onToggle={(e) => setSourcesOpen(e.currentTarget.open)}
              >
                <summary>
                  <span>
                    {isNe ? 'सन्दर्भ र स्रोत सूची' : 'Sources & Verification Index'} ({brief.citations.length})
                  </span>
                </summary>
                <ol className="nr-sources-list">
                  {brief.citations.map((c) => {
                    const href = safeExternalUrl(c.url);
                    return (
                      <li key={c.num} id={`nr-cite-${c.num}`}>
                        <span className="nr-cite-idx">{c.num}</span>
                        <div className="nr-cite-entry">
                          {href ? (
                            <a href={href} target="_blank" rel="noopener noreferrer">{c.title}</a>
                          ) : (
                            <span>{c.title}</span>
                          )}
                          <span>{c.source} · {c.timeAgo}</span>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </details>
            )}

            <footer className="nr-footer">
              <strong>Nepal Civic Intelligence</strong>
              <span>
                {isNe
                  ? 'प्रत्येक तथ्य माथि सूचीकृत मूल सञ्चारमाध्यमबाट प्रमाणित गरी संकलित गरिएको छ।'
                  : 'All reporting synthesized strictly from the verified live sources cited above.'}
              </span>
            </footer>
          </>
        )}
      </article>

      {/* Always-visible Social Media Upload Kit for this Daily Briefing */}
      {!brief.empty && (
        <SocialKitPanel
          payload={sharePayload}
          title={isNe ? 'यो बुलेटिनको सोसल मिडिया अपलोड किट' : 'Social Media Upload Kit — Daily Briefing'}
          subtitle={isNe
            ? 'PNG कार्ड डाउनलोड गर्नुहोस् र Facebook, X, LinkedIn वा WhatsApp मा सिधै अपलोड गर्नुहोस्।'
            : 'Ready-to-upload graphic & captions linking directly to this Daily Briefing.'}
        />
      )}
    </div>
  );
}
