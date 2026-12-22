// ═══════════════════════════════════════════════════════════════
// /api/editor-auth — Owner / Editor Session Endpoint
// GET    -> Check session status ({ authenticated, configured })
// POST   -> Verify editor key & issue signed HttpOnly cookie
// DELETE -> Clear session cookie (sign out)
// ═══════════════════════════════════════════════════════════════

import {
  getAdminSecret,
  timingSafeKeyEquals,
  createSessionToken,
  buildSessionCookie,
  buildClearSessionCookie,
  isEditorAuthorized,
} from './_lib/editorSession.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const secret = getAdminSecret();

  if (req.method === 'GET') {
    const authenticated = Boolean(secret) && isEditorAuthorized(req);
    return res.status(200).json({
      authenticated,
      configured: Boolean(secret),
    });
  }

  if (req.method === 'POST') {
    if (!secret) {
      return res.status(503).json({
        ok: false,
        configured: false,
        error: 'Editor authentication is not configured on the server. Set ADMIN_API_KEY in Vercel Environment Variables.',
      });
    }

    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body || '{}');
      } catch {
        return res.status(400).json({ ok: false, error: 'Invalid JSON body' });
      }
    }

    const candidate = String(body?.key || '').trim();
    if (!candidate || !timingSafeKeyEquals(candidate, secret)) {
      return res.status(401).json({
        ok: false,
        configured: true,
        error: 'Invalid editor access key.',
      });
    }

    const token = createSessionToken(secret);
    res.setHeader('Set-Cookie', buildSessionCookie(token, req));
    return res.status(200).json({
      ok: true,
      authenticated: true,
      configured: true,
    });
  }

  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', buildClearSessionCookie(req));
    return res.status(200).json({
      ok: true,
      authenticated: false,
    });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
