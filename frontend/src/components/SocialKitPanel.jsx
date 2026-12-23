import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  SOCIAL_FORMATS,
  buildSocialCaptions,
  loadSocialCardImage,
  renderSocialCardPng,
} from '../utils/socialPostEngine.js';
import { fetchOriginalArticleImage, canLookupOgImage } from '../utils/ogImageClient.js';

const PLATFORMS = [
  { id: 'facebook', label: 'Facebook' },
  { id: 'x',        label: 'X / Twitter' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'whatsapp', label: 'WhatsApp' },
];

export default function SocialKitPanel({
  payload,
  title = 'Social Media Upload Kit',
  subtitle = 'Ready-to-upload graphic & caption linking directly to this original article on your site',
}) {
  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const [platform, setPlatform] = useState('facebook');
  const [format, setFormat] = useState('square');
  const [theme, setTheme] = useState('dark');
  const [showPhoto, setShowPhoto] = useState(true);
  const [customPhotoUrl, setCustomPhotoUrl] = useState('');
  const [loadedImg, setLoadedImg] = useState(null);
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

  // Reset custom upload when switching stories
  useEffect(() => {
    setCustomPhotoUrl('');
  }, [payload?.id, payload?.title]);

  // Resolve and CORS-load the original article photo (with og:image lookup fallback)
  useEffect(() => {
    if (!payload || !showPhoto) {
      setLoadedImg(null);
      return;
    }
    let active = true;
    const candidate = customPhotoUrl || payload.imageUrl || '';

    async function load() {
      let img = candidate ? await loadSocialCardImage(candidate) : null;
      if (!img && !customPhotoUrl && payload.articleUrl && canLookupOgImage(payload.articleUrl)) {
        const ogUrl = await fetchOriginalArticleImage(payload.articleUrl);
        if (ogUrl && active) {
          img = await loadSocialCardImage(ogUrl);
        }
      }
      if (active) setLoadedImg(img);
    }

    load();
    return () => { active = false; };
  }, [payload, showPhoto, customPhotoUrl]);

  useEffect(() => {
    if (!payload || !canvasRef.current) return;
    renderSocialCardPng(canvasRef.current, payload, format, theme, showPhoto ? loadedImg : null);
  }, [payload, format, theme, showPhoto, loadedImg]);

  const handleUploadPhoto = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCustomPhotoUrl(reader.result);
        setShowPhoto(true);
        setStatusMsg('Custom photo loaded into card!');
        setTimeout(() => setStatusMsg(''), 2000);
      }
    };
    reader.readAsDataURL(file);
  };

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
    }, 2400);
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(currentText);
      flashCopied('text', 'Caption copied — paste directly onto social media!');
    } catch {
      setStatusMsg('Copy blocked by browser — select text and press Ctrl+C.');
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(generated.link);
      flashCopied('link', 'Article link copied!');
    } catch {
      setStatusMsg('Copy blocked by browser — copy the link below manually.');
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
      const safeName = String(payload.category || 'nepal-story').replace(/[^a-z0-9-]/gi, '-').toLowerCase();
      a.download = `nepal-civic-intelligence-${safeName}-${format}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      flashCopied('dl', 'PNG graphic downloaded — ready to upload!');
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
        flashCopied('img', 'Image copied — paste straight into Facebook, X, or LinkedIn!');
      } catch {
        handleDownloadPng();
      }
    }, 'image/png');
  };

  return (
    <section className="sk-panel no-print" id="social-upload-kit" aria-label={title}>
      <div className="sk-head">
        <div>
          <h3 className="sk-title">📣 {title}</h3>
          <p className="sk-sub">{subtitle}</p>
        </div>
        <button type="button" className="btn" onClick={handleCopyLink}>
          {copiedKey === 'link' ? '✓ Link Copied' : '🔗 Copy Reader Link'}
        </button>
      </div>

      <div className="social-modal-grid sk-grid">
        {/* Left: Always-Visible Live Graphic */}
        <div className="social-preview-col">
          <div className={`social-canvas-wrap fmt-${format}`}>
            <canvas ref={canvasRef} className="social-canvas" />
          </div>

          <div className="social-controls-row">
            <div className="social-chip-group">
              {Object.keys(SOCIAL_FORMATS).map((key) => (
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
            <button
              type="button"
              className={`chip ${showPhoto ? 'on' : ''}`}
              onClick={() => setShowPhoto((v) => !v)}
            >
              {showPhoto ? '🖼 Photo On' : '🖼 Photo Off'}
            </button>
            <button
              type="button"
              className="chip"
              onClick={() => fileInputRef.current?.click()}
            >
              ⬆ Upload Photo
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handleUploadPhoto}
            />
          </div>

          <div className="social-btn-row">
            <button type="button" className="btn btn-primary" onClick={handleDownloadPng}>
              {copiedKey === 'dl' ? '✓ Downloaded' : '⬇ Download PNG'}
            </button>
            <button type="button" className="btn" onClick={handleCopyImage}>
              {copiedKey === 'img' ? '✓ Image Copied' : '📋 Copy Image'}
            </button>
          </div>
        </div>

        {/* Right: Platform-Ready Captions */}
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
            rows={9}
            aria-label={`${platform} upload caption`}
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
            {copiedKey === 'text' ? '✓ Caption Copied!' : `📋 Copy ${PLATFORMS.find((p) => p.id === platform)?.label} Post`}
          </button>

          <div className="social-link-box">
            <span className="social-link-lbl">Visitors clicking this link open your original article:</span>
            <a href={generated.link} target="_blank" rel="noopener noreferrer">
              {generated.link}
            </a>
          </div>

          {statusMsg && <div className="social-status-msg">{statusMsg}</div>}
        </div>
      </div>
    </section>
  );
}
