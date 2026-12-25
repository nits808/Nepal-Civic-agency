import React, { useMemo, useState, useEffect } from 'react';
import {
  CAT_LABELS,
  generateNewsroomArticle,
} from '../utils/newsroomEngine.js';
import { CAT_COLORS, FALLBACK_IMAGES } from '../data.js';
import { buildDeepLink } from '../utils/socialPostEngine.js';
import { useEditorAuth } from '../context/EditorAuthContext.jsx';
import { useLanguage, LanguageToggle } from '../context/LanguageContext.jsx';
import { localizeCategory } from '../i18n/translator.js';
import { canLookupOgImage, getCachedOgImage, fetchOriginalArticleImage } from '../utils/ogImageClient.js';
import { fetchAiStorySummary } from '../utils/aiSummaryClient.js';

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

function CiteRefs({ nums = [], onJump, formatNumber, isNe }) {
  if (!nums.length) return null;
  return (
    <sup className="nr-cite-sup">
      {nums.map((n) => (
        <button
          key={n}
          type="button"
          className="nr-cite-btn"
          onClick={() => onJump(n)}
          title={isNe ? `स्रोत [${formatNumber(n)}]` : `Source [${n}]`}
        >
          {formatNumber(n)}
        </button>
      ))}
    </sup>
  );
}

export default function NewsroomArticleView({ articles = [] }) {
  const { isEditor } = useEditorAuth();
  const { effectiveLang, isNe, setLang, localizeArticles, formatNumber } = useLanguage();
  const [edition, setEdition] = useState('all');
  const [windowHours, setWindowHours] = useState(48);
  const [copyStatus, setCopyStatus] = useState('');
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [leadImgSrc, setLeadImgSrc] = useState('');
  const [aiBrief, setAiBrief] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);

  const localizedArticles = useMemo(
    () => localizeArticles(articles),
    [articles, localizeArticles]
  );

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
    () => generateNewsroomArticle(localizedArticles, { edition, windowHours, lang: effectiveLang }),
    [localizedArticles, edition, windowHours, effectiveLang]
  );

  const fallbackLeadImg = FALLBACK_IMAGES[brief.leadStory?.category] || '/images/default-fallback.svg';

  // Upgrade the Lead Story with genuine AI editorial synthesis (cached 12h per edition/lead)
  useEffect(() => {
    const lead = brief.leadStory;
    if (!lead || !lead.id || brief.empty) {
      setAiBrief(null);
      setAiLoading(false);
      return undefined;
    }
    const relatedPool = [
      lead,
      ...brief.takeaways.slice(0, 3),
    ].map((item) => ({
      title: item.headline || item.text || '',
      description: item.summary || (item.paragraphs || []).map((p) => p.text).join(' '),
      source: item.source || 'News Outlet',
      url: item.url || '',
    }));

    let active = true;
    setAiBrief(null);
    setAiLoading(true);
    fetchAiStorySummary({
      cacheId: `nr-lead:${edition}:${lead.id}`,
      title: lead.headline,
      url: lead.url,
      articles: relatedPool,
      lang: effectiveLang,
    })
      .then((res) => {
        if (!active) return;
        if (res) setAiBrief(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setAiLoading(false);
      });
    return () => { active = false; };
  }, [brief.empty, brief.leadStory?.id, brief.leadStory?.headline, edition, effectiveLang]);

  useEffect(() => {
    const safe = safeExternalUrl(brief.leadStory?.imageUrl);
    if (safe) {
      setLeadImgSrc(safe);
      return;
    }
    const leadUrl = brief.leadStory?.url;
    const cached = leadUrl ? getCachedOgImage(leadUrl) : undefined;
    if (cached) {
      setLeadImgSrc(cached);
      return;
    }
    setLeadImgSrc(fallbackLeadImg);
    if (cached === undefined && canLookupOgImage(leadUrl)) {
      let active = true;
      fetchOriginalArticleImage(leadUrl).then((realUrl) => {
        if (active && realUrl) setLeadImgSrc(realUrl);
      });
      return () => { active = false; };
    }
  }, [brief.leadStory?.imageUrl, brief.leadStory?.url, fallbackLeadImg]);

  const flashCopy = (label) => {
    setCopyStatus(label);
    setTimeout(() => setCopyStatus((cur) => (cur === label ? '' : cur)), 2000);
  };

  const handleCopyLink = async () => {
    const link = buildDeepLink({ kind: 'newsroom', lang: effectiveLang });
    try {
      await navigator.clipboard.writeText(link);
      flashCopy('link');
    } catch {
      flashCopy('err');
    }
  };

  const openOriginalStory = (id) => {
    if (!id) return;
    window.location.hash = `#/story?id=${encodeURIComponent(id)}&lang=${encodeURIComponent(effectiveLang)}`;
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const openInEditorStudio = () => {
    window.location.hash = `#/editor?tab=studio&brief=${encodeURIComponent(effectiveLang)}`;
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const onJump = (num) => jumpToCitation(num, setSourcesOpen);
  const leadHref = safeExternalUrl(brief.leadStory?.url);
  const leadAccent = CAT_COLORS[brief.leadStory?.category] || '#DC143C';
  const wordmark = isNe ? 'नेपाल नागरिक सूचना' : 'Nepal Civic Intelligence';

  return (
    <div className={`nr-shell ${isNe ? 'lang-ne' : 'lang-en'}`}>
      {/* Edition Controls Bar */}
      <div className="nr-toolbar no-print">
        <div className="nr-toolbar-group">
          <LanguageToggle />

          <select
            className="story-select"
            value={edition}
            onChange={(e) => setEdition(e.target.value)}
            aria-label={isNe ? 'संस्करण डेस्क छान्नुहोस्' : 'Select edition desk'}
          >
            <option value="all">{CAT_LABELS.all[effectiveLang]}</option>
            {activeCategories.map((cat) => (
              <option key={cat} value={cat}>
                {CAT_LABELS[cat]?.[effectiveLang] || localizeCategory(cat, effectiveLang)}
              </option>
            ))}
          </select>

          <select
            className="story-select"
            value={windowHours}
            onChange={(e) => setWindowHours(Number(e.target.value))}
            aria-label={isNe ? 'समयावधि छान्नुहोस्' : 'Select time window'}
          >
            <option value={24}>{isNe ? 'पछिल्लो २४ घण्टा' : 'Last 24h'}</option>
            <option value={48}>{isNe ? 'पछिल्लो ४८ घण्टा' : 'Last 48h'}</option>
            <option value={0}>{isNe ? 'सबै उपलब्ध' : 'All loaded'}</option>
          </select>
        </div>

        <div className="nr-toolbar-actions">
          <button type="button" className="btn" onClick={handleCopyLink} disabled={brief.empty}>
            {copyStatus === 'link'
              ? (isNe ? '✓ लिंक कपी भयो' : '✓ Link Copied')
              : (isNe ? '🔗 लिंक कपी' : '🔗 Copy Link')}
          </button>
          <button type="button" className="btn" onClick={() => window.print()} disabled={brief.empty}>
            🖨 {isNe ? 'प्रिन्ट' : 'Print'}
          </button>
          {isEditor && (
            <button type="button" className="btn btn-primary" onClick={openInEditorStudio}>
              ✏️ {isNe ? 'स्टुडियोमा खोल्नुहोस्' : 'Open in Studio'}
            </button>
          )}
        </div>
      </div>

      {/* Broadsheet Publication */}
      <article className="nr-paper">
        <header className="nr-masthead">
          <div className="nr-masthead-top">
            <span className="nr-masthead-date">{brief.meta.dateFormatted}</span>
            <span className="nr-masthead-edition">
              {isNe ? 'दैनिक नागरिक संस्करण' : 'DAILY CIVIC EDITION'} · {CAT_LABELS[edition]?.[effectiveLang] || localizeCategory(edition, effectiveLang)}
            </span>
          </div>

          <div className="nr-wordmark">{wordmark}</div>

          <div className="nr-masthead-meta">
            <span>{isNe ? 'सम्पादकीय विश्लेषण डेस्क' : 'By the Editorial Intelligence Desk'}</span>
            <span>·</span>
            <span>{formatNumber(brief.meta.readMinutes)} {isNe ? 'मिनेट पठन' : 'min read'}</span>
            <span>·</span>
            <span>
              {formatNumber(brief.meta.articlesScanned)} {isNe ? 'रिपोर्ट' : 'reports'} · {formatNumber(brief.meta.sourcesCount)} {isNe ? 'स्रोत' : 'outlets'}
            </span>
            {!isNe && brief.meta.otherLanguageCount > 0 && (
              <>
                <span>·</span>
                <button
                  type="button"
                  className="nr-alt-lang-btn no-print"
                  onClick={() => setLang('ne')}
                >
                  {`नेपाली संस्करण (${brief.meta.otherLanguageCount}) →`}
                </button>
              </>
            )}
          </div>
        </header>

        {(brief.meta.windowNote || brief.meta.languageFallbackNote || copyStatus === 'err') && (
          <div className="nr-notice-stack">
            {brief.meta.windowNote && <div className="nr-notice">{brief.meta.windowNote}</div>}
            {brief.meta.languageFallbackNote && <div className="nr-notice">{brief.meta.languageFallbackNote}</div>}
            {copyStatus === 'err' && (
              <div className="nr-notice">
                {isNe
                  ? 'क्लिपबोर्ड अवरुद्ध भयो — प्रिन्ट प्रयोग गर्नुहोस् वा पाठ म्यानुअल रूपमा छान्नुहोस्।'
                  : 'Clipboard blocked — use Print or select text manually.'}
              </div>
            )}
          </div>
        )}

        <div className="nr-title-block">
          <h1 className="nr-headline">{brief.headline}</h1>
          <p className="nr-deck">{brief.deck}</p>
        </div>

        {!brief.empty && (
          <>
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
                        referrerPolicy="no-referrer"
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
                      <CiteRefs nums={[brief.leadStory.citationNum]} onJump={onJump} formatNumber={formatNumber} isNe={isNe} />
                    </h2>

                    <div className="nr-consensus-strip">
                      <span className="nr-consensus-dot" />
                      <span>{brief.leadStory.consensusText}</span>
                      {aiBrief && (
                        <span style={{
                          marginLeft: 'auto', fontSize: '0.62rem', fontWeight: 700,
                          padding: '1px 7px', borderRadius: 999,
                          background: 'rgba(16,185,129,0.12)', color: '#10b981',
                          border: '1px solid rgba(16,185,129,0.32)',
                        }}>
                          ✨ {isNe ? 'एआई सम्पादकीय संक्षेप' : 'AI Editorial Synthesis'}
                        </span>
                      )}
                      {!aiBrief && aiLoading && (
                        <span style={{ marginLeft: 'auto', fontSize: '0.62rem', color: 'var(--text-4)' }}>
                          {isNe ? 'संक्षेप तयार हुँदैछ…' : 'Synthesizing…'}
                        </span>
                      )}
                    </div>

                    <div className="nr-lead-prose">
                      {aiBrief?.detailedSummary
                        ? aiBrief.detailedSummary.split(/\n{2,}/).filter(Boolean).map((txt, idx) => (
                          <p key={`ai-${idx}`}>{txt.trim()}</p>
                        ))
                        : aiBrief?.summary
                          ? <p>{aiBrief.summary}</p>
                          : brief.leadStory.paragraphs.map((p, idx) => (
                            <p key={idx}>
                              {p.text}
                              <CiteRefs nums={p.citationNums} onJump={onJump} formatNumber={formatNumber} isNe={isNe} />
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

                <div className="nr-why-box">
                  <span className="nr-why-label">
                    {isNe ? 'किन महत्त्वपूर्ण छ' : 'WHY IT MATTERS'}
                  </span>
                  <p>{aiBrief?.whyItMatters || brief.leadStory.whyItMatters}</p>
                  {aiBrief?.whatsNext && (
                    <p style={{ marginTop: 6, fontSize: '0.78rem', opacity: 0.9 }}>
                      <strong>{isNe ? 'अब के हुन्छ: ' : "What's next: "}</strong>
                      {aiBrief.whatsNext}
                    </p>
                  )}
                </div>
              </section>
            )}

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
                              {formatNumber(t.sourceCount)} {isNe ? 'स्रोत' : 'sources'}
                            </span>
                          )}
                        </div>
                        <h3 className="nr-brief-title">
                          {t.id ? (
                            <a href={`#/story?id=${encodeURIComponent(t.id)}&lang=${encodeURIComponent(effectiveLang)}`} onClick={(e) => { e.preventDefault(); openOriginalStory(t.id); }}>
                              {t.text}
                            </a>
                          ) : href ? (
                            <a href={href} target="_blank" rel="noopener noreferrer">{t.text}</a>
                          ) : (
                            t.text
                          )}
                          <CiteRefs nums={t.citationNums} onJump={onJump} formatNumber={formatNumber} isNe={isNe} />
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
                        <CiteRefs nums={[kn.citationNum]} onJump={onJump} formatNumber={formatNumber} isNe={isNe} />
                      </div>
                      <div className="nr-stat-src">{kn.source}</div>
                    </div>
                  ))}
                </div>
              </section>
            )}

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
                            {formatNumber(sb.totalStories)} {isNe ? 'विषय' : 'stories'}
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
                                  <CiteRefs nums={[it.citationNum]} onJump={onJump} formatNumber={formatNumber} isNe={isNe} />
                                </h4>
                                {it.excerpt && <p>{it.excerpt}</p>}
                                <div className="nr-desk-meta">
                                  {it.source} · {it.timeAgo}
                                  {it.sourceCount > 1 ? ` · +${formatNumber(it.sourceCount - 1)} ${isNe ? 'अन्य' : 'more'}` : ''}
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
                          <span>{formatNumber(rp.count)} {isNe ? 'रिपोर्ट' : 'reports'}</span>
                        </div>
                        <div className="nr-region-headline">
                          {href ? (
                            <a href={href} target="_blank" rel="noopener noreferrer">{rp.topHeadline}</a>
                          ) : (
                            rp.topHeadline
                          )}
                          <CiteRefs nums={[rp.citationNum]} onJump={onJump} formatNumber={formatNumber} isNe={isNe} />
                          <span className="nr-region-src"> — {rp.source}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {brief.citations.length > 0 && (
              <details
                className="nr-sources-details"
                open={sourcesOpen}
                onToggle={(e) => setSourcesOpen(e.currentTarget.open)}
              >
                <summary>
                  <span>
                    {isNe ? 'सन्दर्भ र स्रोत सूची' : 'Sources & Verification Index'} ({formatNumber(brief.citations.length)})
                  </span>
                </summary>
                <ol className="nr-sources-list">
                  {brief.citations.map((c) => {
                    const href = safeExternalUrl(c.url);
                    return (
                      <li key={c.num} id={`nr-cite-${c.num}`}>
                        <span className="nr-cite-idx">{formatNumber(c.num)}</span>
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
              <strong>{wordmark}</strong>
              <span>
                {isNe
                  ? 'प्रत्येक तथ्य माथि सूचीकृत मूल सञ्चारमाध्यमबाट प्रमाणित गरी संकलित गरिएको छ।'
                  : 'All reporting synthesized strictly from the verified live sources cited above.'}
              </span>
            </footer>
          </>
        )}
      </article>
    </div>
  );
}
