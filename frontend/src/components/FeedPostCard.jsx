import React, { useState, useEffect } from 'react';
import { CAT_COLORS, CAT_ICONS, FALLBACK_IMAGES, resolveArticleImage, articleLocation, isSourceVerified } from '../data.js';
import { useModal } from '../ModalContext.jsx';
import { buildDeepLink } from '../utils/socialPostEngine.js';
import { useLanguage } from '../context/LanguageContext.jsx';
import { localizeCategory, localizeSourceInitials } from '../i18n/translator.js';
import { canLookupOgImage, getCachedOgImage, fetchOriginalArticleImage } from '../utils/ogImageClient.js';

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

export default function FeedPostCard({
  article,
  clusterInfo,
  liked = false,
  saved = false,
  onToggleLike,
  onToggleSave,
}) {
  const { openModal } = useModal();
  const { effectiveLang, isNe, localizeArticle, t } = useLanguage();
  const [expanded, setExpanded] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const locArticle = localizeArticle(article);
  const cat = locArticle?._rawCategory || locArticle?.category || 'politics';
  const clr = CAT_COLORS[cat] || '#1a6aff';
  const fallbackUrl = FALLBACK_IMAGES[cat] || '/images/default-fallback.svg';
  const resolved = resolveArticleImage(locArticle);
  const cachedOg = locArticle?.link ? getCachedOgImage(locArticle.link) : undefined;
  const initialReal = resolved.type === 'rss' ? resolved.url : (cachedOg || null);
  const [imgSrc, setImgSrc] = useState(initialReal || fallbackUrl);
  const [isFallback, setIsFallback] = useState(!initialReal);
  const triedOgRef = React.useRef(resolved.type === 'rss' ? false : Boolean(cachedOg === null));

  useEffect(() => {
    const nextCached = locArticle?.link ? getCachedOgImage(locArticle.link) : undefined;
    const nextReal = resolved.type === 'rss' ? resolved.url : (nextCached || null);
    setImgSrc(nextReal || fallbackUrl);
    setIsFallback(!nextReal);
    triedOgRef.current = Boolean(nextCached === null);
  }, [resolved.url, resolved.type, locArticle?.link, fallbackUrl]);

  // If no RSS photo yet, fetch the publisher's real og:image BEFORE leaving a solid SVG fallback
  useEffect(() => {
    if (!isFallback || triedOgRef.current || !canLookupOgImage(locArticle?.link)) return;
    let active = true;
    triedOgRef.current = true;
    fetchOriginalArticleImage(locArticle.link).then((realUrl) => {
      if (active && realUrl) {
        setImgSrc(realUrl);
        setIsFallback(false);
      }
    });
    return () => { active = false; };
  }, [isFallback, locArticle?.link]);

  const titleText = decodeEntities(locArticle?.title || '');
  const desc = decodeEntities(locArticle?.description || '').trim();
  const needsExpand = desc.length > 180;
  const shownDesc = expanded || !needsExpand ? desc : `${desc.slice(0, 180).trimEnd()}…`;
  const verified = isSourceVerified(locArticle?._rawSource || locArticle?.source);
  const loc = articleLocation(locArticle, effectiveLang);
  const initials = localizeSourceInitials(locArticle?._rawSource || locArticle?.source, effectiveLang);

  const handleOpen = () => {
    if (locArticle?.id) {
      window.location.hash = `#/story?id=${encodeURIComponent(locArticle.id)}&lang=${encodeURIComponent(effectiveLang)}`;
      window.scrollTo({ top: 0, behavior: 'auto' });
    } else {
      openModal({ ...article, title: titleText, description: desc, imageUrl: imgSrc });
    }
  };

  const handleCopyLink = async () => {
    const url = buildDeepLink({ kind: 'story', id: locArticle.id, lang: effectiveLang });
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
      <div className="fb-post-head">
        <div className="fb-avatar" style={{ background: clr }} aria-hidden="true">
          {initials}
        </div>
        <div className="fb-post-meta">
          <div className="fb-source-row">
            <span className="fb-source-name">{locArticle.source}</span>
            {verified && (
              <span className="fb-verified-badge" title={t('verifiedSource')} aria-label={t('verifiedSource')}>✓</span>
            )}
            {clusterInfo?.sourceCount > 1 && (
              <span
                className="fb-cluster-chip"
                title={isNe ? `${clusterInfo.sourceCount} स्रोतद्वारा प्रकाशित` : `Covered by ${clusterInfo.sources.join(', ')}`}
              >
                {t('sourcesCount', { n: clusterInfo.sourceCount })}
              </span>
            )}
          </div>
          <div className="fb-sub-meta">
            <span>{locArticle.timeAgo}</span>
            <span>·</span>
            <span>{loc}</span>
          </div>
        </div>
        <span
          className="fb-cat-tag"
          style={{ background: `${clr}18`, color: clr, border: `1px solid ${clr}40` }}
        >
          {CAT_ICONS[cat] || '📰'} {localizeCategory(cat, effectiveLang)}
        </span>
      </div>

      <div className="fb-post-body">
        <h3
          className="fb-post-title"
          onClick={handleOpen}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && handleOpen()}
        >
          {titleText}
        </h3>
        {desc && (
          <p className="fb-post-desc">
            {shownDesc}{' '}
            {needsExpand && (
              <button type="button" className="fb-see-more" onClick={() => setExpanded((v) => !v)}>
                {expanded ? t('showLess') : t('seeMore')}
              </button>
            )}
          </p>
        )}
      </div>

      <div className="fb-post-media-wrap" onClick={handleOpen} role="button" tabIndex={-1}>
        <img
          src={imgSrc}
          alt={titleText}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className={`fb-post-media ${isFallback ? 'is-fallback' : ''}`}
          onError={() => {
            if (!triedOgRef.current && canLookupOgImage(locArticle?.link)) {
              triedOgRef.current = true;
              fetchOriginalArticleImage(locArticle.link).then((realUrl) => {
                if (realUrl && realUrl !== imgSrc) {
                  setImgSrc(realUrl);
                  setIsFallback(false);
                } else if (imgSrc !== fallbackUrl) {
                  setImgSrc(fallbackUrl);
                  setIsFallback(true);
                }
              });
              return;
            }
            if (imgSrc !== fallbackUrl) {
              setImgSrc(fallbackUrl);
              setIsFallback(true);
            }
          }}
        />
        {!isFallback && (
          <span className="fb-photo-pill" title={isNe ? 'मूल समाचारको तस्बिर' : 'Source article photo'}>
            {t('photo')}
          </span>
        )}
      </div>

      <div className="fb-post-actions">
        <button
          type="button"
          className={`fb-action-btn ${liked ? 'liked' : ''}`}
          onClick={() => onToggleLike(locArticle.id)}
          aria-pressed={liked}
        >
          <span>{liked ? '❤️' : '🤍'}</span>
          <span>{liked ? t('liked') : t('like')}</span>
        </button>
        <button
          type="button"
          className={`fb-action-btn ${saved ? 'saved' : ''}`}
          onClick={() => onToggleSave(locArticle.id)}
          aria-pressed={saved}
        >
          <span>{saved ? '🔖' : '📑'}</span>
          <span>{saved ? t('savedBtn') : t('save')}</span>
        </button>
        <button type="button" className="fb-action-btn" onClick={handleOpen}>
          <span>📖</span>
          <span>{t('read')}</span>
        </button>
        <button type="button" className="fb-action-btn fb-action-share" onClick={handleCopyLink}>
          <span>{copiedLink ? '✓' : '🔗'}</span>
          <span>{copiedLink ? t('copied') : t('copyLink')}</span>
        </button>
      </div>
    </article>
  );
}
