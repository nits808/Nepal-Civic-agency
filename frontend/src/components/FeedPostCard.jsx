import React, { useState, useEffect } from 'react';
import { CAT_COLORS, CAT_ICONS, FALLBACK_IMAGES, resolveArticleImage, articleLocation, isSourceVerified } from '../data.js';
import { useModal } from '../ModalContext.jsx';
import { buildDeepLink } from '../utils/socialPostEngine.js';

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“',
  ndash: '–', mdash: '—', hellip: '…', nbsp: ' ',
};

function decodeEntities(str) {
  return String(str || '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, code) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const cp = parseInt(code.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    if (code.startsWith('#')) {
      const cp = parseInt(code.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? m;
  });
}

function getSourceInitials(name = '') {
  const clean = String(name || 'N').trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

export default function FeedPostCard({
  article,
  clusterInfo,
  liked = false,
  saved = false,
  onToggleLike,
  onToggleSave,
}) {
  const { openModal } = useModal();
  const [expanded, setExpanded] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const cat = article?.category || 'politics';
  const clr = CAT_COLORS[cat] || '#1a6aff';
  const fallbackUrl = FALLBACK_IMAGES[cat] || '/images/default-fallback.svg';
  const resolved = resolveArticleImage(article);
  const [imgSrc, setImgSrc] = useState(resolved.url || fallbackUrl);
  const [isFallback, setIsFallback] = useState(resolved.type !== 'rss');

  useEffect(() => {
    setImgSrc(resolved.url || fallbackUrl);
    setIsFallback(resolved.type !== 'rss');
  }, [resolved.url, resolved.type, fallbackUrl]);

  const titleText = decodeEntities(article?.title || '');
  const desc = decodeEntities(article?.description || '').trim();
  const needsExpand = desc.length > 180;
  const shownDesc = expanded || !needsExpand ? desc : `${desc.slice(0, 180).trimEnd()}…`;
  const verified = isSourceVerified(article?.source);
  const loc = articleLocation(article);

  const handleOpen = () => {
    if (article?.id) {
      window.location.hash = `#/story?id=${encodeURIComponent(article.id)}`;
      window.scrollTo({ top: 0, behavior: 'auto' });
    } else {
      openModal({ ...article, title: titleText, description: desc, imageUrl: imgSrc });
    }
  };

  const handleCopyLink = async () => {
    const url = buildDeepLink({ kind: 'story', id: article.id });
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <article className="fb-post-card">
      {/* Header */}
      <div className="fb-post-head">
        <div className="fb-avatar" style={{ background: clr }} aria-hidden="true">
          {getSourceInitials(article.source)}
        </div>
        <div className="fb-post-meta">
          <div className="fb-source-row">
            <span className="fb-source-name">{article.source || 'Nepal News'}</span>
            {verified && (
              <span className="fb-verified-badge" title="Verified source" aria-label="Verified source">✓</span>
            )}
            {clusterInfo?.sourceCount > 1 && (
              <span className="fb-cluster-chip" title={`Covered by ${clusterInfo.sources.join(', ')}`}>
                {clusterInfo.sourceCount} sources
              </span>
            )}
          </div>
          <div className="fb-sub-meta">
            <span>{article.timeAgo || 'recent'}</span>
            <span>·</span>
            <span>{loc}</span>
          </div>
        </div>
        <span
          className="fb-cat-tag"
          style={{ background: `${clr}18`, color: clr, border: `1px solid ${clr}40` }}
        >
          {CAT_ICONS[cat] || '📰'} {cat}
        </span>
      </div>

      {/* Body text */}
      <div className="fb-post-body">
        <h3 className="fb-post-title" onClick={handleOpen} role="button" tabIndex={0}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && handleOpen()}>
          {titleText}
        </h3>
        {desc && (
          <p className="fb-post-desc">
            {shownDesc}{' '}
            {needsExpand && (
              <button type="button" className="fb-see-more" onClick={() => setExpanded((v) => !v)}>
                {expanded ? 'Show less' : 'See more'}
              </button>
            )}
          </p>
        )}
      </div>

      {/* Edge-to-edge media */}
      <div className="fb-post-media-wrap" onClick={handleOpen} role="button" tabIndex={-1}>
        <img
          src={imgSrc}
          alt={article.title}
          loading="lazy"
          decoding="async"
          className={`fb-post-media ${isFallback ? 'is-fallback' : ''}`}
          onError={() => {
            if (imgSrc !== fallbackUrl) {
              setImgSrc(fallbackUrl);
              setIsFallback(true);
            }
          }}
        />
        {!isFallback && (
          <span className="fb-photo-pill" title="Source article photo">📸 Photo</span>
        )}
      </div>

      {/* Interactive action bar */}
      <div className="fb-post-actions">
        <button
          type="button"
          className={`fb-action-btn ${liked ? 'liked' : ''}`}
          onClick={() => onToggleLike(article.id)}
          aria-pressed={liked}
        >
          <span>{liked ? '❤️' : '🤍'}</span>
          <span>{liked ? 'Liked' : 'Like'}</span>
        </button>
        <button
          type="button"
          className={`fb-action-btn ${saved ? 'saved' : ''}`}
          onClick={() => onToggleSave(article.id)}
          aria-pressed={saved}
        >
          <span>{saved ? '🔖' : '📑'}</span>
          <span>{saved ? 'Saved' : 'Save'}</span>
        </button>
        <button type="button" className="fb-action-btn" onClick={handleOpen}>
          <span>📖</span>
          <span>Read</span>
        </button>
        <button type="button" className="fb-action-btn fb-action-share" onClick={handleCopyLink}>
          <span>{copiedLink ? '✓' : '🔗'}</span>
          <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
        </button>
      </div>
    </article>
  );
}
