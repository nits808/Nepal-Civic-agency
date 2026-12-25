import React, { useMemo, useEffect, useState } from 'react';
import { CAT_COLORS, FALLBACK_IMAGES } from './data.js';
import { buildOriginalStoryArticle } from './utils/storySynthesisEngine.js';
import { useLanguage } from './context/LanguageContext.jsx';
import { localizeArticle as locArticleHelper } from './i18n/translator.js';
import { canLookupOgImage, getCachedOgImage, fetchOriginalArticleImage } from './utils/ogImageClient.js';
import { fetchAiStorySummary } from './utils/aiSummaryClient.js';

const SNAPSHOT_KEY = 'ncig_story_snapshots_v1';

function readHashId() {
  if (typeof window === 'undefined') return '';
  const raw = window.location.hash.replace(/^#\/?/, '');
  const query = raw.split('?')[1] || '';
  return new URLSearchParams(query).get('id') || '';
}

function saveSnapshot(story, rawAnchor) {
  if (!story?.id) return;
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[story.id] = {
      id: story.id,
      title: rawAnchor?.title || story.headline,
      description: rawAnchor?.description || story.deck,
      category: story.category,
      province: rawAnchor?.province || story.province,
      district: rawAnchor?.district || story.district,
      source: rawAnchor?.source || story.sources[0] || 'Nepal Civic Intelligence',
      imageUrl: story.leadImageUrl,
      date: rawAnchor?.date || new Date().toISOString(),
      timeAgo: rawAnchor?.timeAgo || story.timeAgo,
    };
    const keys = Object.keys(map);
    if (keys.length > 40) {
      for (const k of keys.slice(0, keys.length - 40)) delete map[k];
    }
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

function readSnapshot(id) {
  if (!id) return null;
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    const map = raw ? JSON.parse(raw) : {};
    return map[id] || null;
  } catch {
    return null;
  }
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

export function StoryArticlePage({ articles = [], loading, setPage }) {
  const { effectiveLang, isNe, formatNumber, translationCache, enqueueTranslations, t } = useLanguage();
  const [storyId, setStoryId] = useState(readHashId);
  const [copiedLink, setCopiedLink] = useState(false);
  const [aiSummary, setAiSummary] = useState(null);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [readProgress, setReadProgress] = useState(0);

  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement;
      const total = Math.max(1, doc.scrollHeight - doc.clientHeight);
      setReadProgress(Math.min(100, Math.max(0, Math.round((window.scrollY / total) * 100))));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, [storyId]);

  useEffect(() => {
    const onHash = () => {
      setStoryId(readHashId());
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const fallbackArticle = useMemo(() => {
    const snap = readSnapshot(storyId);
    if (!snap) return null;
    return isNe ? locArticleHelper(snap, 'ne', translationCache) : snap;
  }, [storyId, isNe, translationCache]);

  const rawAnchor = useMemo(
    () => articles.find((a) => String(a.id) === String(storyId)) || null,
    [articles, storyId]
  );

  useEffect(() => {
    if (isNe && rawAnchor) {
      enqueueTranslations([rawAnchor], { prioritize: true });
    }
  }, [isNe, rawAnchor, enqueueTranslations]);

  const story = useMemo(
    () => buildOriginalStoryArticle(storyId, articles, {
      fallbackArticle,
      lang: effectiveLang,
      translationCache,
    }),
    [storyId, articles, fallbackArticle, effectiveLang, translationCache]
  );

  useEffect(() => {
    if (story) saveSnapshot(story, rawAnchor);
  }, [story, rawAnchor]);

  useEffect(() => {
    if (!story?.id) {
      setAiSummary(null);
      return;
    }
    const sourceArticles = (story.sourceReports && story.sourceReports.length > 0)
      ? story.sourceReports.map((r) => ({
          title: r.headline,
          description: r.excerpt,
          source: r.source,
          date: rawAnchor?.date || '',
        }))
      : rawAnchor
        ? [{ title: rawAnchor.title, description: rawAnchor.description, source: rawAnchor.source, date: rawAnchor.date }]
        : [];
    if (sourceArticles.length === 0) return;

    let active = true;
    setAiSummary(null);
    setSummaryExpanded(false);
    fetchAiStorySummary({
      cacheId: story.id,
      title: story.headline,
      url: rawAnchor?.link || story?.sourceReports?.[0]?.url || '',
      articles: sourceArticles,
      lang: effectiveLang,
    }).then((res) => {
      if (active && res) setAiSummary(res);
    });
    return () => { active = false; };
  }, [story?.id, effectiveLang]); // eslint-disable-line react-hooks/exhaustive-deps

  const fallbackImg = FALLBACK_IMAGES[story?.category] || '/images/default-fallback.svg';
  const [heroSrc, setHeroSrc] = useState(fallbackImg);
  const triedHeroOgRef = React.useRef(false);

  useEffect(() => {
    const safe = safeExternalUrl(story?.leadImageUrl);
    if (safe) {
      setHeroSrc(safe);
      triedHeroOgRef.current = false;
      return;
    }
    const anchorUrl = rawAnchor?.link || story?.sourceReports?.[0]?.url;
    const cached = anchorUrl ? getCachedOgImage(anchorUrl) : undefined;
    if (cached) {
      setHeroSrc(cached);
      triedHeroOgRef.current = true;
      return;
    }
    setHeroSrc(fallbackImg);
    triedHeroOgRef.current = Boolean(cached === null);
    if (cached === undefined && canLookupOgImage(anchorUrl)) {
      let active = true;
      triedHeroOgRef.current = true;
      fetchOriginalArticleImage(anchorUrl).then((realUrl) => {
        if (active && realUrl) setHeroSrc(realUrl);
      });
      return () => { active = false; };
    }
  }, [story?.leadImageUrl, story?.sourceReports, rawAnchor?.link, fallbackImg]);

  const openStory = (id) => {
    if (!id) return;
    window.history.replaceState(
      null,
      '',
      `#/story?id=${encodeURIComponent(id)}&lang=${encodeURIComponent(effectiveLang)}`
    );
    setStoryId(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openDailyBrief = () => {
    window.history.replaceState(null, '', `#/analytics?tab=newsroom&lang=${encodeURIComponent(effectiveLang)}`);
    setPage('analytics');
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const handleCopyLink = async () => {
    if (!story?.shareUrl) return;
    try {
      await navigator.clipboard.writeText(story.shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore
    }
  };

  if (loading && !story) {
    return (
      <div className="page">
        <div className="nr-paper" style={{ maxWidth: 920, margin: '0 auto' }}>
          <div className="skel" style={{ height: 18, width: 180, marginBottom: 18 }} />
          <div className="skel" style={{ height: 42, width: '88%', marginBottom: 14 }} />
          <div className="skel" style={{ height: 22, width: '70%', marginBottom: 24 }} />
          <div className="skel" style={{ width: '100%', aspectRatio: '16 / 9' }} />
        </div>
      </div>
    );
  }

  if (!story) {
    return (
      <div className="page">
        <div className="card" style={{ maxWidth: 680, margin: '40px auto', padding: 36, textAlign: 'center' }}>
          <div style={{ fontSize: '2.2rem', marginBottom: 10 }}>📰</div>
          <h2 style={{ margin: '0 0 8px' }}>
            {isNe ? 'यो समाचार हालको प्रत्यक्ष सत्रमा उपलब्ध छैन' : 'Story Not Available in Current Live Window'}
          </h2>
          <p style={{ color: 'var(--text-3)', marginBottom: 18 }}>
            {isNe
              ? 'यो पुरानो समाचार प्रत्यक्ष फिडबाट हटिसकेको हुनसक्छ। आजको दैनिक नागरिक संक्षेप पढ्नुहोस् वा मुख्य समाचार फिडमा फर्कनुहोस्।'
              : 'This older story may have rotated out of the live feed. Read today’s Daily Civic Briefing or browse the latest news stream.'}
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={openDailyBrief}>
              {isNe ? 'दैनिक संक्षेप पढ्नुहोस् →' : "Read Today's Briefing →"}
            </button>
            <button type="button" className="btn" onClick={() => setPage('front')}>
              {isNe ? '← मुख्य समाचारमा फर्कनुहोस्' : '← Back to News Feed'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const catColor = CAT_COLORS[story.category] || '#DC143C';

  return (
    <div className={`page st-page ${isNe ? 'lang-ne' : 'lang-en'}`}>
      <div className="st-read-progress no-print" style={{ width: `${readProgress}%` }} aria-hidden="true" />
      <div className="st-layout">
        <article className="st-article">
          <nav className="st-breadcrumb no-print" aria-label={isNe ? 'ब्रेडक्रम्ब' : 'Breadcrumb'}>
            <button type="button" onClick={() => setPage('front')}>
              ← {isNe ? 'होम फिड' : 'News Feed'}
            </button>
            <span>/</span>
            <span style={{ color: catColor, fontWeight: 800 }}>{story.catLabel}</span>
            <span>/</span>
            <span>{story.province}</span>
          </nav>

          <header className="st-header">
            <div className="st-kicker-row">
              <span className="st-cat-badge" style={{ background: `${catColor}18`, color: catColor, borderColor: `${catColor}44` }}>
                {story.catLabel}
              </span>
              <span className="st-verified-pill">
                ● {story.sourceCount > 1
                  ? (isNe ? `${formatNumber(story.sourceCount)} स्रोतबाट क्रस-चेक` : `Synthesized from ${story.sourceCount} Verified Outlets`)
                  : (isNe ? 'प्रमाणित स्रोत संक्षेप' : 'Verified Source Report')}
              </span>
            </div>

            <h1 className="st-headline">{story.headline}</h1>
            <p className="st-deck">{aiSummary?.summary || story.deck}</p>
            {aiSummary?.detailedSummary && (
              <div style={{ marginTop: 8, marginBottom: 14 }}>
                {summaryExpanded && (
                  <div
                    style={{
                      marginBottom: 8,
                      padding: '12px 14px',
                      borderRadius: 10,
                      background: 'var(--bg-2)',
                      border: '1px solid var(--border)',
                      color: 'var(--text-2)',
                      fontSize: '0.94rem',
                      lineHeight: 1.65,
                    }}
                  >
                    {aiSummary.detailedSummary
                      .split(/\n{2,}/)
                      .map((p) => p.trim())
                      .filter(Boolean)
                      .map((para, idx) => (
                        <p key={idx} style={{ margin: idx === 0 ? 0 : '10px 0 0' }}>{para}</p>
                      ))}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setSummaryExpanded((v) => !v)}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: '#1a6aff',
                    fontWeight: 700,
                    fontSize: '0.84rem',
                    cursor: 'pointer',
                  }}
                >
                  {summaryExpanded
                    ? (isNe ? 'कम देखाउनुहोस् ▲' : 'Show less ▲')
                    : (isNe ? 'पूर्ण सारांश हेर्नुहोस् (थप हेर्नुहोस्) ▼' : 'See more (full summary) ▼')}
                </button>
              </div>
            )}

            <div className="st-byline-bar">
              <div className="st-byline-left">
                <div className="st-byline-avatar" aria-hidden="true">{isNe ? 'नासू' : 'NC'}</div>
                <div>
                  <div className="st-byline-name">{story.byline}</div>
                  <div className="st-byline-meta">
                    <span>{story.updatedAt || story.timeAgo}</span>
                    <span>·</span>
                    <span>{formatNumber(story.readMinutes)} {isNe ? 'मिनेट पठन' : 'min read'}</span>
                    <span>·</span>
                    <span>{story.province}</span>
                  </div>
                </div>
              </div>

              <div className="st-action-strip no-print">
                <button type="button" className="btn" onClick={handleCopyLink}>
                  {copiedLink ? `✓ ${t('copied')}` : `🔗 ${t('copyLink')}`}
                </button>
                <button type="button" className="btn" onClick={() => window.print()}>
                  🖨 {isNe ? 'प्रिन्ट' : 'Print'}
                </button>
              </div>
            </div>
          </header>

          <figure className="st-hero-figure">
            <img
              src={heroSrc}
              alt={story.headline}
              className="st-hero-img"
              referrerPolicy="no-referrer"
              onError={() => {
                const anchorUrl = rawAnchor?.link || story?.sourceReports?.[0]?.url;
                if (!triedHeroOgRef.current && canLookupOgImage(anchorUrl)) {
                  triedHeroOgRef.current = true;
                  fetchOriginalArticleImage(anchorUrl).then((realUrl) => {
                    if (realUrl && realUrl !== heroSrc) setHeroSrc(realUrl);
                    else if (heroSrc !== fallbackImg) setHeroSrc(fallbackImg);
                  });
                  return;
                }
                if (heroSrc !== fallbackImg) setHeroSrc(fallbackImg);
              }}
            />
            <figcaption className="st-hero-caption">
              <span>{story.sources.join(' · ')}</span>
              <span>{story.timeAgo}</span>
            </figcaption>
          </figure>

          {(aiSummary?.detailedSummary || aiSummary?.summary || story.deck) && (
            <aside className="st-takeaways">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                <h2 style={{ margin: 0 }}>{isNe ? 'पूर्ण सारांश' : 'Summary'}</h2>
                {aiSummary?.detailedSummary && (
                  <span
                    style={{
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      letterSpacing: '0.03em',
                      padding: '2px 8px',
                      borderRadius: 999,
                      background: 'rgba(26, 106, 255, 0.1)',
                      color: '#1a6aff',
                      border: '1px solid rgba(26, 106, 255, 0.22)',
                    }}
                  >
                    {isNe ? 'विस्तृत सारांश' : 'Full Summary'}
                  </span>
                )}
              </div>
              {(aiSummary?.detailedSummary || aiSummary?.summary || story.bodyParagraphs?.slice(0, 3).map(p => p.text).join('\n\n') || story.deck)
                .split(/\n{2,}/)
                .map((p) => p.trim())
                .filter(Boolean)
                .map((para, i) => (
                  <p key={i} style={{ margin: i === 0 ? 0 : '10px 0 0', lineHeight: 1.68, color: 'var(--text-1)' }}>
                    {para}
                  </p>
                ))}
              {aiSummary?.whyItMatters && (
                <p style={{ margin: '12px 0 0', fontSize: '0.88rem', color: 'var(--text-2)', borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                  <strong>{isNe ? 'किन महत्त्वपूर्ण छ: ' : 'Why it matters: '}</strong>
                  {aiSummary.whyItMatters}
                </p>
              )}
            </aside>
          )}

          <div className="st-body">
            {story.bodyParagraphs.map((p, idx) => (
              <p key={idx}>
                {p.text}
                <sup className="nr-cite-sup">
                  <button
                    type="button"
                    className="nr-cite-btn"
                    onClick={() => document.getElementById(`st-cite-${p.citationNum}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                    title={isNe ? `स्रोत ${formatNumber(p.citationNum)} (${p.source})` : `Source ${p.citationNum} (${p.source})`}
                  >
                    {formatNumber(p.citationNum)}
                  </button>
                </sup>
              </p>
            ))}

            <p className="st-context-note">{story.contextLine}</p>
          </div>

          {(story.facts.agencies.length > 0 || story.facts.figures.length > 0 || story.facts.locations.length > 0) && (
            <section className="st-facts-bar">
              {story.facts.agencies.length > 0 && (
                <div>
                  <div className="st-fact-lbl">{isNe ? 'सम्बद्ध निकाय' : 'Institutions'}</div>
                  <div className="case-fact-chips">
                    {story.facts.agencies.map((ag) => (
                      <span key={ag} className="case-fact-chip">{ag}</span>
                    ))}
                  </div>
                </div>
              )}
              {story.facts.figures.length > 0 && (
                <div>
                  <div className="st-fact-lbl">{isNe ? 'मुख्य आँकडा' : 'Key Figures'}</div>
                  <div className="case-fact-chips">
                    {story.facts.figures.map((fg) => (
                      <span key={fg} className="case-fact-chip amount">{fg}</span>
                    ))}
                  </div>
                </div>
              )}
              {story.facts.locations.length > 0 && (
                <div>
                  <div className="st-fact-lbl">{isNe ? 'स्थान' : 'Locations'}</div>
                  <div className="case-fact-chips">
                    {story.facts.locations.map((lc) => (
                      <span key={lc} className="case-fact-chip">📍 {lc}</span>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          <section className="st-sources-section">
            <h2 className="st-section-title">
              {isNe
                ? `स्रोत क्रस-चेक र तुलना (${formatNumber(story.sourceReports.length)})`
                : `How Outlets Covered This Story (${story.sourceReports.length})`}
            </h2>
            <div className="st-source-cards">
              {story.sourceReports.map((rep) => {
                const href = safeExternalUrl(rep.url);
                return (
                  <div key={rep.citationNum} id={`st-cite-${rep.citationNum}`} className="st-source-card">
                    <div className="st-source-card-head">
                      <span className="st-source-name">
                        [{formatNumber(rep.citationNum)}] {rep.source}
                      </span>
                      <span className="st-source-time">{rep.timeAgo}</span>
                    </div>
                    <div className="st-source-headline">
                      {href ? (
                        <a href={href} target="_blank" rel="noopener noreferrer">{rep.headline} ↗</a>
                      ) : rep.headline}
                    </div>
                    {rep.excerpt && <p className="st-source-excerpt">{rep.excerpt}</p>}
                  </div>
                );
              })}
            </div>
          </section>
        </article>

        <aside className="st-sidebar no-print">
          <div className="fb-rail-card fb-newsroom-rail">
            <div className="fb-nr-masthead">
              <span>{isNe ? 'दैनिक संक्षेप' : 'DAILY BRIEFING'}</span>
              <span>{isNe ? 'नेपाली' : 'EN'}</span>
            </div>
            <p className="fb-nr-meta" style={{ marginBottom: 10 }}>
              {isNe
                ? 'आजका सबै मुख्य समाचार समेटिएको पूर्ण संस्करण पढ्नुहोस्।'
                : 'Read today’s full broadsheet digest synthesized from verified Nepal outlets.'}
            </p>
            <button type="button" className="btn btn-primary" style={{ width: '100%' }} onClick={openDailyBrief}>
              {isNe ? 'दैनिक संक्षेप पढ्नुहोस् →' : "Open Today's Briefing →"}
            </button>
          </div>

          {story.relatedStories.length > 0 && (
            <div className="fb-rail-card">
              <div className="fb-rail-title">
                {isNe ? 'थप समाचारहरू' : 'Read Next on Nepal Civic Intelligence'}
              </div>
              <div className="st-related-list">
                {story.relatedStories.map((rel) => (
                  <button
                    key={rel.id}
                    type="button"
                    className="st-related-item"
                    onClick={() => openStory(rel.id)}
                  >
                    <span className="st-related-title">{rel.title}</span>
                    <span className="st-related-meta">{rel.source} · {rel.timeAgo || (isNe ? 'हालै' : 'recent')}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
