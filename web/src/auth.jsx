import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api, setUnauthorizedHandler, tokenStore } from './api';
import { Spinner } from './components/ui';

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!tokenStore.get());

  const logout = useCallback(() => {
    tokenStore.clear();
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!tokenStore.get()) return;
    api('/auth/me')
      .then((r) => setUser(r.user))
      .catch(logout)
      .finally(() => setLoading(false));
  }, [logout]);

  const login = useCallback(async (identifier, password, remember) => {
    const r = await api('/auth/login', { method: 'POST', body: { identifier, password, remember } });
    tokenStore.set(r.token, remember);
    setUser(r.user);
    return r.user;
  }, []);

  const value = useMemo(() => {
    const can = (...perms) => !!user && (user.permissions.includes('*') || perms.some((p) => user.permissions.includes(p)));
    return { user, loading, login, logout, can };
  }, [user, loading, login, logout]);

  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => useContext(AuthCtx);

/** Route guard: requires login, and (optionally) any of the listed permissions. */
export function RequireAuth({ perms, children }) {
  const { user, loading, can } = useAuth();
  const location = useLocation();
  if (loading) return <div className="center"><Spinner /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (perms && !can(...perms)) {
    return (
      <div className="empty">
        <h2>Access restricted</h2>
        <p className="muted" style={{ marginTop: 6 }}>Your role ({user.role_label}) does not include this area.</p>
      </div>
    );
  }
  return children;
}
