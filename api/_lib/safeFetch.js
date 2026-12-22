import dns from 'node:dns/promises';
import net from 'node:net';

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIpv6(rawIp) {
  const ip = rawIp.toLowerCase().replace(/^\[|\]$/g, '');
  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // unique local fc00::/7
  if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) return true; // link-local fe80::/10
  if (ip.startsWith('::ffff:')) {
    const v4 = ip.slice(7);
    if (net.isIPv4(v4)) return isPrivateIpv4(v4);
  }
  return false;
}

export function isBlockedIp(ip) {
  const cleaned = String(ip || '').replace(/^\[|\]$/g, '');
  const version = net.isIP(cleaned);
  if (version === 4) return isPrivateIpv4(cleaned);
  if (version === 6) return isPrivateIpv6(cleaned);
  return true;
}

export async function assertSafePublicUrl(urlStr) {
  let parsed;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new Error('Invalid URL');
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new Error('Forbidden protocol');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    throw new Error('Access to private network denied');
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) throw new Error('Access to private network denied');
    return parsed;
  }

  let records = [];
  try {
    records = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new Error('DNS resolution failed');
  }

  if (!records.length || records.some((r) => isBlockedIp(r.address))) {
    throw new Error('Access to private network denied');
  }

  return parsed;
}

export async function safeFetch(urlStr, options = {}, { maxRedirects = 3, maxBytes = 2 * 1024 * 1024 } = {}) {
  let currentUrl = urlStr;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    await assertSafePublicUrl(currentUrl);
    const res = await fetch(currentUrl, {
      ...options,
      redirect: 'manual',
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel().catch(() => {});
      if (!location || hop === maxRedirects) {
        throw new Error('Too many or invalid redirects');
      }
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }

    const cl = parseInt(res.headers.get('content-length') || '0', 10);
    if (cl > maxBytes) {
      await res.body?.cancel().catch(() => {});
      throw new Error('Response too large');
    }

    return res;
  }

  throw new Error('Redirect limit exceeded');
}
