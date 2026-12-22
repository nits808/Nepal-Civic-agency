import React from 'react';
import { useLanguage } from './context/LanguageContext.jsx';
import { localizeSourceName } from './i18n/translator.js';

// ── Skeleton Shimmer Card (mimics ImageCard shape) ────────────
export function SkeletonCard() {
  return (
    <div className="skel-card">
      <div className="skel skel-img" />
      <div className="skel-body">
        <div className="skel skel-pill" />
        <div className="skel skel-line long" />
        <div className="skel skel-line medium" />
        <div className="skel skel-line short" />
        <div className="skel-foot">
          <div className="skel skel-line tiny" />
          <div className="skel skel-line tiny" />
        </div>
      </div>
    </div>
  );
}

// ── Skeleton FeedItem (mimics Dashboard feed row) ─────────────
export function SkeletonFeedItem() {
  return (
    <div className="skel-feed-item">
      <div className="skel skel-feed-thumb" />
      <div className="skel-feed-body">
        <div className="skel-feed-top">
          <div className="skel skel-pill" />
          <div className="skel skel-line tiny" />
        </div>
        <div className="skel skel-line long" />
        <div className="skel skel-line medium" />
        <div className="skel-feed-foot">
          <div className="skel skel-line tiny" />
          <div className="skel skel-line tiny" />
        </div>
      </div>
    </div>
  );
}

// ── New Article Toast (shown on WebSocket push) ───────────────
export function NewArticleToast({ toast, onDismiss }) {
  const { effectiveLang, isNe, formatNumber, t } = useLanguage();
  if (!toast) return null;
  const srcName = localizeSourceName(toast.source, effectiveLang);
  return (
    <div className="new-article-toast" onClick={onDismiss}>
      <div className="toast-icon">📡</div>
      <div className="toast-text">
        <strong>
          {isNe
            ? `${formatNumber(toast.count)} नयाँ समाचार`
            : `${toast.count} new article${toast.count > 1 ? 's' : ''}`}
        </strong>
        <span>{isNe ? `${srcName} बाट` : `from ${srcName}`}</span>
      </div>
      <div className="toast-badge">{t('liveBadge')}</div>
    </div>
  );
}

// ── Backend Status Indicator ───────────────────────────────────
export function BackendStatus({ online, wsConnected }) {
  const { isNe, t } = useLanguage();
  return (
    <div
      className="backend-status-pill"
      title={online
        ? (isNe ? 'एनसीआईजी ब्याकएन्ड सर्भरसँग जडित' : 'Connected to NCIG backend server')
        : (isNe ? 'क्लाइन्ट-साइड आरएसएस मोड सक्रिय' : 'Using client-side RSS fallback')}
    >
      <span className={`conn-dot ${online ? (wsConnected ? 'ok' : 'refresh') : 'error'}`} />
      <span>{online ? (wsConnected ? t('backendWsLive') : t('backendRest')) : t('backendRss')}</span>
    </div>
  );
}
