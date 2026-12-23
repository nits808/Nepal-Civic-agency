import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  SOCIAL_FORMATS,
  buildSocialCaptions,
  buildSharePreviewUrl,
  loadSocialCardImage,
  renderSocialCardPng,
  renderCarouselSlidePng,
} from '../utils/socialPostEngine.js';
import { fetchOriginalArticleImage, canLookupOgImage } from '../utils/ogImageClient.js';
import { fetchAiStorySummary } from '../utils/aiSummaryClient.js';
import { FALLBACK_IMAGES } from '../data.js';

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
  const [cardMode, setCardMode] = useState('single'); // 'single' | 'carousel'
  const [activeSlide, setActiveSlide] = useState(1);  // 1 | 2 | 3
  const [showPhoto, setShowPhoto] = useState(true);
  const [customPhotoUrl, setCustomPhotoUrl] = useState('');
  const [loadedImg, setLoadedImg] = useState(null);
  const [cardLang, setCardLang] = useState('en');
  const [aiPolish, setAiPolish] = useState(null);
  const [polishing, setPolishing] = useState(false);
  const [captions, setCaptions] = useState({});
  const [copiedKey, setCopiedKey] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const effectivePayload = useMemo(() => {
    if (!payload) return null;
    return {
      ...payload,
      lang: cardLang,
      summary: aiPolish?.summary || payload.summary,
      detailedSummary: aiPolish?.detailedSummary || aiPolish?.summary || payload.detailedSummary || payload.summary,
      stats: aiPolish?.stats?.length ? aiPolish.stats : (payload.stats || []),
      bullets: [],
      whyItMatters: aiPolish?.whyItMatters || payload.whyItMatters || '',
      whatsNext: aiPolish?.whatsNext || payload.whatsNext || '',
    };
  }, [payload, cardLang, aiPolish]);

  const generated = useMemo(
    () => (effectivePayload ? buildSocialCaptions(effectivePayload) : { facebook: '', x: '', linkedin: '', whatsapp: '', link: '' }),
    [effectivePayload]
  );

  useEffect(() => {
    if (!effectivePayload) return;
    setCaptions(generated);
    setCopiedKey('');
  }, [effectivePayload, generated]);

  // Reset overrides when switching stories & auto-run cached AI Polish seamlessly
  useEffect(() => {
    setCustomPhotoUrl('');
    setAiPolish(null);
    setStatusMsg('');
    if (!payload) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      fetchAiStorySummary({
        cacheId: `studio:${payload.id || payload.title?.slice(0, 48)}`,
        title: payload.title,
        url: payload.articleUrl || '',
        lang: cardLang,
        articles: [{
          title: payload.title,
          description: payload.detailedSummary || payload.summary || '',
          source: 'Nepal Civic Intelligence',
          date: '',
          url: payload.articleUrl || '',
        }],
      }).then((res) => {
        if (!cancelled && res && (res.summary || res.detailedSummary || res.stats?.length)) {
          setAiPolish(res);
        }
      });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [payload?.id, payload?.title]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleAiPolish = async (langOverride) => {
    if (!payload || polishing) return;
    const targetLang = langOverride || cardLang;
    setPolishing(true);
    setStatusMsg(targetLang === 'ne' ? 'Generating Nepali brief with AI…' : 'Polishing full article summary with AI…');
    try {
      const res = await fetchAiStorySummary({
        cacheId: `studio:${payload.id || payload.title?.slice(0, 48)}`,
        title: payload.title,
        url: payload.articleUrl || '',
        lang: targetLang,
        articles: [{
          title: payload.title,
          description: payload.summary || '',
          source: 'Nepal Civic Intelligence',
          date: '',
          url: payload.articleUrl || '',
        }],
      });
      if (res && (res.summary || res.keyPoints?.length)) {
        setAiPolish(res);
        setStatusMsg(res.provider === 'article-extract'
          ? 'Loaded clean full article text into card & captions!'
          : 'AI polished hook, summary & key points!');
      } else {
        setStatusMsg('Using current story text (AI key unavailable on server).');
      }
    } finally {
      setPolishing(false);
    }
  };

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
      // Guarantee the card ALWAYS has a crisp visual (never a plain empty card)
      if (!img && !customPhotoUrl) {
        const fallbackSvg = FALLBACK_IMAGES[payload.category] || '/images/default-fallback.svg';
        img = await loadSocialCardImage(fallbackSvg);
      }
      if (active) setLoadedImg(img);
    }

    load();
    return () => { active = false; };
  }, [payload, showPhoto, customPhotoUrl]);

  useEffect(() => {
    if (!effectivePayload || !canvasRef.current) return;
    if (cardMode === 'carousel') {
      renderCarouselSlidePng(canvasRef.current, effectivePayload, activeSlide, format, theme, showPhoto ? loadedImg : null);
    } else {
      renderSocialCardPng(canvasRef.current, effectivePayload, format, theme, showPhoto ? loadedImg : null);
    }
  }, [effectivePayload, cardMode, activeSlide, format, theme, showPhoto, loadedImg]);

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
      const shareUrl = buildSharePreviewUrl(effectivePayload || payload);
      await navigator.clipboard.writeText(shareUrl);
      flashCopied('link', 'OG preview link copied — shows photo & headline in FB/WhatsApp/X!');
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
      const suffix = cardMode === 'carousel' ? `-slide-${activeSlide}` : '';
      a.download = `nepal-civic-intelligence-${safeName}-${format}${suffix}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      flashCopied('dl', cardMode === 'carousel' ? `Slide ${activeSlide} downloaded!` : 'PNG graphic downloaded — ready to upload!');
    }, 'image/png');
  };

  const handleDownloadCarousel = async () => {
    if (!effectivePayload) return;
    const safeName = String(payload.category || 'nepal-story').replace(/[^a-z0-9-]/gi, '-').toLowerCase();
    const offscreen = document.createElement('canvas');
    for (const s of [1, 2, 3]) {
      renderCarouselSlidePng(offscreen, effectivePayload, s, format, theme, showPhoto ? loadedImg : null);
      await new Promise((resolve) => {
        offscreen.toBlob((blob) => {
          if (blob) {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `nepal-civic-intelligence-${safeName}-${format}-slide-${s}.png`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          }
          setTimeout(resolve, 180);
        }, 'image/png');
      });
    }
    flashCopied('dlAll', 'All 3 carousel slides downloaded!');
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
          {copiedKey === 'link' ? '✓ Preview Link Copied' : '🔗 Copy Share Preview Link'}
        </button>
      </div>

      <div className="social-modal-grid sk-grid">
        {/* Left: Always-Visible Live Graphic */}
        <div className="social-preview-col">
          <div className={`social-canvas-wrap fmt-${format}`}>
            <canvas ref={canvasRef} className="social-canvas" />
          </div>

          <div className="social-controls-row" style={{ marginBottom: 6 }}>
            <div className="social-chip-group">
              <button
                type="button"
                className={`chip ${cardMode === 'single' ? 'on' : ''}`}
                onClick={() => setCardMode('single')}
              >
                Single Card
              </button>
              <button
                type="button"
                className={`chip ${cardMode === 'carousel' ? 'on' : ''}`}
                onClick={() => setCardMode('carousel')}
              >
                3-Slide Carousel
              </button>
            </div>
            {cardMode === 'carousel' && (
              <div className="social-chip-group">
                {[1, 2, 3].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`chip ${activeSlide === n ? 'on' : ''}`}
                    onClick={() => setActiveSlide(n)}
                  >
                    Slide {n}
                  </button>
                ))}
              </div>
            )}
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
            <button
              type="button"
              className={`chip ${cardLang === 'ne' ? 'on' : ''}`}
              onClick={() => {
                const next = cardLang === 'en' ? 'ne' : 'en';
                setCardLang(next);
                setAiPolish(null);
                handleAiPolish(next);
              }}
            >
              {cardLang === 'ne' ? '🌐 नेपाली' : '🌐 EN'}
            </button>
            <button
              type="button"
              className="chip on"
              onClick={() => handleAiPolish(cardLang)}
              disabled={polishing}
            >
              {polishing ? '⏳ Polishing…' : '✨ AI Polish'}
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
            {cardMode === 'carousel' ? (
              <button type="button" className="btn btn-primary" onClick={handleDownloadCarousel}>
                {copiedKey === 'dlAll' ? '✓ All 3 Downloaded' : '⬇ Download All 3 Slides'}
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={handleDownloadPng}>
                {copiedKey === 'dl' ? '✓ Downloaded' : '⬇ Download PNG'}
              </button>
            )}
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
