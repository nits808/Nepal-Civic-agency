import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  SOCIAL_FORMATS,
  buildSocialCaptions,
  renderSocialCardPng,
} from '../utils/socialPostEngine.js';

const PLATFORMS = [
  { id: 'facebook', label: 'Facebook' },
  { id: 'x',        label: 'X / Twitter' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'whatsapp', label: 'WhatsApp' },
];

export default function SocialPostModal({ payload, onClose }) {
  const canvasRef = useRef(null);
  const [platform, setPlatform] = useState('facebook');
  const [format, setFormat] = useState('square');
  const [theme, setTheme] = useState('dark');
  const [captions, setCaptions] = useState({});
  const [copiedKey, setCopiedKey] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const generated = useMemo(
    () => (payload ? buildSocialCaptions(payload) : { facebook: '', x: '', linkedin: '', whatsapp: '', link: '' }),
    [payload]
  );

  useEffect(() => {
    if (!payload) return;
    setCaptions(generated);
    setCopiedKey('');
    setStatusMsg('');
  }, [payload, generated]);

  useEffect(() => {
    if (!payload || !canvasRef.current) return;
    renderSocialCardPng(canvasRef.current, payload, format, theme);
  }, [payload, format, theme]);

  if (!payload) return null;

  const currentText = captions[platform] ?? generated[platform] ?? '';
  const charCount = currentText.length;
  const isOverX = platform === 'x' && charCount > 280;

  const flashCopied = (key, msg) => {
    setCopiedKey(key);
    setStatusMsg(msg || '');
    setTimeout(() => {
      setCopiedKey((k) => (k === key ? '' : k));
      setStatusMsg('');
    }, 2200);
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(currentText);
      flashCopied('text', 'Caption copied — paste directly to social media!');
    } catch {
      setStatusMsg('Copy blocked by browser — select text and press Ctrl+C.');
    }
  };

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = String(payload.category || 'nepal-news').replace(/[^a-z0-9-]/gi, '-').toLowerCase();
      a.download = `nepal-civic-intelligence-${safeName}-${format}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      flashCopied('dl', 'PNG graphic downloaded!');
    }, 'image/png');
  };

  const handleCopyImage = async () => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ClipboardItem === 'undefined') {
      handleDownloadPng();
      return;
    }
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        flashCopied('img', 'Image copied — paste directly into Facebook/X/LinkedIn!');
      } catch {
        handleDownloadPng();
      }
    }, 'image/png');
  };

  const handleNativeShare = async () => {
    if (typeof navigator === 'undefined' || !navigator.share) return;
    try {
      const shareData = { title: payload.title, text: currentText, url: generated.link };
      if (canvasRef.current && navigator.canShare) {
        const blob = await new Promise((resolve) => canvasRef.current.toBlob(resolve, 'image/png'));
        if (blob) {
          const file = new File([blob], 'nepal-civic-intelligence.png', { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) shareData.files = [file];
        }
      }
      await navigator.share(shareData);
    } catch {
      // User cancelled share sheet
    }
  };

  return (
    <div
      className="social-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Social Post Studio"
      onClick={onClose}
    >
      <div className="social-modal" onClick={(e) => e.stopPropagation()}>
        <div className="social-modal-head">
          <div>
            <h3>📣 Social Post Studio</h3>
            <p>Generate a ready-to-post graphic & caption with a direct link back to your site</p>
          </div>
          <button type="button" className="article-modal-close" onClick={onClose} aria-label="Close Social Post Studio">
            &times;
          </button>
        </div>

        <div className="social-modal-grid">
          {/* Left: Live Canvas Preview */}
          <div className="social-preview-col">
            <div className={`social-canvas-wrap fmt-${format}`}>
              <canvas ref={canvasRef} className="social-canvas" />
            </div>

            <div className="social-controls-row">
              <div className="social-chip-group">
                {Object.entries(SOCIAL_FORMATS).map(([key, cfg]) => (
                  <button
                    key={key}
                    type="button"
                    className={`chip ${format === key ? 'on' : ''}`}
                    onClick={() => setFormat(key)}
                  >
                    {key === 'square' ? '1:1' : key === 'landscape' ? '1.91:1' : '9:16'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="chip"
                onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              >
                {theme === 'dark' ? '🌙 Dark Card' : '☀️ Light Card'}
              </button>
            </div>

            <div className="social-btn-row">
              <button type="button" className="btn btn-primary" onClick={handleDownloadPng}>
                {copiedKey === 'dl' ? '✓ Downloaded' : '⬇ Download PNG'}
              </button>
              <button type="button" className="btn" onClick={handleCopyImage}>
                {copiedKey === 'img' ? '✓ Image Copied' : '📋 Copy Image'}
              </button>
              {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                <button type="button" className="btn" onClick={handleNativeShare}>
                  📤 Share
                </button>
              )}
            </div>
          </div>

          {/* Right: Platform Captions */}
          <div className="social-copy-col">
            <div className="social-platform-tabs" role="tablist" aria-label="Social platforms">
              {PLATFORMS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={platform === p.id}
                  className={`social-plat-btn ${platform === p.id ? 'active' : ''}`}
                  onClick={() => setPlatform(p.id)}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <textarea
              className="social-textarea"
              value={currentText}
              onChange={(e) => setCaptions((prev) => ({ ...prev, [platform]: e.target.value }))}
              rows={10}
              aria-label={`${platform} post caption`}
            />

            <div className="social-meta-row">
              <span className={`social-char-count ${isOverX ? 'over' : ''}`}>
                {charCount}{platform === 'x' ? ' / 280 chars' : ' chars'}
              </span>
              <button
                type="button"
                className="chip"
                onClick={() => setCaptions((prev) => ({ ...prev, [platform]: generated[platform] }))}
              >
                ↺ Reset
              </button>
            </div>

            <button type="button" className="btn btn-primary social-copy-main" onClick={handleCopyText}>
              {copiedKey === 'text' ? '✓ Post Text Copied!' : `📋 Copy ${PLATFORMS.find((p) => p.id === platform)?.label} Post`}
            </button>

            <div className="social-link-box">
              <span className="social-link-lbl">Direct article link:</span>
              <a href={generated.link} target="_blank" rel="noopener noreferrer">
                {generated.link}
              </a>
            </div>

            {statusMsg && <div className="social-status-msg">{statusMsg}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
