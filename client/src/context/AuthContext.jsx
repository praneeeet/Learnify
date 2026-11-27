import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { me as meApi, getToken, setToken, setUnauthorizedHandler } from '../services/api';
import { useToast } from '../components/Toast';

const AuthContext = createContext(null);

// Same curve as server/services/xpService.js: level n needs 100·n·(n+1)/2 total XP
function levelFor(xp) {
  let level = 1;
  while ((100 * level * (level + 1)) / 2 <= xp) level++;
  const prev = (100 * (level - 1) * level) / 2;
  const next = (100 * level * (level + 1)) / 2;
  return { level, levelXp: xp - prev, levelSpan: next - prev };
}

/**
 * useAuth() -> { user, loading, isAuthenticated, login(token, user), logout(), refreshUser(), setUser, applyXp(xp) }
 * applyXp accepts the `xp` object returned by the API ({ awarded, total }) and shows a toast when XP was awarded.
 */
export function AuthProvider({ children }) {
  const toast = useToast();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(Boolean(getToken()));

  const logout = useCallback(() => {
    setToken('');
    setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    if (!getToken()) { setUser(null); setLoading(false); return null; }
    try {
      const { user: u } = await meApi.get();
      setUser(u);
      return u;
    } catch {
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setToken('');
      setUser(null);
    });
    refreshUser();
  }, [refreshUser]);

  const login = useCallback((token, u) => {
    setToken(token);
    setUser(u);
    setLoading(false);
  }, []);

  const applyXp = useCallback(xp => {
    if (!xp) return;
    if (xp.awarded > 0) toast.info(`+${xp.awarded} XP`);
    if (typeof xp.total === 'number') setUser(u => (u ? { ...u, xp: xp.total, ...levelFor(xp.total) } : u));
  }, [toast]);

  const value = useMemo(() => ({
    user, loading, isAuthenticated: Boolean(user), login, logout, refreshUser, setUser, applyXp,
  }), [user, loading, login, logout, refreshUser, applyXp]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
