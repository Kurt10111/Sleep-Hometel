import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, setUnauthorizedHandler, tokenStore } from './api';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  const logout = useCallback(async () => {
    await tokenStore.clear();
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    (async () => {
      try {
        if (await tokenStore.get()) setUser((await api('/auth/me')).user);
      } catch {
        await tokenStore.clear();
      } finally {
        setReady(true);
      }
    })();
  }, [logout]);

  const login = useCallback(async (identifier, password, remember) => {
    const r = await api('/auth/login', { method: 'POST', body: { identifier, password, remember } });
    await tokenStore.set(r.token, remember);
    setUser(r.user);
  }, []);

  const value = useMemo(() => ({
    user,
    ready,
    login,
    logout,
    can: (...perms) => !!user && (user.permissions.includes('*') || perms.some((p) => user.permissions.includes(p))),
  }), [user, ready, login, logout]);

  return createElement(AuthCtx.Provider, { value }, children);
}

export const useAuth = () => useContext(AuthCtx);
