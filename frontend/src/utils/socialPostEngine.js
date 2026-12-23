// ═══════════════════════════════════════════════════════════════
// Social Post Studio Engine (pure ESM, zero dependencies)
// Generates platform-specific captions + branded Canvas PNG cards
// Brand name: "Nepal Civic Intelligence" (clean bottom link strip)
// ═══════════════════════════════════════════════════════════════

import { CAT_COLORS } from '../config/constants.js';

export const BRAND_NAME = 'Nepal Civic Intelligence';
export const DEFAULT_SITE_HOST = 'nepal-civic-agency.vercel.app';
export const DEFAULT_SITE_ORIGIN = `https://${DEFAULT_SITE_HOST}`;

export const SOCIAL_FORMATS = {
  square:    { width: 1080, height: 1080, label: 'Square 1:1 (FB / IG)' },
  landscape: { width: 1200, height: 630,  label: 'Link Card 1.91:1 (FB / X / LI)' },
  story:     { width: 1080, height: 1920, label: 'Story 9:16 (IG / Status)' },
};

const CAT_HASHTAGS = {
  disaster:       '#NepalDisaster #EmergencyAlert',
  health:         '#NepalHealth #PublicHealth',
  economy:        '#NepalEconomy #Finance',
  politics:       '#NepalPolitics #Governance',
  infrastructure: '#NepalInfrastructure #Development',
  sports:         '#NepalSports',
  tourism:        '#VisitNepal #Tourism',
  environment:    '#NepalEnvironment #Climate',
  law:            '#RuleOfLaw #NepalCourts',
  education:      '#NepalEducation',
  technology:     '#NepalTech #DigitalNepal',
  international:  '#GlobalNews #Nepal',
};

export function getSiteOrigin() {
  if (typeof window !== 'undefined' && window.location?.origin) {
    const host = window.location.hostname || '';
    if (host !== 'localhost' && host !== '127.0.0.1' && host !== '::1' && host !== '[::1]') {
      return window.location.origin;
    }
  }
  return DEFAULT_SITE_ORIGIN;
}

export function getSiteHost() {
  try {
    return new URL(getSiteOrigin()).host;
  } catch {
    return DEFAULT_SITE_HOST;
  }
}

export function buildDeepLink(payload = {}) {
  const origin = getSiteOrigin();
  if (payload.url && String(payload.url).startsWith('http') && String(payload.url).includes('#/')) {
    return payload.url;
  }
  switch (payload.kind) {
    case 'newsroom':
      return `${origin}/#/analytics?tab=newsroom${payload.lang ? `&lang=${encodeURIComponent(payload.lang)}` : ''}`;
    case 'case':
      return `${origin}/#/explorer?tab=cases${payload.id ? `&case=${encodeURIComponent(payload.id)}` : ''}`;
    case 'category':
      return `${origin}/#/dashboard`;
    case 'story':
    case 'article':
    default:
      return payload.id
        ? `${origin}/#/story?id=${encodeURIComponent(payload.id)}${payload.lang ? `&lang=${encodeURIComponent(payload.lang)}` : ''}`
        : `${origin}/#/analytics?tab=newsroom`;
  }
}

/**
 * Generates an Open Graph share-preview URL so Facebook, WhatsApp,
 * Telegram, and X display the story's real photo + headline automatically.
 */
export function buildSharePreviewUrl(payload = {}) {
  const origin = getSiteOrigin();
  if (payload.kind === 'story' || payload.kind === 'article' || (!payload.kind && payload.id)) {
    if (payload.id) {
      return `${origin}/api/rss?mode=share&id=${encodeURIComponent(payload.id)}${payload.lang ? `&lang=${encodeURIComponent(payload.lang)}` : ''}`;
    }
  }
  return buildDeepLink(payload);
}

/**
 * Generates a ready-to-paste Telegram / WhatsApp Channel Digest
 * combining top Nepal + top International stories.
 */
export function buildChannelDigestText(nepalList = [], intlList = [], { maxNepal = 4, maxIntl = 3 } = {}) {
  const origin = getSiteOrigin();
  const lines = [
    `🗞️ *${BRAND_NAME} — Daily Digest*`,
    `Clear, no-fluff news briefs.`,
    '',
  ];

  const topNepal = nepalList.slice(0, maxNepal);
  if (topNepal.length > 0) {
    lines.push('🇳🇵 *NEPAL*');
    topNepal.forEach((a, i) => {
      const link = a.id ? `${origin}/api/rss?mode=share&id=${encodeURIComponent(a.id)}` : origin;
      lines.push(`${i + 1}. ${String(a.title || '').trim()}`);
      lines.push(`   ${link}`);
    });
    lines.push('');
  }

  const topIntl = intlList.slice(0, maxIntl);
  if (topIntl.length > 0) {
    lines.push('🌍 *INTERNATIONAL*');
    topIntl.forEach((a, i) => {
      const link = a.id ? `${origin}/api/rss?mode=share&id=${encodeURIComponent(a.id)}` : origin;
      lines.push(`${i + 1}. ${String(a.title || '').trim()}`);
      lines.push(`   ${link}`);
    });
    lines.push('');
  }

  lines.push(`📲 Read full coverage: ${origin}`);
  lines.push(`#Nepal #NepalNews #NepalCivicIntelligence`);
  return lines.join('\n');
}

function trimToLength(str, max) {
  const s = String(str || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  return `${s.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

export function buildSocialCaptions(payload = {}) {
  const title = String(payload.title || 'Latest Nepal Civic Update').trim();
  const fullSummary = String(payload.detailedSummary || payload.summary || '').replace(/\r\n/g, '\n').trim();
  const shortSummary = String(payload.summary || fullSummary).replace(/\s+/g, ' ').trim();
  const whyItMatters = String(payload.whyItMatters || '').trim();
  const whatsNext = String(payload.whatsNext || '').trim();
  const stats = Array.isArray(payload.stats) ? payload.stats.filter((s) => s && s.value).slice(0, 3) : [];
  const statsLine = stats.length ? stats.map((s) => `• ${s.value}${s.label ? ` — ${s.label}` : ''}`).join('\n') : '';
  const cat = payload.category || 'politics';
  const catTags = CAT_HASHTAGS[cat] || '#NepalUpdates';
  const isNe = payload.lang === 'ne';
  const tags = isNe ? `#नेपाल #नेपालसमाचार #NepalCivicIntelligence` : `#Nepal #NepalNews ${catTags} #Explained`;
  const link = buildDeepLink(payload);

  // Facebook — headline + key stats + full clear summary + hook + follow CTA
  const fbParts = [
    `📌 ${title}`,
    statsLine,
    fullSummary ? trimToLength(fullSummary, 900) : '',
    whyItMatters ? `${isNe ? 'किन महत्त्वपूर्ण छ?' : 'Why it matters:'} ${trimToLength(whyItMatters, 200)}` : '',
    whatsNext ? `${isNe ? 'अब के हुन्छ?' : "What's next:"} ${trimToLength(whatsNext, 160)}` : '',
    isNe
      ? `👉 पूरा विवरण पढ्नुहोस्:\n${link}\n\nसजिलो र स्पष्ट समाचारका लागि ${BRAND_NAME} फलो गर्नुहोस् र यो पोस्ट सेभ गर्नुहोस्।`
      : `👉 Read full coverage:\n${link}\n\nFollow ${BRAND_NAME} for simple, no-fluff updates every day. Save this post for later.`,
    tags,
  ].filter(Boolean);
  const facebook = fbParts.join('\n\n');

  // X / Twitter — strictly <= 280 characters
  const xSuffix = `\n\n${link}\n${tags.split(' ').slice(0, 2).join(' ')}`;
  const maxTitleLen = Math.max(40, 280 - xSuffix.length - 4);
  const x = `${trimToLength(title, maxTitleLen)}${xSuffix}`.slice(0, 280);

  // LinkedIn — crisp narrative summary
  const liParts = [
    title,
    fullSummary ? trimToLength(fullSummary, 1000) : '',
    whyItMatters ? `${isNe ? 'प्रभाव:' : 'Why it matters:'} ${trimToLength(whyItMatters, 200)}` : '',
    isNe ? `पूरा विश्लेषण पढ्नुहोस्: ${link}` : `Read the full brief on ${BRAND_NAME}: ${link}`,
    tags,
  ].filter(Boolean);
  const linkedin = liParts.join('\n\n');

  // WhatsApp / Viber / Telegram — bold readable quick share
  const waParts = [
    `*${title}*`,
    shortSummary ? trimToLength(shortSummary, 420) : '',
    whyItMatters ? `_${isNe ? 'किन महत्त्वपूर्ण छ' : 'Why it matters'}: ${trimToLength(whyItMatters, 160)}_` : '',
    isNe ? `पूरा पढ्नुहोस्: ${link}` : `Read full story: ${link}`,
  ].filter(Boolean);
  const whatsapp = waParts.join('\n\n');

  return { facebook, x, linkedin, whatsapp, link };
}

function wrapCanvasText(ctx, text, maxWidth, maxLines) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const lines = [];
  let current = '';
  let truncated = false;

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length === maxLines) {
          truncated = true;
          current = '';
          break;
        }
        current = word;
      } else {
        // Single word wider than maxWidth: keep it whole if possible, or trim with ellipsis
        let w = word;
        while (w.length > 3 && ctx.measureText(`${w}…`).width > maxWidth) w = w.slice(0, -1);
        lines.push(`${w}…`);
        if (lines.length === maxLines) {
          truncated = i < words.length - 1;
          current = '';
          break;
        }
      }
    }
  }
  if (current && lines.length < maxLines) lines.push(current);

  // Trim strictly on WORD boundaries when truncated (never cut mid-word!)
  if (truncated && lines.length > 0) {
    const lastIdx = lines.length - 1;
    let lastWords = lines[lastIdx].split(' ').filter(Boolean);
    while (lastWords.length > 1 && ctx.measureText(`${lastWords.join(' ')}…`).width > maxWidth) {
      lastWords.pop();
    }
    lines[lastIdx] = `${lastWords.join(' ').replace(/[,;:\-–—]+$/, '')}…`;
  }
  return lines;
}

/**
 * Draws a single line scaled down cleanly (never sliced mid-word) so it fits maxWidth.
 */
function fitSingleLineText(ctx, text, maxWidth, startSize, minSize, weight, family) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  let size = startSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(clean).width <= maxWidth) {
      return { text: clean, size };
    }
    size -= 1;
  }
  ctx.font = `${weight} ${minSize}px ${family}`;
  if (ctx.measureText(clean).width <= maxWidth) return { text: clean, size: minSize };
  const words = clean.split(' ').filter(Boolean);
  while (words.length > 1 && ctx.measureText(`${words.join(' ')}…`).width > maxWidth) {
    words.pop();
  }
  return { text: words.length > 0 ? `${words.join(' ')}…` : clean, size: minSize };
}

function drawImageCover(ctx, img, x, y, w, h) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = Math.max(w / iw, h / ih);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (iw - sw) / 2;
  const sy = (ih - sh) / 2;
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function loadSingleImage(src, { anonymous = false, timeoutMs = 6000 } = {}) {
  return new Promise((resolve) => {
    const img = new Image();
    if (anonymous && !src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    const timer = setTimeout(() => resolve(null), timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img.naturalWidth > 0 ? img : null);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

/**
 * Loads an image safely for canvas export with ZERO CORS taint errors.
 * External http(s) URLs go through our same-origin /api/rss?mode=img proxy
 * (because most Nepali news sites omit Access-Control-Allow-Origin headers).
 */
export async function loadSocialCardImage(url) {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  // Local data:, blob:, or same-origin /images/... assets always load untainted
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:') || trimmed.startsWith('/')) {
    return loadSingleImage(trimmed, { anonymous: false });
  }

  // Try same-origin SSRF-protected image proxy first so canvas PNG export ALWAYS succeeds
  if (/^https?:\/\//i.test(trimmed)) {
    const proxyUrl = `/api/rss?mode=img&url=${encodeURIComponent(trimmed)}`;
    const proxied = await loadSingleImage(proxyUrl, { anonymous: false, timeoutMs: 7000 });
    if (proxied) return proxied;
    // Direct CORS fallback just in case proxy isn't reachable in dev
    return loadSingleImage(trimmed, { anonymous: true, timeoutMs: 4000 });
  }

  return null;
}

export function renderSocialCardPng(canvas, payload = {}, formatKey = 'square', theme = 'dark', loadedImage = null) {
  if (!canvas) return;
  const fmt = SOCIAL_FORMATS[formatKey] || SOCIAL_FORMATS.square;
  const { width, height } = fmt;
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isDark = theme === 'dark';
  const isStory = formatKey === 'story';
  const isWide = formatKey === 'landscape';
  const accent = payload.accentColor || CAT_COLORS[payload.category] || '#DC143C';
  const hasPhoto = Boolean(loadedImage && (loadedImage.naturalWidth || loadedImage.width) > 0);
  const pad = isWide ? 52 : 64;
  const footerH = isStory ? 116 : isWide ? 76 : 86;

  // 1. Base background
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  if (isDark) {
    bgGrad.addColorStop(0, '#0b1220');
    bgGrad.addColorStop(0.55, '#111b2e');
    bgGrad.addColorStop(1, '#1a1025');
  } else {
    bgGrad.addColorStop(0, '#f8fafc');
    bgGrad.addColorStop(1, '#e8eef7');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle decorative glow
  const glow = ctx.createRadialGradient(width * 0.85, height * 0.15, 20, width * 0.85, height * 0.15, width * 0.55);
  glow.addColorStop(0, `${accent}30`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Subtle editorial micro-grid texture for designer depth
  ctx.save();
  ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.025)' : 'rgba(15,23,42,0.03)';
  ctx.lineWidth = 1;
  const gridStep = 48;
  for (let gx = 0; gx < width; gx += gridStep) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, height);
    ctx.stroke();
  }
  for (let gy = 0; gy < height; gy += gridStep) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(width, gy);
    ctx.stroke();
  }
  ctx.restore();

  // ── Dynamic Auto-Fill Layout Geometry ────────────────────────────
  const rawSummaryForSizing = String(payload.detailedSummary || payload.summary || '').replace(/\s+/g, ' ').trim();
  const isDense = rawSummaryForSizing.length > 360;
  const heroRatio = isStory ? (isDense ? 0.36 : 0.43) : (isDense ? 0.36 : 0.45);
  const heroH = hasPhoto ? Math.round(height * heroRatio) : 0;
  const widePhotoW = hasPhoto && isWide ? Math.round(width * 0.42) : 0;
  const textAreaW = isWide && hasPhoto ? (width - widePhotoW - pad * 1.6) : (width - pad * 2);

  if (hasPhoto && isWide) {
    // Split editorial layout: right side full-bleed photo
    const px = width - widePhotoW;
    ctx.save();
    ctx.beginPath();
    ctx.rect(px, 0, widePhotoW, height - footerH);
    ctx.clip();
    drawImageCover(ctx, loadedImage, px, 0, widePhotoW, height - footerH);
    const sideFade = ctx.createLinearGradient(px, 0, px + 110, 0);
    sideFade.addColorStop(0, isDark ? '#0f182a' : '#f1f5f9');
    sideFade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sideFade;
    ctx.fillRect(px, 0, 110, height - footerH);
    ctx.restore();
  } else if (hasPhoto) {
    // Top hero photo band with seamless bottom scrim
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, heroH);
    ctx.clip();
    drawImageCover(ctx, loadedImage, 0, 0, width, heroH);
    // Top subtle vignette for brand pill legibility
    const topScrim = ctx.createLinearGradient(0, 0, 0, 150);
    topScrim.addColorStop(0, 'rgba(5,10,20,0.72)');
    topScrim.addColorStop(1, 'rgba(5,10,20,0)');
    ctx.fillStyle = topScrim;
    ctx.fillRect(0, 0, width, 150);
    // Bottom blend into card body
    const botScrim = ctx.createLinearGradient(0, heroH - 180, 0, heroH);
    botScrim.addColorStop(0, 'rgba(0,0,0,0)');
    botScrim.addColorStop(1, isDark ? '#0f1829' : '#f1f5f9');
    ctx.fillStyle = botScrim;
    ctx.fillRect(0, heroH - 180, width, 180);
    ctx.restore();
  }

  // Top Nepal crimson + royal accent stripe
  const stripeGrad = ctx.createLinearGradient(0, 0, width, 0);
  stripeGrad.addColorStop(0, '#DC143C');
  stripeGrad.addColorStop(0.55, accent);
  stripeGrad.addColorStop(1, '#003893');
  ctx.fillStyle = stripeGrad;
  ctx.fillRect(0, 0, width, 10);

  // 2. Brand header — "Nepal Civic Intelligence"
  const headerY = isWide ? 54 : isStory ? 96 : 66;
  ctx.font = `800 ${isWide ? 24 : 28}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
  if (hasPhoto && !isWide) {
    // High-contrast frosted pill on top of photo
    const bw = ctx.measureText(BRAND_NAME).width + 32;
    ctx.fillStyle = 'rgba(10,16,28,0.68)';
    ctx.beginPath();
    ctx.roundRect(pad - 10, headerY - 30, bw, 42, 999);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(BRAND_NAME, pad + 6, headerY - 1);
  } else {
    ctx.fillStyle = isDark ? '#e6edf3' : '#0f172a';
    ctx.fillText(BRAND_NAME, pad, headerY);
  }

  // 3. Headline (auto-scaled so card always feels rich & balanced)
  const titleLen = String(payload.title || '').length;
  const titleFontSize = isWide
    ? (titleLen > 85 ? 31 : hasPhoto ? 36 : 42)
    : isStory
      ? (titleLen > 95 ? 46 : 54)
      : (titleLen > 95 ? 38 : hasPhoto ? 44 : 50);
  const titleLineH = titleFontSize * 1.18;
  ctx.font = `900 ${titleFontSize}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
  ctx.fillStyle = isDark ? '#ffffff' : '#0f172a';
  const maxTitleLines = isWide ? 3 : isStory ? 4 : 3;
  const titleLines = wrapCanvasText(ctx, payload.title || '', textAreaW, maxTitleLines);
  let y = hasPhoto
    ? (isWide ? headerY + 58 : heroH + (isStory ? 48 : 30))
    : (isWide ? 136 : isStory ? 240 : 184);

  for (const line of titleLines) {
    ctx.fillText(line, pad, y);
    y += titleLineH;
  }

  // Accent divider
  y += isWide ? 4 : 8;
  ctx.fillStyle = accent;
  ctx.fillRect(pad, y, 88, 5);
  y += isWide ? 22 : 28;

  // 3b. Optional Key Stat Tiles (auto-extracted concrete figures)
  const statTiles = Array.isArray(payload.stats)
    ? payload.stats.filter((s) => s && String(s.value || '').trim()).slice(0, isWide ? 2 : 3)
    : [];
  const whyText = String(payload.whyItMatters || '').trim();
  const whatsNextText = String(payload.whatsNext || '').trim();
  const calloutText = [
    whyText,
    whatsNextText ? `${payload.lang === 'ne' ? 'अब के हुन्छ: ' : "What's next: "}${whatsNextText}` : '',
  ].filter(Boolean).join('  •  ');
  const bottomLimit = height - footerH - (isWide ? 26 : 32);

  if (statTiles.length > 0 && y < bottomLimit - 160) {
    const gap = 14;
    const tileW = (textAreaW - gap * (statTiles.length - 1)) / statTiles.length;
    const tileH = isWide ? 64 : isStory ? 88 : 74;
    statTiles.forEach((st, idx) => {
      const tx = pad + idx * (tileW + gap);
      ctx.fillStyle = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)';
      ctx.beginPath();
      ctx.roundRect(tx, y, tileW, tileH, 12);
      ctx.fill();
      ctx.strokeStyle = isDark ? `${accent}55` : `${accent}44`;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const valFit = fitSingleLineText(ctx, st.value, tileW - 24, isWide ? 22 : isStory ? 28 : 24, 15, 900, 'Inter, system-ui, sans-serif');
      ctx.fillStyle = isDark ? '#ffffff' : '#0f172a';
      ctx.fillText(valFit.text, tx + 12, y + (isWide ? 28 : 34));

      const lblFit = fitSingleLineText(ctx, st.label || '', tileW - 24, isWide ? 13 : isStory ? 16 : 14, 11, 600, 'Inter, system-ui, "Noto Sans Devanagari", sans-serif');
      ctx.fillStyle = isDark ? '#94a3b8' : '#475569';
      ctx.fillText(lblFit.text, tx + 12, y + (isWide ? 49 : isStory ? 66 : 56));
    });
    y += tileH + (isWide ? 24 : 30);
  }

  // 4. Full, Clear Summary — auto-scales to fill space cleanly above anchored callout
  const summaryText = rawSummaryForSizing;
  const calloutFont = isWide ? 16 : isStory ? 22 : 19;
  const calloutLineH = isWide ? 22 : isStory ? 30 : 26;
  let calloutLines = [];
  let calloutBoxH = 0;
  if (calloutText) {
    ctx.font = `600 ${calloutFont}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
    calloutLines = wrapCanvasText(ctx, calloutText, textAreaW - 36, isWide ? 2 : 3);
    calloutBoxH = calloutLines.length * calloutLineH + 26;
  }
  const summaryBottom = calloutBoxH > 0 ? (bottomLimit - calloutBoxH - 18) : bottomLimit;
  const availH = Math.max(80, summaryBottom - y);

  if (summaryText) {
    const bodyFontSize = isWide
      ? (isDense ? 18 : 21)
      : isStory
        ? (isDense ? 28 : 33)
        : (isDense ? 22 : 26);
    const lineH = bodyFontSize * 1.42;
    const maxSLines = Math.max(2, Math.floor(availH / lineH));
    ctx.font = `500 ${bodyFontSize}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
    ctx.fillStyle = isDark ? '#dbe4f0' : '#1e293b';
    const sLines = wrapCanvasText(ctx, summaryText, textAreaW, maxSLines);
    for (const sl of sLines) {
      if (y > summaryBottom) break;
      ctx.fillText(sl, pad, y);
      y += lineH;
    }
  }

  // Anchored "WHY IT MATTERS" / "WHAT'S NEXT" bar — eliminates awkward empty bottom space!
  if (calloutLines.length > 0 && calloutBoxH > 0) {
    const boxY = bottomLimit - calloutBoxH;
    ctx.fillStyle = isDark ? `${accent}26` : `${accent}16`;
    ctx.beginPath();
    ctx.roundRect(pad, boxY, textAreaW, calloutBoxH, 12);
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.fillRect(pad, boxY, 7, calloutBoxH);
    ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
    ctx.font = `600 ${calloutFont}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
    let wy = boxY + 28;
    for (const wl of calloutLines) {
      ctx.fillText(wl, pad + 20, wy);
      wy += calloutLineH;
    }
  }

  // Clean original footer — NO competitor names, NO "6h ago" timestamp!
  ctx.fillStyle = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.06)';
  ctx.fillRect(0, height - footerH, width, footerH);
  ctx.fillStyle = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.12)';
  ctx.fillRect(0, height - footerH, width, 2);

  const isNe = payload.lang === 'ne';
  const ctaLeft = isNe ? 'दैनिक स्पष्ट समाचारका लागि फलो गर्नुहोस्' : 'Save & follow for clear daily briefs';
  const linkLabel = getSiteHost();
  ctx.font = `700 ${isWide ? 17 : 20}px "JetBrains Mono", Inter, monospace`;
  ctx.fillStyle = isDark ? '#60a5fa' : '#003893';
  const hostW = ctx.measureText(linkLabel).width;
  ctx.fillText(linkLabel, width - pad - hostW, height - footerH / 2 + 7);

  const ctaMaxW = Math.max(120, width - pad * 2 - hostW - 24);
  const ctaFit = fitSingleLineText(ctx, ctaLeft, ctaMaxW, isWide ? 17 : 20, 13, 700, 'Inter, system-ui, "Noto Sans Devanagari", sans-serif');
  ctx.fillStyle = isDark ? '#e2e8f0' : '#1e293b';
  ctx.fillText(ctaFit.text, pad, height - footerH / 2 + 7);
}

/**
 * Renders a 3-slide swipeable social media carousel pack:
 *   Slide 1: Big photo hero + bold headline + key stat + "Swipe →"
 *   Slide 2: Full clear narrative summary (easy mobile reading)
 *   Slide 3: Why It Matters + What's Next + Follow CTA
 */
export function renderCarouselSlidePng(canvas, payload = {}, slideIndex = 1, formatKey = 'square', theme = 'dark', loadedImage = null) {
  if (!canvas) return;
  const fmt = SOCIAL_FORMATS[formatKey] || SOCIAL_FORMATS.square;
  const { width, height } = fmt;
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isDark = theme === 'dark';
  const isStory = formatKey === 'story';
  const isWide = formatKey === 'landscape';
  const isNe = payload.lang === 'ne';
  const accent = payload.accentColor || CAT_COLORS[payload.category] || '#DC143C';
  const hasPhoto = Boolean(loadedImage && (loadedImage.naturalWidth || loadedImage.width) > 0);
  const pad = isWide ? 56 : 68;
  const footerH = isStory ? 116 : isWide ? 76 : 86;
  const contentW = width - pad * 2;

  // Base background + subtle grid texture
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  if (isDark) {
    bgGrad.addColorStop(0, '#0b1220');
    bgGrad.addColorStop(0.55, '#111b2e');
    bgGrad.addColorStop(1, '#1a1025');
  } else {
    bgGrad.addColorStop(0, '#f8fafc');
    bgGrad.addColorStop(1, '#e8eef7');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.025)' : 'rgba(15,23,42,0.03)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx < width; gx += 48) {
    ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, height); ctx.stroke();
  }
  for (let gy = 0; gy < height; gy += 48) {
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(width, gy); ctx.stroke();
  }
  ctx.restore();

  // Top Nepal accent bar
  const stripeGrad = ctx.createLinearGradient(0, 0, width, 0);
  stripeGrad.addColorStop(0, '#DC143C');
  stripeGrad.addColorStop(0.55, accent);
  stripeGrad.addColorStop(1, '#003893');
  ctx.fillStyle = stripeGrad;
  ctx.fillRect(0, 0, width, 10);

  const drawHeader = (overPhoto = false) => {
    const headerY = isWide ? 54 : isStory ? 96 : 66;
    ctx.font = `800 ${isWide ? 24 : 28}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
    if (overPhoto) {
      const bw = ctx.measureText(BRAND_NAME).width + 32;
      ctx.fillStyle = 'rgba(10,16,28,0.68)';
      ctx.beginPath();
      ctx.roundRect(pad - 10, headerY - 30, bw, 42, 999);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(BRAND_NAME, pad + 6, headerY - 1);
    } else {
      ctx.fillStyle = isDark ? '#e6edf3' : '#0f172a';
      ctx.fillText(BRAND_NAME, pad, headerY);
    }

    // Slide counter badge (1/3, 2/3, 3/3)
    const badge = `${slideIndex} / 3`;
    ctx.font = `800 ${isWide ? 16 : 20}px "JetBrains Mono", Inter, monospace`;
    const pw = ctx.measureText(badge).width + 28;
    const ph = isWide ? 32 : 38;
    const px = width - pad - pw;
    const py = headerY - 28;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.roundRect(px, py, pw, ph, 999);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(badge, px + 14, py + ph * 0.69);
    return headerY;
  };

  const drawFooter = (leftText) => {
    ctx.fillStyle = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.06)';
    ctx.fillRect(0, height - footerH, width, footerH);
    ctx.fillStyle = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.12)';
    ctx.fillRect(0, height - footerH, width, 2);

    const linkLabel = getSiteHost();
    ctx.font = `700 ${isWide ? 17 : 20}px "JetBrains Mono", Inter, monospace`;
    ctx.fillStyle = isDark ? '#60a5fa' : '#003893';
    const hostW = ctx.measureText(linkLabel).width;
    ctx.fillText(linkLabel, width - pad - hostW, height - footerH / 2 + 7);

    const ctaMaxW = Math.max(120, width - pad * 2 - hostW - 24);
    const ctaFit = fitSingleLineText(ctx, leftText, ctaMaxW, isWide ? 17 : 20, 13, 700, 'Inter, system-ui, "Noto Sans Devanagari", sans-serif');
    ctx.fillStyle = isDark ? '#e2e8f0' : '#1e293b';
    ctx.fillText(ctaFit.text, pad, height - footerH / 2 + 7);
  };

  // ── SLIDE 1: HOOK COVER (Rich & Full) ────────────────────────────
  if (slideIndex === 1) {
    const heroH = hasPhoto ? Math.round(height * (isWide ? 0.5 : 0.52)) : 0;
    if (hasPhoto) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, heroH);
      ctx.clip();
      drawImageCover(ctx, loadedImage, 0, 0, width, heroH);
      const topScrim = ctx.createLinearGradient(0, 0, 0, 150);
      topScrim.addColorStop(0, 'rgba(5,10,20,0.72)');
      topScrim.addColorStop(1, 'rgba(5,10,20,0)');
      ctx.fillStyle = topScrim;
      ctx.fillRect(0, 0, width, 150);
      const botScrim = ctx.createLinearGradient(0, heroH - 220, 0, heroH);
      botScrim.addColorStop(0, 'rgba(0,0,0,0)');
      botScrim.addColorStop(1, isDark ? '#0f1829' : '#f1f5f9');
      ctx.fillStyle = botScrim;
      ctx.fillRect(0, heroH - 220, width, 220);
      ctx.restore();
    }

    drawHeader(hasPhoto);

    const titleSize = isWide ? 40 : isStory ? 60 : 52;
    ctx.font = `900 ${titleSize}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
    ctx.fillStyle = isDark ? '#ffffff' : '#0f172a';
    const tLines = wrapCanvasText(ctx, payload.title || '', contentW, isWide ? 2 : 3);
    let y = hasPhoto ? heroH + (isWide ? 30 : 44) : (isWide ? 148 : 260);
    for (const line of tLines) {
      ctx.fillText(line, pad, y);
      y += titleSize * 1.18;
    }

    // Accent bar
    y += 8;
    ctx.fillStyle = accent;
    ctx.fillRect(pad, y, 96, 5);
    y += isWide ? 26 : 36;

    // 2-3 line curiosity hook summary so Slide 1 feels complete and engaging
    const hookSummary = String(payload.summary || payload.detailedSummary || '').replace(/\s+/g, ' ').trim();
    const firstStat = Array.isArray(payload.stats) ? payload.stats.find((s) => s && s.value) : null;
    const reserveStat = firstStat ? (isWide ? 56 : 74) : 0;
    if (hookSummary && y < height - footerH - reserveStat - 32) {
      const sSize = isWide ? 20 : isStory ? 30 : 25;
      ctx.font = `500 ${sSize}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
      ctx.fillStyle = isDark ? '#cbd5e1' : '#334155';
      const sLines = wrapCanvasText(ctx, hookSummary, contentW, isWide ? 2 : isStory ? 5 : 3);
      for (const sl of sLines) {
        if (y > height - footerH - reserveStat - 18) break;
        ctx.fillText(sl, pad, y);
        y += sSize * 1.38;
      }
    }

    // Anchored key stat pill right above footer
    if (firstStat) {
      const statH = isWide ? 44 : 56;
      const statY = height - footerH - statH - 22;
      const statStr = `${firstStat.value}${firstStat.label ? `  ·  ${firstStat.label}` : ''}`;
      const statFit = fitSingleLineText(ctx, statStr, contentW - 36, isWide ? 20 : 24, 15, 800, 'Inter, system-ui, "Noto Sans Devanagari", sans-serif');
      const sw = Math.min(contentW, ctx.measureText(statFit.text).width + 38);
      ctx.fillStyle = isDark ? `${accent}26` : `${accent}18`;
      ctx.beginPath();
      ctx.roundRect(pad, statY, sw, statH, 12);
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
      ctx.fillText(statFit.text, pad + 19, statY + (isWide ? 29 : 36));
    }

    drawFooter(isNe ? 'विवरणका लागि स्वाइप गर्नुहोस् →' : 'Swipe for full story →');
    return;
  }

  // ── SLIDE 2: FULL CLEAR SUMMARY (Magazine Layout) ────────────────
  if (slideIndex === 2) {
    // Subtle top photo strip so Slide 2 shares visual continuity with Slide 1
    const stripH = hasPhoto && !isWide ? Math.round(height * 0.19) : 0;
    if (stripH > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, stripH);
      ctx.clip();
      ctx.globalAlpha = isDark ? 0.42 : 0.32;
      drawImageCover(ctx, loadedImage, 0, 0, width, stripH);
      ctx.restore();
      const fade = ctx.createLinearGradient(0, 0, 0, stripH);
      fade.addColorStop(0, 'rgba(5,10,20,0.68)');
      fade.addColorStop(1, isDark ? '#0f1829' : '#f1f5f9');
      ctx.fillStyle = fade;
      ctx.fillRect(0, 0, width, stripH);
    }

    const headerY = drawHeader(stripH > 0);
    let y = (stripH > 0 ? stripH + 46 : headerY + (isWide ? 56 : 74));

    // Section kicker
    ctx.font = `800 ${isWide ? 19 : 22}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
    ctx.fillStyle = accent;
    ctx.fillText(isNe ? 'पूरा सारांश' : 'THE FULL STORY', pad, y);
    y += 16;
    ctx.fillStyle = accent;
    ctx.fillRect(pad, y, 92, 5);
    y += isWide ? 44 : 56;

    // Context headline echo (subtle, keeps Slide 2 grounded)
    const miniTitle = fitSingleLineText(ctx, payload.title || '', contentW, isWide ? 22 : 26, 17, 800, 'Inter, system-ui, "Noto Sans Devanagari", sans-serif');
    ctx.fillStyle = isDark ? '#f1f5f9' : '#0f172a';
    ctx.fillText(miniTitle.text, pad, y);
    y += isWide ? 34 : 44;

    const fullText = String(payload.detailedSummary || payload.summary || '').replace(/\s+/g, ' ').trim();
    const bottomSafe = height - footerH - 36;
    const availH = Math.max(120, bottomSafe - y);

    // Dynamically pick the largest comfortable font so Slide 2 fills nicely (never empty!)
    let bodySize = isWide ? 26 : isStory ? 40 : 34;
    const minBody = isWide ? 18 : 22;
    let lines = [];
    let lineH = bodySize * 1.46;
    while (bodySize >= minBody) {
      lineH = bodySize * 1.46;
      ctx.font = `500 ${bodySize}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
      const maxL = Math.max(3, Math.floor(availH / lineH));
      lines = wrapCanvasText(ctx, fullText, contentW, maxL);
      const joined = lines.join(' ');
      if (joined.length >= fullText.length - 4 || bodySize === minBody) break;
      bodySize -= 2;
    }

    // Soft glass editorial card behind body text so the slide feels structured and full
    const cardPad = isWide ? 22 : 28;
    const cardH = Math.min(availH, lines.length * lineH + cardPad * 2 - 8);
    ctx.fillStyle = isDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.035)';
    ctx.beginPath();
    ctx.roundRect(pad - 10, y - 28, contentW + 20, Math.max(cardH, 120), 16);
    ctx.fill();
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = `500 ${bodySize}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
    ctx.fillStyle = isDark ? '#e2e8f0' : '#1e293b';
    let ty = y + cardPad - 12;
    for (const ln of lines) {
      if (ty > bottomSafe) break;
      ctx.fillText(ln, pad + 8, ty);
      ty += lineH;
    }

    drawFooter(isNe ? 'यो किन महत्त्वपूर्ण छ? स्वाइप →' : 'Why it matters — swipe →');
    return;
  }

  // ── SLIDE 3: IMPACT, WHAT'S NEXT & FOLLOW CTA (Always Full) ──────
  const headerY = drawHeader(false);
  let y = headerY + (isWide ? 52 : 76);

  const summarySentences = String(payload.detailedSummary || payload.summary || '')
    .match(/[^.!?।]+[.!?।]+/g) || [];
  const whyText = String(payload.whyItMatters || summarySentences[0] || payload.summary || payload.title || '').trim();
  const nextText = String(
    payload.whatsNext || (summarySentences.length > 1 ? summarySentences[summarySentences.length - 1] : '')
  ).trim();
  const statTiles = Array.isArray(payload.stats)
    ? payload.stats.filter((s) => s && String(s.value || '').trim()).slice(0, 3)
    : [];

  // Follow CTA card anchored above footer (compute first so nothing ever overlaps it!)
  const ctaH = isWide ? 86 : 132;
  const ctaY = height - footerH - ctaH - (isWide ? 18 : 30);
  const contentLimit = ctaY - 26;

  // Big "WHY IT MATTERS" editorial block
  if (whyText && y < contentLimit - 40) {
    ctx.font = `800 ${isWide ? 18 : 22}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
    ctx.fillStyle = accent;
    ctx.fillText(isNe ? 'किन महत्त्वपूर्ण छ' : 'WHY IT MATTERS', pad, y);
    y += 14;
    ctx.fillStyle = accent;
    ctx.fillRect(pad, y, 88, 5);
    y += isWide ? 40 : 54;

    const wSize = isWide ? 26 : isStory ? 38 : 33;
    ctx.font = `700 ${wSize}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
    ctx.fillStyle = isDark ? '#ffffff' : '#0f172a';
    for (const ln of wrapCanvasText(ctx, whyText, contentW, isWide ? 3 : 5)) {
      if (y > contentLimit - 20) break;
      ctx.fillText(ln, pad, y);
      y += wSize * 1.38;
    }
    y += isWide ? 20 : 34;
  }

  // "WHAT'S NEXT" / "KEY CONTEXT" callout box
  if (nextText && y < contentLimit - 96) {
    const nSize = isWide ? 19 : isStory ? 29 : 24;
    ctx.font = `500 ${nSize}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
    const nLines = wrapCanvasText(ctx, nextText, contentW - 48, isWide ? 2 : 4);
    const boxH = nLines.length * (nSize * 1.38) + 68;
    if (y + boxH <= contentLimit) {
      ctx.fillStyle = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)';
      ctx.beginPath();
      ctx.roundRect(pad, y, contentW, boxH, 16);
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.fillRect(pad, y, 8, boxH);

      ctx.font = `800 ${isWide ? 15 : 18}px Inter, system-ui, sans-serif`;
      const boxLbl = payload.whatsNext
        ? (isNe ? 'अब के हुन्छ' : "WHAT'S NEXT")
        : (isNe ? 'मुख्य सन्दर्भ' : 'KEY CONTEXT');
      ctx.fillText(boxLbl, pad + 26, y + 34);

      ctx.font = `500 ${nSize}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
      ctx.fillStyle = isDark ? '#e2e8f0' : '#1e293b';
      let ny = y + 36 + nSize * 1.25;
      for (const ln of nLines) {
        ctx.fillText(ln, pad + 26, ny);
        ny += nSize * 1.38;
      }
      y += boxH + (isWide ? 18 : 28);
    }
  }

  // Stat tiles row anchored nicely above CTA
  if (statTiles.length > 0 && y + (isWide ? 72 : 94) <= contentLimit) {
    const gap = 14;
    const tileW = (contentW - gap * (statTiles.length - 1)) / statTiles.length;
    const tileH = isWide ? 72 : 94;
    const tileY = Math.max(y, contentLimit - tileH - 6);
    statTiles.forEach((st, idx) => {
      const tx = pad + idx * (tileW + gap);
      ctx.fillStyle = isDark ? `${accent}22` : `${accent}14`;
      ctx.beginPath();
      ctx.roundRect(tx, tileY, tileW, tileH, 14);
      ctx.fill();
      ctx.strokeStyle = `${accent}55`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      const valFit = fitSingleLineText(ctx, st.value, tileW - 24, isWide ? 22 : 26, 14, 900, 'Inter, system-ui, sans-serif');
      ctx.fillStyle = isDark ? '#ffffff' : '#0f172a';
      ctx.fillText(valFit.text, tx + 14, tileY + (isWide ? 32 : 40));
      const lblFit = fitSingleLineText(ctx, st.label || '', tileW - 24, isWide ? 13 : 15, 11, 600, 'Inter, system-ui, "Noto Sans Devanagari", sans-serif');
      ctx.fillStyle = isDark ? '#94a3b8' : '#475569';
      ctx.fillText(lblFit.text, tx + 14, tileY + (isWide ? 56 : 70));
    });
  }

  // Follow CTA card
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(pad, ctaY, contentW, ctaH, 16);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  const ctaHead = fitSingleLineText(
    ctx,
    isNe ? 'स्पष्ट दैनिक समाचारका लागि फलो गर्नुहोस्' : 'Follow Nepal Civic Intelligence',
    contentW - 56,
    isWide ? 24 : 32,
    18,
    900,
    'Inter, system-ui, "Noto Sans Devanagari", sans-serif'
  );
  ctx.fillText(ctaHead.text, pad + 28, ctaY + (isWide ? 38 : 56));
  const ctaSub = fitSingleLineText(
    ctx,
    isNe ? 'यो पोस्ट सेभ र शेयर गर्नुहोस् — जटिल समाचार सजिलो भाषामा।' : 'Save & share this post — complex news explained simply every day.',
    contentW - 56,
    isWide ? 16 : 22,
    13,
    600,
    'Inter, system-ui, "Noto Sans Devanagari", sans-serif'
  );
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fillText(ctaSub.text, pad + 28, ctaY + (isWide ? 66 : 96));

  drawFooter(isNe ? 'पूरा लेख पढ्नुहोस्' : 'Read full brief online');
}
