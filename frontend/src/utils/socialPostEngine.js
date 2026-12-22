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

export function renderSocialCardPng(canvas, payload = {}, formatKey = 'square', theme = 'dark') {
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
  const pad = isWide ? 60 : 72;
  const footerH = isStory ? 130 : isWide ? 82 : 96;
  const contentW = width - pad * 2;

  // 1. Background gradient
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
  glow.addColorStop(0, `${accent}33`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Top Nepal crimson + royal stripe
  const stripeGrad = ctx.createLinearGradient(0, 0, width, 0);
  stripeGrad.addColorStop(0, '#DC143C');
  stripeGrad.addColorStop(0.55, accent);
  stripeGrad.addColorStop(1, '#003893');
  ctx.fillStyle = stripeGrad;
  ctx.fillRect(0, 0, width, 12);

  // 2. Brand header — ONLY "Nepal Civic Intelligence" (per user preference)
  const headerY = isWide ? 64 : isStory ? 130 : 88;
  ctx.fillStyle = isDark ? '#e6edf3' : '#0f172a';
  ctx.font = `800 ${isWide ? 28 : 34}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
  ctx.fillText(BRAND_NAME, pad, headerY);

  // Category pill on top-right
  const catText = String(payload.kind === 'newsroom' ? 'NEWSROOM DISPATCH' : (payload.category || 'NEPAL NEWS')).toUpperCase();
  ctx.font = `800 ${isWide ? 18 : 22}px Inter, system-ui, sans-serif`;
  const pillW = ctx.measureText(catText).width + 36;
  const pillH = isWide ? 36 : 44;
  const pillX = width - pad - pillW;
  const pillY = headerY - pillH + 10;
  ctx.fillStyle = `${accent}26`;
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 999);
  ctx.fill();
  ctx.strokeStyle = `${accent}88`;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = isDark ? '#ffffff' : accent;
  ctx.fillText(catText, pillX + 18, pillY + pillH * 0.68);

  // 3. Headline
  const titleFontSize = isWide ? 48 : isStory ? 64 : 58;
  const titleLineH = titleFontSize * 1.2;
  ctx.font = `900 ${titleFontSize}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
  ctx.fillStyle = isDark ? '#ffffff' : '#0f172a';
  const titleLines = wrapCanvasText(ctx, payload.title || '', contentW, isWide ? 3 : isStory ? 5 : 4);
  let y = isWide ? 168 : isStory ? 340 : 250;
  for (const line of titleLines) {
    ctx.fillText(line, pad, y);
    y += titleLineH;
  }

  // Accent divider
  y += isWide ? 10 : 20;
  ctx.fillStyle = accent;
  ctx.fillRect(pad, y, 120, 6);
  y += isWide ? 40 : 56;

  // 4. Summary / bullets
  const bodyFontSize = isWide ? 24 : isStory ? 34 : 30;
  ctx.font = `500 ${bodyFontSize}px Inter, system-ui, "Noto Sans Devanagari", sans-serif`;
  ctx.fillStyle = isDark ? '#b8c4d4' : '#334155';

  const bullets = Array.isArray(payload.bullets) ? payload.bullets.filter(Boolean).slice(0, isWide ? 2 : 3) : [];
  if (bullets.length > 0 && !isWide) {
    for (const b of bullets) {
      const bLines = wrapCanvasText(ctx, `• ${b}`, contentW, 2);
      for (const bl of bLines) {
        if (y > height - footerH - 80) break;
        ctx.fillText(bl, pad, y);
        y += bodyFontSize * 1.38;
      }
      y += 14;
    }
  } else if (payload.summary) {
    const sLines = wrapCanvasText(ctx, payload.summary, contentW, isWide ? 3 : isStory ? 6 : 4);
    for (const sl of sLines) {
      if (y > height - footerH - 80) break;
      ctx.fillText(sl, pad, y);
      y += bodyFontSize * 1.4;
    }
  }

  // Source / location line above footer
  const metaText = [payload.source, payload.province, payload.timeAgo].filter(Boolean).join('  ·  ');
  if (metaText) {
    ctx.font = `600 ${isWide ? 20 : 24}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = isDark ? '#8b9ab0' : '#64748b';
    ctx.fillText(metaText, pad, height - footerH - 28);
  }

  // 5. Small dedicated bottom bar for the official website link
  ctx.fillStyle = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)';
  ctx.fillRect(0, height - footerH, width, footerH);
  ctx.fillStyle = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.12)';
  ctx.fillRect(0, height - footerH, width, 2);

  const linkLabel = getSiteHost();
  ctx.font = `600 ${isWide ? 20 : 22}px Inter, system-ui, sans-serif`;
  ctx.fillStyle = isDark ? '#94a3b8' : '#475569';
  ctx.fillText('Read full coverage:', pad, height - footerH / 2 + 7);

  ctx.font = `700 ${isWide ? 20 : 23}px "JetBrains Mono", Inter, monospace`;
  ctx.fillStyle = isDark ? '#60a5fa' : '#003893';
  const hostW = ctx.measureText(linkLabel).width;
  ctx.fillText(linkLabel, width - pad - hostW, height - footerH / 2 + 7);
}
