import React, { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Menu, Search, Trophy, Flame, Settings, LogOut, Sun, Moon, Monitor, Check } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import FocusTimer from '../FocusTimer';
import NotificationsMenu from '../NotificationsMenu';
import { Logo, useSignOut, levelInfo } from './Sidebar';
import { useDismiss, menuKeyDown } from './useDismiss';
import { cx } from '../ui';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');
export const SHORTCUT_LABEL = isMac ? '⌘K' : 'Ctrl K';

const THEME_OPTIONS = [
  { value: 'system', label: 'System', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
];

function ProfileMenu() {
  const { user } = useAuth();
  const { theme, setTheme } = useTheme();
  const signOut = useSignOut();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, [wrapRef], triggerRef);

  const openMenu = () => {
    setOpen(true);
    setTimeout(() => menuRef.current?.querySelector('[role="menuitem"]')?.focus(), 0);
  };

  const itemCls = 'w-full flex items-center gap-2.5 text-left px-3 py-2 rounded-xl text-sm transition-colors';

  return (
    <div ref={wrapRef} className="relative">
      <button ref={triggerRef} type="button" onClick={() => (open ? close() : openMenu())}
        onKeyDown={e => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); openMenu(); } }}
        aria-haspopup="menu" aria-expanded={open} aria-label={`Account menu for ${user?.name || 'you'}`}
        className="w-9 h-9 rounded-full bg-[#0E7569] text-white flex items-center justify-center font-bold text-xs shadow-sm hover:opacity-90 transition-opacity">
        {user?.avatarText || (user?.name || '?').slice(0, 1).toUpperCase()}
      </button>

      {open && (
        <div ref={menuRef} role="menu" aria-label="Account" onKeyDown={menuKeyDown}
          className="absolute right-0 top-full mt-2 w-64 z-50 bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-100 dark:border-slate-800 p-2 animate-pop-in">
          <div className="px-3 py-2 mb-1 border-b border-slate-100 dark:border-slate-800">
            <p className="font-bold text-sm text-slate-900 dark:text-white truncate">{user?.name}</p>
            <p className="text-xs text-slate-400 truncate">{user?.email}</p>
          </div>

          <Link to="/settings" role="menuitem" onClick={close}
            className={cx(itemCls, 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800')}>
            <Settings className="w-4 h-4 text-slate-400" aria-hidden /> Settings
          </Link>

          <div className="px-3 pt-2 pb-1 text-[11px] font-bold uppercase tracking-wide text-slate-400" id="theme-menu-label">Theme</div>
          <div role="group" aria-labelledby="theme-menu-label">
            {THEME_OPTIONS.map(opt => (
              <button key={opt.value} type="button" role="menuitemradio" aria-checked={theme === opt.value}
                onClick={() => setTheme(opt.value)}
                className={cx(itemCls, 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800')}>
                <opt.icon className="w-4 h-4 text-slate-400" aria-hidden />
                <span className="flex-1">{opt.label}</span>
                {theme === opt.value && <Check className="w-4 h-4 text-[#3555F5]" aria-hidden />}
              </button>
            ))}
          </div>

          <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
          <button type="button" role="menuitem" onClick={() => { close(); signOut(); }}
            className={cx(itemCls, 'text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-medium')}>
            <LogOut className="w-4 h-4" aria-hidden /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * Sticky top bar. On small screens it also carries the hamburger that opens the navigation drawer.
 * @param {{ onOpenMenu: () => void, onOpenSearch: () => void, menuOpen: boolean, menuButtonRef: React.Ref }} props
 */
export default function Topbar({ onOpenMenu, onOpenSearch, menuOpen, menuButtonRef }) {
  const { user } = useAuth();
  const lvl = levelInfo(user);
  const streak = user?.streakDays ?? 0;

  return (
    <header className="sticky top-0 z-30 bg-[#F4F6FB]/85 dark:bg-slate-950/85 backdrop-blur supports-[backdrop-filter]:bg-[#F4F6FB]/70 dark:supports-[backdrop-filter]:bg-slate-950/70 border-b border-transparent">
      <div className="h-16 flex items-center gap-2 sm:gap-3 px-3 sm:px-6 lg:px-8">
        <button ref={menuButtonRef} type="button" onClick={onOpenMenu} aria-label="Open navigation" aria-expanded={menuOpen}
          aria-controls="mobile-nav"
          className="lg:hidden p-2 -ml-1 rounded-xl text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800">
          <Menu className="w-5 h-5" aria-hidden />
        </button>
        <Link to="/dashboard" className="lg:hidden rounded-xl" aria-label="Learnify home">
          <Logo compact />
        </Link>

        {/* Search: icon on phones, pill on larger screens */}
        <button type="button" onClick={onOpenSearch} aria-label="Search" aria-keyshortcuts="Control+K Meta+K"
          className="sm:hidden ml-auto w-9 h-9 rounded-full flex items-center justify-center bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-slate-500 dark:text-slate-300 shadow-sm">
          <Search className="w-4 h-4" aria-hidden />
        </button>
        <button type="button" onClick={onOpenSearch} aria-keyshortcuts="Control+K Meta+K"
          className="hidden sm:flex items-center gap-2 w-56 md:w-72 lg:w-80 bg-white dark:bg-slate-900 text-slate-400 text-sm rounded-full pl-4 pr-2 py-2 shadow-sm border border-slate-100 dark:border-slate-800 hover:border-slate-200 dark:hover:border-slate-700 transition-colors">
          <Search className="w-4 h-4 shrink-0" aria-hidden />
          <span className="flex-1 text-left truncate">Search or ask…</span>
          <kbd className="text-[10px] font-semibold text-slate-400 border border-slate-200 dark:border-slate-700 rounded-md px-1.5 py-0.5">{SHORTCUT_LABEL}</kbd>
        </button>

        <div className="flex items-center gap-1.5 sm:gap-2 sm:ml-auto">
          <FocusTimer />

          <div className="hidden md:flex items-center gap-1.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-900 text-amber-900 dark:text-amber-200 rounded-full px-3 py-1.5 text-xs font-bold shadow-sm"
            title={`Level ${lvl.level} · ${lvl.toNext} XP to the next level`}>
            <Trophy className="w-3.5 h-3.5" aria-hidden />
            <span className="tabular-nums">{(user?.xp ?? 0).toLocaleString()} XP</span>
          </div>
          <div className={cx('hidden md:flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold shadow-sm border',
            streak > 0
              ? 'bg-orange-50 dark:bg-orange-950/40 border-orange-200/70 dark:border-orange-900 text-orange-700 dark:text-orange-300'
              : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-700 text-slate-400')}
            title={streak > 0 ? `${streak}-day study streak` : 'Study today to start a streak'}>
            <Flame className="w-3.5 h-3.5" aria-hidden />
            <span className="tabular-nums">{streak}</span>
            <span className="sr-only">day streak</span>
          </div>

          <NotificationsMenu />
          <ProfileMenu />
        </div>
      </div>
    </header>
  );
}
