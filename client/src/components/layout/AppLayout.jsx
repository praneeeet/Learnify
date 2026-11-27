import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import CommandPalette, { OPEN_PALETTE_EVENT } from '../CommandPalette';
import ErrorBoundary from '../ErrorBoundary';
import { PageLoader } from '../ui';
import { useAuth } from '../../context/AuthContext';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Slide-in navigation drawer for < lg screens: traps focus, closes on Escape / backdrop / navigation. */
function MobileDrawer({ open, onClose, returnFocusRef }) {
  const panelRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusFirst = setTimeout(() => panelRef.current?.querySelector('a[aria-current="page"], a[href]')?.focus(), 0);
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const els = [...panelRef.current.querySelectorAll(FOCUSABLE)];
      if (!els.length) return;
      const first = els[0];
      const last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    const returnTo = returnFocusRef.current;
    return () => {
      clearTimeout(focusFirst);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      returnTo?.focus?.();
    };
  }, [open, onClose, returnFocusRef]);

  if (!open) return null;
  return (
    <div className="lg:hidden fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Navigation">
      <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm animate-fade-in" onClick={onClose} aria-hidden />
      <div ref={panelRef} className="absolute inset-y-0 left-0 flex animate-slide-in-left">
        <Sidebar id="mobile-nav" onNavigate={onClose} onClose={onClose} className="h-full max-w-[85vw] shadow-2xl" />
      </div>
    </div>
  );
}

export default function AppLayout() {
  const location = useLocation();
  const { user, refreshUser } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const menuButtonRef = useRef(null);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const closePalette = useCallback(() => setPaletteOpen(false), []);

  // Close overlays on navigation
  useEffect(() => { setDrawerOpen(false); }, [location.pathname]);

  // Ctrl/Cmd+K anywhere toggles the command palette; openCommandPalette() opens it from code
  useEffect(() => {
    const onKey = e => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setDrawerOpen(false);
        setPaletteOpen(o => !o);
      }
    };
    const onOpen = () => { setDrawerOpen(false); setPaletteOpen(true); };
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_PALETTE_EVENT, onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_PALETTE_EVENT, onOpen);
    };
  }, []);

  // applyXp() only updates `user.xp`; re-fetch the profile shortly after so level progress and streak stay correct
  const syncedXp = useRef(user?.xp);
  useEffect(() => {
    if (user?.xp == null || user.xp === syncedXp.current) return undefined;
    const t = setTimeout(async () => {
      const u = await refreshUser();
      syncedXp.current = u?.xp ?? user.xp;
    }, 1500);
    return () => clearTimeout(t);
  }, [user?.xp, refreshUser]);

  return (
    <div className="min-h-screen bg-[#F4F6FB] dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <a href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[70] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-[#3555F5] focus:text-white focus:text-sm focus:font-semibold">
        Skip to content
      </a>

      <Sidebar className="hidden lg:flex fixed inset-y-0 left-0 z-40" />
      <MobileDrawer open={drawerOpen} onClose={closeDrawer} returnFocusRef={menuButtonRef} />

      <div className="lg:pl-64 flex flex-col min-h-screen">
        <Topbar onOpenMenu={() => setDrawerOpen(true)} onOpenSearch={() => setPaletteOpen(true)}
          menuOpen={drawerOpen} menuButtonRef={menuButtonRef} />
        <main id="main-content" tabIndex={-1} className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-12 outline-none">
          <ErrorBoundary resetKey={location.pathname}>
            <Suspense fallback={<PageLoader />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={closePalette} />
    </div>
  );
}
