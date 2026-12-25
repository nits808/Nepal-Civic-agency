// ═══════════════════════════════════════════════════════════════
// Shared Serverless Article Row Mapper (api/_lib — zero extra fn)
// Used by api/articles.js and api/articles-lookup.js
// ═══════════════════════════════════════════════════════════════

import { computeSourceHash } from './translator.js';
import { decodeHtmlEntities } from './articleText.js';

export function isMissingTranslationsError(err) {
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('article_translations') || msg.includes('no such table');
}

export function mapArticleRow(a, now = Date.now()) {
  const { _t_title_ne, _t_description_ne, _t_source_hash, ...rest } = a;
  const expectedHash = computeSourceHash(a.title, a.description);
  const validTranslation = Boolean(
    _t_title_ne &&
    (!_t_source_hash || _t_source_hash === expectedHash)
  );

  const mins = Math.floor((now - new Date(a.date).getTime()) / 60000);
  let timeAgo = 'recently';
  if (!Number.isNaN(mins) && mins >= 0) {
    if (mins < 1) timeAgo = 'just now';
    else if (mins < 60) timeAgo = `${mins}m ago`;
    else if (mins < 1440) timeAgo = `${Math.floor(mins / 60)}h ago`;
    else timeAgo = `${Math.floor(mins / 1440)}d ago`;
  }

  const cleanTitle = decodeHtmlEntities(String(a.title || '')).replace(/\s+/g, ' ').trim();
  let cleanDesc = decodeHtmlEntities(
    String(a.description || '').replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanDesc || cleanDesc === a.source || cleanDesc.includes('news.google.com') || cleanDesc.length < 15) {
    cleanDesc = `${cleanTitle.split(' - ')[0].trim()} — Read full coverage on ${a.source || 'News'}.`;
  }

  return {
    ...rest,
    title: cleanTitle,
    description: cleanDesc,
    title_ne: validTranslation ? _t_title_ne : null,
    description_ne: validTranslation ? (_t_description_ne || null) : null,
    timeAgo,
    imageUrl: a.og_image || a.image_url || `/images/${a.category || 'politics'}-fallback.svg`,
    hasRealImage: Boolean(a.og_image || a.image_url),
  };
}
