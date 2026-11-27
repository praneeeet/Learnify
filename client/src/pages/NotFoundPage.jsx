import React, { useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Compass, ArrowLeft, LayoutDashboard, Search } from 'lucide-react';
import { Card } from '../components/ui';
import { SHORTCUT_LABEL } from '../components/layout/Topbar';
import { openCommandPalette } from '../components/CommandPalette';

export default function NotFoundPage() {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    document.title = 'Page not found · Learnify';
    return () => { document.title = 'Learnify'; };
  }, []);

  return (
    <div className="py-10 sm:py-16 flex justify-center animate-fade-in">
      <Card className="w-full max-w-lg p-6 sm:p-10 text-center">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-[#EEF2FF] dark:bg-[#3555F5]/15 flex items-center justify-center">
          <Compass className="w-7 h-7 text-[#3555F5]" aria-hidden />
        </div>
        <p className="mt-5 text-xs font-bold uppercase tracking-widest text-[#3555F5]">404</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">This page doesn’t exist</h1>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          Nothing lives at <code className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-xs break-all">{location.pathname}</code>.
          It may have moved, or the link is mistyped.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
          <Link to="/dashboard"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-[#3555F5] hover:bg-[#2542D0] text-white shadow-sm">
            <LayoutDashboard className="w-4 h-4" aria-hidden /> Go to dashboard
          </Link>
          <button type="button" onClick={() => navigate(-1)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-100 dark:border-slate-700">
            <ArrowLeft className="w-4 h-4" aria-hidden /> Go back
          </button>
          <button type="button" onClick={openCommandPalette}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
            <Search className="w-4 h-4" aria-hidden /> Search <kbd className="text-[10px] text-slate-400">{SHORTCUT_LABEL}</kbd>
          </button>
        </div>
      </Card>
    </div>
  );
}
