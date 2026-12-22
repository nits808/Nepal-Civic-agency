import React, { useMemo, useEffect, useState } from 'react';
import { CAT_COLORS, FALLBACK_IMAGES } from './data.js';
import { buildOriginalStoryArticle } from './utils/storySynthesisEngine.js';
import SocialKitPanel from './components/SocialKitPanel.jsx';

const SNAPSHOT_KEY = 'ncig_story_snapshots_v1';

function readHashId() {
  if (typeof window === 'undefined') return '';
  const raw = window.location.hash.replace(/^#\/?/, '');
  const query = raw.split('?')[1] || '';
  return new URLSearchParams(query).get('id') || '';
}

function saveSnapshot(story) {
  if (!story?.id) return;
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[story.id] = {
      id: story.id,
      title: story.headline,
      description: story.deck,
      category: story.category,
      province: story.province,
      district: story.district,
      source: story.sources[0] || 'Nepal Civic Intelligence',
      imageUrl: story.leadImageUrl,
      date: new Date().toISOString(),
      timeAgo: story.timeAgo,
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
  const [storyId, setStoryId] = useState(readHashId);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    const onHash = () => {
      setStoryId(readHashId());
      window.scrollTo({ top: 0, behavior: 'auto' });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const fallbackArticle = useMemo(() => readSnapshot(storyId), [storyId]);

  const story = useMemo(
    () => buildOriginalStoryArticle(storyId, articles, { fallbackArticle }),
    [storyId, articles, fallbackArticle]
  );

  useEffect(() => {
    if (story) saveSnapshot(story);
  }, [story]);

  const fallbackImg = FALLBACK_IMAGES[story?.category] || '/images/default-fallback.svg';
  const [heroSrc, setHeroSrc] = useState(fallbackImg);

  useEffect(() => {
    const safe = safeExternalUrl(story?.leadImageUrl);
    setHeroSrc(safe || fallbackImg);
  }, [story?.leadImageUrl, fallbackImg]);

  const openStory = (id) => {
    if (!id) return;
    window.history.replaceState(null, '', `#/story?id=${encodeURIComponent(id)}`);
    setStoryId(id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openDailyBrief = () => {
    window.history.replaceState(null, '', `#/analytics?tab=newsroom&lang=${story?.lang || 'en'}`);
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
          <h2 style={{ margin: '0 0 8px' }}>Story Not Available in Current Live Window</h2>
          <p style={{ color: 'var(--text-3)', marginBottom: 18 }}>
            This older story may have rotated out of the live feed. Read today&apos;s Daily Civic Briefing or browse the latest news stream.
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={openDailyBrief}>
              Read Today&apos;s Briefing →
            </button>
            <button type="button" className="btn" onClick={() => setPage('front')}>
              ← Back to News Feed
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isNe = story.lang === 'ne';
  const catColor = CAT_COLORS[story.category] || '#DC143C';

  return (
    <div className={`page st-page ${isNe ? 'lang-ne' : 'lang-en'}`}>
      <div className="st-layout">
        {/* MAIN ARTICLE COLUMN — Kathmandu Post / Online Khabar Style */}
        <article className="st-article">
          {/* Breadcrumb */}
          <nav className="st-breadcrumb no-print" aria-label="Breadcrumb">
            <button type="button" onClick={() => setPage('front')}>
              ← {isNe ? 'होम फिड' : 'News Feed'}
            </button>
            <span>/</span>
            <span style={{ color: catColor, fontWeight: 800 }}>{story.catLabel}</span>
            <span>/</span>
            <span>{story.province}</span>
          </nav>

          {/* Headline Block */}
          <header className="st-header">
            <div className="st-kicker-row">
              <span className="st-cat-badge" style={{ background: `${catColor}18`, color: catColor, borderColor: `${catColor}44` }}>
                {story.catLabel}
              </span>
              <span className="st-verified-pill">
                ● {story.sourceCount > 1
                  ? (isNe ? `${story.sourceCount} स्रोतबाट क्रस-चेक` : `Synthesized from ${story.sourceCount} Verified Outlets`)
                  : (isNe ? 'प्रमाणित स्रोत संक्षेप' : 'Verified Source Report')}
              </span>
            </div>

            <h1 className="st-headline">{story.headline}</h1>
            <p className="st-deck">{story.deck}</p>

            <div className="st-byline-bar">
              <div className="st-byline-left">
                <div className="st-byline-avatar" aria-hidden="true">NC</div>
                <div>
                  <div className="st-byline-name">{story.byline}</div>
                  <div className="st-byline-meta">
                    <span>{story.updatedAt || story.timeAgo}</span>
                    <span>·</span>
                    <span>{story.readMinutes} {isNe ? 'मिनेट पठन' : 'min read'}</span>
                    <span>·</span>
                    <span>{story.province}</span>
                  </div>
                </div>
              </div>

              <div className="st-action-strip no-print">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => document.getElementById('social-upload-kit')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                >
                  📣 {isNe ? 'सोसल मिडिया किट ↓' : 'Social Upload Kit ↓'}
                </button>
                <button type="button" className="btn" onClick={handleCopyLink}>
                  {copiedLink ? '✓ Copied' : '🔗 Copy Link'}
                </button>
                <button type="button" className="btn" onClick={() => window.print()}>
                  🖨 Print
                </button>
              </div>
            </div>
          </header>

          {/* Lead Photojournalism Hero */}
          <figure className="st-hero-figure">
            <img
              src={heroSrc}
              alt={story.headline}
              className="st-hero-img"
              onError={() => {
                if (heroSrc !== fallbackImg) setHeroSrc(fallbackImg);
              }}
            />
            <figcaption className="st-hero-caption">
              <span>{story.sources.join(' · ')}</span>
              <span>{story.timeAgo}</span>
            </figcaption>
          </figure>

          {/* Key Takeaways Box */}
          {story.keyTakeaways.length > 0 && (
            <aside className="st-takeaways">
              <h2>{isNe ? 'मुख्य बुँदाहरू' : 'Key Takeaways'}</h2>
              <ul>
                {story.keyTakeaways.map((point, i) => (
                  <li key={i}>{point}</li>
                ))}
              </ul>
            </aside>
          )}

          {/* Full Original Synthesized Article Body */}
          <div className="st-body">
            {story.bodyParagraphs.map((p, idx) => (
              <p key={idx}>
                {p.text}
                <sup className="nr-cite-sup">
                  <button
                    type="button"
                    className="nr-cite-btn"
                    onClick={() => document.getElementById(`st-cite-${p.citationNum}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                    title={`Source ${p.citationNum} (${p.source})`}
                  >
                    {p.citationNum}
                  </button>
                </sup>
              </p>
            ))}

            <p className="st-context-note">{story.contextLine}</p>
          </div>

          {/* Extracted Facts & Figures */}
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

          {/* Cross-Check Coverage Across Outlets */}
          <section className="st-sources-section">
            <h2 className="st-section-title">
              {isNe
                ? `स्रोत क्रस-चेक र तुलना (${story.sourceReports.length})`
                : `How Outlets Covered This Story (${story.sourceReports.length})`}
            </h2>
            <div className="st-source-cards">
              {story.sourceReports.map((rep) => {
                const href = safeExternalUrl(rep.url);
                return (
                  <div key={rep.citationNum} id={`st-cite-${rep.citationNum}`} className="st-source-card">
                    <div className="st-source-card-head">
                      <span className="st-source-name">
                        [{rep.citationNum}] {rep.source}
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

          {/* INLINE ALWAYS-VISIBLE SOCIAL MEDIA UPLOAD KIT */}
          <SocialKitPanel
            payload={story.socialPayload}
            title={isNe ? 'सोसल मिडियामा अपलोड गर्ने सामग्री' : 'Social Media Upload Kit (Ready to Post)'}
            subtitle={isNe
              ? 'यो PNG कार्ड डाउनलोड गर्नुहोस् र क्याप्सन कपी गरी Facebook, X, LinkedIn वा WhatsApp मा पोस्ट गर्नुहोस् — लिंक क्लिक गर्दा यही लेख खुल्छ।'
              : 'Download this branded graphic and copy the caption below — anyone who clicks the link lands right on this original article.'}
          />
        </article>

        {/* RIGHT SIDEBAR — More Stories & Daily Briefing */}
        <aside className="st-sidebar no-print">
          <div className="fb-rail-card fb-newsroom-rail">
            <div className="fb-nr-masthead">
              <span>{isNe ? 'दैनिक संक्षेप' : 'DAILY BRIEFING'}</span>
              <span>{story.lang.toUpperCase()}</span>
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
                    <span className="st-related-meta">{rel.source} · {rel.timeAgo || 'recent'}</span>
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
