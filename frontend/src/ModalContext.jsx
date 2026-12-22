import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useLanguage } from './context/LanguageContext.jsx';
import { articleLocation } from './data.js';
import { localizeCategory } from './i18n/translator.js';

const ModalContext = createContext();

function safeExternalUrl(url) {
  if (!url || typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

export function ModalProvider({ children }) {
  const [selectedArticle, setSelectedArticle] = useState(null);
  const { effectiveLang, isNe, localizeArticle, t } = useLanguage();

  const openModal = useCallback((article) => {
    if (!article) return;
    setSelectedArticle(article);
  }, []);

  const closeModal = useCallback(() => {
    setSelectedArticle(null);
  }, []);

  // Ref-counted body scroll lock + Escape closes modal
  useEffect(() => {
    if (!selectedArticle) return;
    const prev = parseInt(document.body.dataset.scrollLocks || '0', 10) || 0;
    document.body.dataset.scrollLocks = String(prev + 1);
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e) => {
      if (e.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      const next = Math.max(0, (parseInt(document.body.dataset.scrollLocks || '1', 10) || 1) - 1);
      document.body.dataset.scrollLocks = String(next);
      if (next === 0) document.body.style.overflow = '';
    };
  }, [selectedArticle, closeModal]);

  const localized = selectedArticle ? localizeArticle(selectedArticle) : null;
  const safeLink = localized ? safeExternalUrl(localized.link) : null;

  return (
    <ModalContext.Provider value={{ selectedArticle, openModal, closeModal }}>
      {children}
      {localized && (
        <div
          className="article-modal-overlay"
          onClick={closeModal}
          role="dialog"
          aria-modal="true"
          aria-label={localized.title || (isNe ? 'लेख विवरण' : 'Article details')}
        >
          <div className="article-modal-content" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="article-modal-close"
              onClick={closeModal}
              aria-label={isNe ? 'मोडल बन्द गर्नुहोस्' : 'Close article modal'}
            >
              &times;
            </button>
            <div
              className="article-modal-hero"
              style={localized.imageUrl
                ? { backgroundImage: `url("${localized.imageUrl}")` }
                : { background: 'linear-gradient(135deg, rgba(0,56,147,0.2), rgba(220,20,60,0.08))' }
              }
            >
              <div className="article-modal-badge">
                {localizeCategory(localized._rawCategory || localized.category, effectiveLang)}
              </div>
            </div>
            <div className="article-modal-body">
              <h2 className="article-modal-title">{localized.title}</h2>
              <div className="article-modal-meta">
                <span>📰 {localized.source}</span>
                <span>📅 {localized.timeAgo}</span>
                <span>📍 {articleLocation(localized, effectiveLang)}</span>
              </div>
              <p className="article-modal-desc">{localized.description}</p>

              <div className="article-modal-footer" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {localized.id && (
                  <button
                    type="button"
                    className="read-full-btn"
                    style={{ border: 'none', cursor: 'pointer' }}
                    onClick={() => {
                      const targetId = localized.id;
                      closeModal();
                      window.location.hash = `#/story?id=${encodeURIComponent(targetId)}&lang=${encodeURIComponent(effectiveLang)}`;
                      window.scrollTo({ top: 0, behavior: 'auto' });
                    }}
                  >
                    {t('readOriginalStory')}
                  </button>
                )}
                {safeLink && (
                  <a href={safeLink} target="_blank" rel="noopener noreferrer" className="btn">
                    {t('sourceSite')}
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </ModalContext.Provider>
  );
}

export function useModal() {
  return useContext(ModalContext);
}
