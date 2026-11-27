// Small dismissible notice with an optional link (the shared toast only carries text).
import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, X } from 'lucide-react';

/** notice: {id, message, link?: {to, label}} | null */
export default function ActionNotice({ notice, onDismiss }) {
  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(onDismiss, 7000);
    return () => clearTimeout(t);
  }, [notice, onDismiss]);
  if (!notice) return null;
  return (
    <div role="status" aria-live="polite"
      className="fixed z-[90] bottom-20 sm:bottom-6 left-3 right-3 sm:left-auto sm:right-6 sm:max-w-sm flex items-start gap-2 px-4 py-3 rounded-2xl shadow-xl text-sm font-medium border bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-100 dark:border-emerald-800 animate-fade-in">
      <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />
      <span className="flex-1">
        {notice.message}
        {notice.link && (
          <> <Link to={notice.link.to} className="underline font-bold whitespace-nowrap">{notice.link.label}</Link></>
        )}
      </span>
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="opacity-60 hover:opacity-100"><X className="w-4 h-4" aria-hidden /></button>
    </div>
  );
}
