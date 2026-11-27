import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { me as meApi } from '../services/api';
import { useAuth } from './AuthContext';
import { useToast } from '../components/Toast';

const ThemeContext = createContext(null);
const STORAGE_KEY = 'studyos_theme'; // also read by the inline script in index.html
const THEMES = ['system', 'light', 'dark'];
const DARK_QUERY = '(prefers-color-scheme: dark)';

const readStored = () => {
  try {
    const t = localStorage.getItem(STORAGE_KEY);
    return THEMES.includes(t) ? t : null;
  } catch { return null; }
};
const store = t => {
  try { localStorage.setItem(STORAGE_KEY, t); } catch { /* private mode */ }
};
const systemPrefersDark = () => typeof window !== 'undefined' && !!window.matchMedia?.(DARK_QUERY).matches;

/**
 * useTheme() -> { theme: 'system'|'light'|'dark', resolvedTheme: 'light'|'dark', setTheme(t) => Promise<boolean>, saving }
 * The account's `user.theme` wins once signed in; localStorage is the fallback (and keeps the login page in the same theme).
 */
export function ThemeProvider({ children }) {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [theme, setThemeState] = useState(() => readStored() || 'system');
  const [systemDark, setSystemDark] = useState(systemPrefersDark);
  const [saving, setSaving] = useState(false);
  const themeRef = useRef(theme);
  themeRef.current = theme;

  // Adopt the account preference when the user loads or changes it elsewhere
  useEffect(() => {
    if (user?.theme && THEMES.includes(user.theme)) {
      setThemeState(user.theme);
      store(user.theme);
    }
  }, [user?.theme]);

  useEffect(() => {
    const mq = window.matchMedia?.(DARK_QUERY);
    if (!mq) return undefined;
    const onChange = e => setSystemDark(e.matches);
    mq.addEventListener ? mq.addEventListener('change', onChange) : mq.addListener(onChange);
    return () => (mq.removeEventListener ? mq.removeEventListener('change', onChange) : mq.removeListener(onChange));
  }, []);

  const resolvedTheme = theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', resolvedTheme === 'dark');
    root.style.colorScheme = resolvedTheme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolvedTheme === 'dark' ? '#020617' : '#F4F6FB');
  }, [resolvedTheme]);

  const setTheme = useCallback(async next => {
    if (!THEMES.includes(next)) return false;
    const prev = themeRef.current;
    setThemeState(next);
    store(next);
    if (!user) return true;
    setSaving(true);
    try {
      const res = await meApi.update({ theme: next });
      if (res?.user) setUser(res.user);
      return true;
    } catch (err) {
      setThemeState(prev);
      store(prev);
      toast.error(err.message ? `Couldn't save theme: ${err.message}` : "Couldn't save theme");
      return false;
    } finally {
      setSaving(false);
    }
  }, [user, setUser, toast]);

  const value = useMemo(() => ({ theme, resolvedTheme, setTheme, saving, themes: THEMES }), [theme, resolvedTheme, setTheme, saving]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
