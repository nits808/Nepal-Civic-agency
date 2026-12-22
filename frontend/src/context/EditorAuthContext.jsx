import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { API_BASE_URL } from '../config.js';

const EditorAuthContext = createContext({
  isEditor: false,
  checking: true,
  authConfigured: false,
  login: async () => ({ ok: false, error: 'Not initialized' }),
  logout: async () => {},
  refreshSession: async () => {},
});

export function EditorAuthProvider({ children }) {
  const [isEditor, setIsEditor] = useState(false);
  const [checking, setChecking] = useState(true);
  const [authConfigured, setAuthConfigured] = useState(false);

  const refreshSession = useCallback(async () => {
    try {
      const r = await fetch(`${API_BASE_URL}/api/editor-auth`, {
        method: 'GET',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      const ct = r.headers.get('content-type') || '';
      if (!r.ok || !ct.includes('application/json')) {
        setIsEditor(false);
        setAuthConfigured(false);
        return;
      }
      const data = await r.json();
      setIsEditor(Boolean(data?.authenticated));
      setAuthConfigured(Boolean(data?.configured));
    } catch {
      setIsEditor(false);
      setAuthConfigured(false);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const login = useCallback(async (key) => {
    const cleanKey = String(key || '').trim();
    if (!cleanKey) {
      return { ok: false, error: 'Please enter your editor access key.' };
    }
    try {
      const r = await fetch(`${API_BASE_URL}/api/editor-auth`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ key: cleanKey }),
      });
      const ct = r.headers.get('content-type') || '';
      if (!ct.includes('application/json')) {
        return {
          ok: false,
          error: 'Auth endpoint unavailable on this server (run via Vercel or vercel dev with ADMIN_API_KEY set).',
        };
      }
      const data = await r.json();
      if (!r.ok || !data?.ok) {
        if (typeof data?.configured === 'boolean') setAuthConfigured(data.configured);
        return { ok: false, error: data?.error || 'Sign-in failed.' };
      }
      setIsEditor(true);
      setAuthConfigured(true);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Unable to reach /api/editor-auth.' };
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await fetch(`${API_BASE_URL}/api/editor-auth`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
    } catch {
      // Clear local state regardless
    } finally {
      setIsEditor(false);
    }
  }, []);

  return (
    <EditorAuthContext.Provider value={{ isEditor, checking, authConfigured, login, logout, refreshSession }}>
      {children}
    </EditorAuthContext.Provider>
  );
}

export function useEditorAuth() {
  return useContext(EditorAuthContext);
}
