// ═══════════════════════════════════════════════════════════════
// Shared Editor Session Helper (under api/_lib — zero extra function)
// Verifies HMAC-SHA256 signed HttpOnly cookies OR legacy API key
// headers against process.env.ADMIN_API_KEY / NCIG_API_KEY.
// ═══════════════════════════════════════════════════════════════

import crypto from 'crypto';

export const SESSION_COOKIE_NAME = 'ncig_editor_session';
export const SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours

export function getAdminSecret() {
  return String(process.env.ADMIN_API_KEY || process.env.NCIG_API_KEY || '').trim();
}

function sha256Digest(val) {
  return crypto.createHash('sha256').update(String(val || '')).digest();
}

export function timingSafeKeyEquals(candidate, expected) {
  if (!candidate || !expected) return false;
  return crypto.timingSafeEqual(sha256Digest(candidate), sha256Digest(expected));
}

function signPayload(payloadB64, secret) {
  return crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');
}

export function createSessionToken(secret, nowMs = Date.now()) {
  const payload = {
    role: 'editor',
    iat: Math.floor(nowMs / 1000),
    exp: Math.floor(nowMs / 1000) + SESSION_TTL_SECONDS,
    nonce: crypto.randomBytes(12).toString('base64url'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signPayload(payloadB64, secret);
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token, secret, nowMs = Date.now()) {
  if (!token || !secret || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, providedSig] = parts;
  if (!payloadB64 || !providedSig) return false;

  const expectedSig = signPayload(payloadB64, secret);
  if (!timingSafeKeyEquals(providedSig, expectedSig)) return false;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (parsed?.role !== 'editor') return false;
    const nowSec = Math.floor(nowMs / 1000);
    return Number.isFinite(parsed?.exp) && parsed.exp > nowSec;
  } catch {
    return false;
  }
}

export function parseCookieHeader(cookieHeader = '') {
  const map = {};
  for (const part of String(cookieHeader || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    const v = part.slice(eq + 1).trim();
    if (k) map[k] = decodeURIComponent(v);
  }
  return map;
}

export function isHttpsRequest(req) {
  const proto = String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase();
  if (proto === 'https') return true;
  if (process.env.NODE_ENV === 'production' && !String(req?.headers?.host || '').startsWith('localhost')) {
    return true;
  }
  return false;
}

export function buildSessionCookie(token, req) {
  const secure = isHttpsRequest(req) ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secure}`;
}

export function buildClearSessionCookie(req) {
  const secure = isHttpsRequest(req) ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export function isEditorAuthorized(req, { nowMs = Date.now() } = {}) {
  const secret = getAdminSecret();
  if (!secret) return false;

  // 1. Signed HttpOnly session cookie (used by #/editor browser workstation)
  const cookies = parseCookieHeader(req?.headers?.cookie || '');
  const token = cookies[SESSION_COOKIE_NAME];
  if (token && verifySessionToken(token, secret, nowMs)) {
    return true;
  }

  // 2. Legacy header auth (for CLI / automation scripts)
  const headerKey = req?.headers?.['x-api-key'];
  const authHeader = String(req?.headers?.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  return timingSafeKeyEquals(headerKey, secret) || timingSafeKeyEquals(bearer, secret);
}
