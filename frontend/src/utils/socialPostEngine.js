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

function trimToLength(str, max) {
  const s = String(str || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  return `${s.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

export function buildSocialCaptions(payload = {}) {
  const title = String(payload.title || 'Latest Nepal Civic Update').trim();
  const summary = String(payload.summary || '').replace(/\s+/g, ' ').trim();
  const bullets = Array.isArray(payload.bullets) ? payload.bullets.filter(Boolean).slice(0, 3) : [];
  const cat = payload.category || 'politics';
  const catTags = CAT_HASHTAGS[cat] || '#NepalUpdates';
  const tags = `#Nepal #NepalNews ${catTags}`;
  const link = buildDeepLink(payload);
  const sourceLine = payload.source ? `Source: ${payload.source}` : '';
  const locLine = payload.province ? ` | ${payload.province}` : '';

  // Facebook — engaging hook + crisp bullets + CTA link
  const fbParts = [
    `🚨 ${title}`,
    summary ? trimToLength(summary, 280) : '',
    bullets.length ? bullets.map((b) => `• ${trimToLength(b, 140)}`).join('\n') : '',
    sourceLine ? `📰 ${sourceLine}${locLine}` : '',
    `👉 Read full coverage on ${BRAND_NAME}:\n${link}`,
    tags,
  ].filter(Boolean);
  const facebook = fbParts.join('\n\n');

  // X / Twitter — strictly <= 280 characters
  const xSuffix = `\n\n${link}\n${tags}`;
  const maxTitleLen = Math.max(40, 280 - xSuffix.length - 4);
  const x = `${trimToLength(title, maxTitleLen)}${xSuffix}`.slice(0, 280);

  // LinkedIn — structured civic briefing tone
  const liParts = [
    title,
    summary ? trimToLength(summary, 320) : '',
    bullets.length ? `Key points:\n${bullets.map((b) => `→ ${trimToLength(b, 160)}`).join('\n')}` : '',
    `Full brief & cited sources on ${BRAND_NAME}: ${link}`,
    tags,
  ].filter(Boolean);
  const linkedin = liParts.join('\n\n');

  // WhatsApp / Viber / Telegram — bold readable quick share
  const waParts = [
    `*${title}*`,
    summary ? trimToLength(summary, 220) : '',
    bullets.length ? bullets.map((b) => `• ${trimToLength(b, 110)}`).join('\n') : '',
    `Read more: ${link}`,
    sourceLine ? `_${sourceLine}_` : '',
  ].filter(Boolean);
  const whatsapp = waParts.join('\n\n');

  return { facebook, x, linkedin, whatsapp, link };
}

function wrapCanvasText(ctx, text, maxWidth, maxLines) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ');
  const lines = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      if (lines.length === maxLines) break;
      current = word;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines && words.length > 0) {
    const lastIdx = maxLines - 1;
    let last = lines[lastIdx];
    while (ctx.measureText(`${last}…`).width > maxWidth && last.length > 5) {
      last = last.slice(0, -1);
    }
    if (text.length > lines.join(' ').length) lines[lastIdx] = `${last.trimEnd()}…`;
  }
  return lines;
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

/**
 * Loads an image safely for canvas export (anonymous CORS).
 * Local blob:/data: URLs always load untainted. Remote URLs that block
 * CORS fail gracefully without tainting the canvas so Download PNG works.
 */
export function loadSocialCardImage(url) {
  if (!url || typeof url !== 'string') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    if (!url.startsWith('data:') && !url.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    const timer = setTimeout(() => resolve(null), 5000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img.naturalWidth > 0 ? img : null);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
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

  // ── Photo Layout Geometry ────────────────────────────────────────
  const heroH = hasPhoto ? (isStory ? Math.round(height * 0.42) : Math.round(height * 0.44)) : 0;
  const widePhotoW = hasPhoto && isWide ? Math.round(width * 0.44) : 0;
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

  // Category pill
  const catText = String(payload.kind === 'newsroom' ? 'NEWSROOM BRIEF' : (payload.category || 'NEPAL NEWS')).toUpperCase();
  ctx.font = `800 ${isWide ? 16 : 19}px Inter, system-ui, sans-serif`;
  const pillW = ctx.measureText(catText).width + 30;
  const pillH = isWide ? 32 : 38;
  const pillX = isWide && hasPhoto ? pad : width - pad - pillW;
  const pillY = isWide && hasPhoto ? headerY + 20 : headerY - 28;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 999);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(catText, pillX + 15, pillY + pillH * 0.69);

  // 3. Headline
  const titleFontSize = isWide ? (hasPhoto ? 38 : 44) : isStory ? 56 : (hasPhoto ? 46 : 54);
  const titleLineH = titleFontSize * 1.18;
  ctx.font = `900 ${titleFontSize}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
  ctx.fillStyle = isDark ? '#ffffff' : '#0f172a';
  const maxTitleLines = isWide ? 3 : isStory ? 4 : 3;
  const titleLines = wrapCanvasText(ctx, payload.title || '', textAreaW, maxTitleLines);
  let y = hasPhoto
    ? (isWide ? pillY + pillH + 46 : heroH + (isStory ? 54 : 34))
    : (isWide ? 156 : isStory ? 290 : 210);

  for (const line of titleLines) {
    ctx.fillText(line, pad, y);
    y += titleLineH;
  }

  // Accent divider
  y += isWide ? 6 : 10;
  ctx.fillStyle = accent;
  ctx.fillRect(pad, y, 96, 5);
  y += isWide ? 30 : 38;

  // 4. Engaging Summary + Key Bullets (strictly bounded above footer)
  const bodyFontSize = isWide ? 20 : isStory ? 29 : (hasPhoto ? 24 : 28);
  const summaryText = String(payload.summary || '').replace(/\s+/g, ' ').trim();
  const bullets = Array.isArray(payload.bullets) ? payload.bullets.filter(Boolean).slice(0, isStory ? 3 : isWide ? 1 : 2) : [];
  const bottomLimit = height - footerH - (isWide ? 54 : 68);

  if (summaryText) {
    ctx.font = `500 ${bodyFontSize}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
    ctx.fillStyle = isDark ? '#cbd5e1' : '#334155';
    const maxSLines = isWide ? 3 : isStory ? 4 : (hasPhoto ? 3 : 4);
    const sLines = wrapCanvasText(ctx, summaryText, textAreaW, maxSLines);
    for (const sl of sLines) {
      if (y > bottomLimit) break;
      ctx.fillText(sl, pad, y);
      y += bodyFontSize * 1.38;
    }
    y += isWide ? 10 : 18;
  }

  if (bullets.length > 0 && !isWide && y < bottomLimit - 24) {
    const bFont = isStory ? 25 : 21;
    ctx.font = `600 ${bFont}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
    ctx.fillStyle = isDark ? '#94a3b8' : '#475569';
    for (const b of bullets) {
      const bLines = wrapCanvasText(ctx, `▸ ${b}`, textAreaW, 2);
      for (const bl of bLines) {
        if (y > bottomLimit) break;
        ctx.fillText(bl, pad, y);
        y += bFont * 1.34;
      }
      y += 8;
    }
  }

  // Source / location credit right above footer
  const metaText = [payload.source, payload.province, payload.timeAgo].filter(Boolean).join('  ·  ');
  if (metaText) {
    ctx.font = `600 ${isWide ? 17 : 21}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = isDark ? '#8b9ab0' : '#64748b';
    ctx.fillText(metaText, pad, height - footerH - 22);
  }

  // 5. Clean bottom bar with official link + CTA
  ctx.fillStyle = isDark ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.06)';
  ctx.fillRect(0, height - footerH, width, footerH);
  ctx.fillStyle = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.12)';
  ctx.fillRect(0, height - footerH, width, 2);

  const linkLabel = getSiteHost();
  ctx.font = `700 ${isWide ? 18 : 21}px Inter, system-ui, sans-serif`;
  ctx.fillStyle = isDark ? '#e2e8f0' : '#1e293b';
  ctx.fillText('Read full story →', pad, height - footerH / 2 + 7);

  ctx.font = `700 ${isWide ? 18 : 21}px "JetBrains Mono", Inter, monospace`;
  ctx.fillStyle = isDark ? '#60a5fa' : '#003893';
  const hostW = ctx.measureText(linkLabel).width;
  ctx.fillText(linkLabel, width - pad - hostW, height - footerH / 2 + 7);
}
