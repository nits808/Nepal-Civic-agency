import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import SocialPostModal from './components/SocialPostModal.jsx';
import { buildDeepLink } from './utils/socialPostEngine.js';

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
  const [socialPayload, setSocialPayload] = useState(null);

  const openModal = useCallback((article) => {
    if (!article) return;
    setSelectedArticle(article);
  }, []);

  const closeModal = useCallback(() => {
    setSelectedArticle(null);
  }, []);

  const openSocialPost = useCallback((payload) => {
    if (!payload) return;
    setSocialPayload(payload);
  }, []);

  const closeSocialPost = useCallback(() => {
    setSocialPayload(null);
  }, []);

  const isAnyOpen = Boolean(selectedArticle || socialPayload);

  // Ref-counted body scroll lock + Escape closes topmost modal first
  useEffect(() => {
    if (!isAnyOpen) return;
    const prev = parseInt(document.body.dataset.scrollLocks || '0', 10) || 0;
    document.body.dataset.scrollLocks = String(prev + 1);
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (socialPayload) closeSocialPost();
        else if (selectedArticle) closeModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      const next = Math.max(0, (parseInt(document.body.dataset.scrollLocks || '1', 10) || 1) - 1);
      document.body.dataset.scrollLocks = String(next);
      if (next === 0) document.body.style.overflow = '';
    };
  }, [isAnyOpen, socialPayload, selectedArticle, closeSocialPost, closeModal]);

  const safeLink = selectedArticle ? safeExternalUrl(selectedArticle.link) : null;

  return (
    <ModalContext.Provider value={{ selectedArticle, openModal, closeModal, openSocialPost, closeSocialPost }}>
      {children}
      {selectedArticle && (
        <div
          className="article-modal-overlay"
          onClick={closeModal}
          role="dialog"
          aria-modal="true"
          aria-label={selectedArticle.title || 'Article details'}
        >
          <div className="article-modal-content" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="article-modal-close"
              onClick={closeModal}
              aria-label="Close article modal"
            >
              &times;
            </button>
            <div
              className="article-modal-hero"
              style={selectedArticle.imageUrl
                ? { backgroundImage: `url("${selectedArticle.imageUrl}")` }
                : { background: 'linear-gradient(135deg, rgba(0,56,147,0.2), rgba(220,20,60,0.08))' }
              }
            >
              <div className="article-modal-badge">{selectedArticle.category}</div>
            </div>
            <div className="article-modal-body">
              <h2 className="article-modal-title">{selectedArticle.title}</h2>
              <div className="article-modal-meta">
                <span>📰 {selectedArticle.source}</span>
                <span>📅 {selectedArticle.timeAgo}</span>
                <span>📍 {[selectedArticle.district, selectedArticle.province].filter(Boolean).join(', ') || 'Nepal'}</span>
              </div>
              <p className="article-modal-desc">{selectedArticle.description}</p>

              <div className="article-modal-footer" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {selectedArticle.id && (
                  <button
                    type="button"
                    className="read-full-btn"
                    style={{ border: 'none', cursor: 'pointer' }}
                    onClick={() => {
                      const targetId = selectedArticle.id;
                      closeModal();
                      window.location.hash = `#/story?id=${encodeURIComponent(targetId)}`;
                      window.scrollTo({ top: 0, behavior: 'auto' });
                    }}
                  >
                    📰 Read Original Story &rarr;
                  </button>
                )}
                {safeLink && (
                  <a href={safeLink} target="_blank" rel="noopener noreferrer" className="btn">
                    Source Site ↗
                  </a>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={() => openSocialPost({
                    kind: 'story',
                    id: selectedArticle.id,
                    title: selectedArticle.title,
                    summary: selectedArticle.description || '',
                    category: selectedArticle.category || 'politics',
                    source: selectedArticle.source || '',
                    province: selectedArticle.province || '',
                    timeAgo: selectedArticle.timeAgo || '',
                    url: buildDeepLink({ kind: 'story', id: selectedArticle.id }),
                  })}
                >
                  📣 Social Kit
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <SocialPostModal payload={socialPayload} onClose={closeSocialPost} />
    </ModalContext.Provider>
  );
}

export function useModal() {
  return useContext(ModalContext);
}
