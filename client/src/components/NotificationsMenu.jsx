import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, CalendarClock, Layers, AlertTriangle, ListChecks, Info, Loader2, Check } from 'lucide-react';
import { notifications as notificationsApi } from '../services/api';
import { useToast } from './Toast';
import { useDismiss } from './layout/useDismiss';
import { cx, timeAgo } from './ui';

const POLL_MS = 2 * 60 * 1000;

const KIND_ICON = {
  cards_due: Layers,
  flashcards: Layers,
  plan: ListChecks,
  today: ListChecks,
  exam: CalendarClock,
  material_failed: AlertTriangle,
  failed: AlertTriangle,
};
function iconFor(kind = '') {
  if (KIND_ICON[kind]) return KIND_ICON[kind];
  const k = kind.toLowerCase();
  if (k.includes('card')) return Layers;
  if (k.includes('exam')) return CalendarClock;
  if (k.includes('fail') || k.includes('error')) return AlertTriangle;
  if (k.includes('plan') || k.includes('task')) return ListChecks;
  return Info;
}

/** Bell with unread badge. Polls GET /notifications every 2 minutes while the tab is visible. */
export default function NotificationsMenu() {
  const navigate = useNavigate();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [markingAll, setMarkingAll] = useState(false);
  const wrapRef = useRef(null);
  const triggerRef = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, [wrapRef], triggerRef);

  const load = useCallback(async () => {
    try {
      const res = await notificationsApi.list();
      const list = res?.notifications || [];
      setItems(list);
      setUnread(typeof res?.unread === 'number' ? res.unread : list.filter(n => !n.readAt).length);
      setError(null);
    } catch (err) {
      setError(err); // polling failures stay quiet; shown inside the panel
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(() => { if (!document.hidden) load(); }, POLL_MS);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
  }, [load]);

  const toggle = () => {
    if (!open) load();
    setOpen(!open);
  };

  const markRead = async n => {
    if (n.readAt) return true;
    const stamp = new Date().toISOString();
    setItems(list => list.map(x => (x.id === n.id ? { ...x, readAt: stamp } : x)));
    setUnread(u => Math.max(0, u - 1));
    try {
      await notificationsApi.read(n.id);
      return true;
    } catch (err) {
      setItems(list => list.map(x => (x.id === n.id ? { ...x, readAt: null } : x)));
      setUnread(u => u + 1);
      toast.error(err);
      return false;
    }
  };

  const openItem = async n => {
    markRead(n);
    if (!n.link) return;
    setOpen(false);
    if (/^https?:\/\//i.test(n.link)) window.open(n.link, '_blank', 'noopener,noreferrer');
    else navigate(n.link);
  };

  const markAll = async () => {
    setMarkingAll(true);
    try {
      await notificationsApi.readAll();
      const stamp = new Date().toISOString();
      setItems(list => list.map(x => (x.readAt ? x : { ...x, readAt: stamp })));
      setUnread(0);
    } catch (err) {
      toast.error(err);
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <div ref={wrapRef} className="relative">
      <button ref={triggerRef} type="button" onClick={toggle} aria-haspopup="dialog" aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} title="Notifications"
        className="relative w-9 h-9 rounded-full flex items-center justify-center bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white shadow-sm">
        <Bell className="w-4 h-4" aria-hidden />
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-[#F4F6FB] dark:ring-slate-950" aria-hidden>
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div role="dialog" aria-label="Notifications"
          className="fixed left-3 right-3 top-16 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 z-50 bg-white dark:bg-slate-900 rounded-3xl shadow-xl border border-slate-100 dark:border-slate-800 overflow-hidden animate-pop-in">
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-100 dark:border-slate-800">
            <p className="text-sm font-bold text-slate-900 dark:text-white">Notifications</p>
            <button type="button" onClick={markAll} disabled={!unread || markingAll}
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-semibold text-[#3555F5] hover:bg-[#EEF2FF] dark:hover:bg-[#3555F5]/15 disabled:text-slate-300 dark:disabled:text-slate-600 disabled:hover:bg-transparent disabled:cursor-not-allowed">
              {markingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <CheckCheck className="w-3.5 h-3.5" aria-hidden />}
              Mark all read
            </button>
          </div>

          <div className="max-h-[60vh] overflow-y-auto">
            {loading && !items.length ? (
              <div className="py-10 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-[#3555F5]" aria-label="Loading notifications" /></div>
            ) : error && !items.length ? (
              <div className="p-4 text-sm text-rose-700 dark:text-rose-300 flex items-start gap-2" role="alert">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />
                <span className="flex-1">{error.message || 'Could not load notifications.'}</span>
                <button type="button" onClick={() => { setLoading(true); load(); }} className="text-xs font-semibold underline">Retry</button>
              </div>
            ) : !items.length ? (
              <div className="py-10 px-6 text-center">
                <Bell className="w-6 h-6 mx-auto text-slate-300 dark:text-slate-600" aria-hidden />
                <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">You're all caught up</p>
                <p className="text-xs text-slate-400 mt-1">Reminders about due cards, today's plan and upcoming exams appear here.</p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map(n => {
                  const Icon = iconFor(n.kind);
                  const isUnread = !n.readAt;
                  return (
                    <li key={n.id} className={cx('flex items-start gap-1 pr-2', isUnread && 'bg-[#F7F9FF] dark:bg-[#3555F5]/5')}>
                      <button type="button" onClick={() => openItem(n)}
                        className="flex-1 min-w-0 flex items-start gap-3 text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60">
                        <span className={cx('w-8 h-8 rounded-xl flex items-center justify-center shrink-0',
                          isUnread ? 'bg-[#EEF2FF] text-[#3555F5] dark:bg-[#3555F5]/15 dark:text-[#8EA2FF]' : 'bg-slate-100 text-slate-400 dark:bg-slate-800')}>
                          <Icon className="w-4 h-4" aria-hidden />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className={cx('block text-sm leading-snug', isUnread ? 'font-semibold text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300')}>
                            {n.title}
                          </span>
                          {n.body && <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">{n.body}</span>}
                          <span className="block text-[11px] text-slate-400 mt-1">{timeAgo(n.createdAt)}</span>
                        </span>
                        {isUnread && <span className="sr-only">Unread</span>}
                      </button>
                      {isUnread && (
                        <button type="button" onClick={() => markRead(n)} aria-label={`Mark “${n.title}” as read`} title="Mark as read"
                          className="mt-3 p-1.5 rounded-lg text-slate-400 hover:text-[#3555F5] hover:bg-[#EEF2FF] dark:hover:bg-[#3555F5]/15">
                          <Check className="w-3.5 h-3.5" aria-hidden />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
