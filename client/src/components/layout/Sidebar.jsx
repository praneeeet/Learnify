import React, { useCallback, useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, CalendarDays, FolderOpen, NotebookPen, Bot, Target, Crosshair, Network,
  FileStack, BarChart3, Settings, LogOut, Flame, X, Plus, BookOpen, Check,
} from 'lucide-react';
import { subjects as subjectsApi } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../Toast';
import { Modal, Field, Input, Button, cx } from '../ui';

export const NAV_ITEMS = [
  { name: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
  { name: 'Planner', path: '/planner', icon: CalendarDays },
  { name: 'Materials', path: '/materials', icon: FolderOpen },
  { name: 'Notes', path: '/notes', icon: NotebookPen },
  { name: 'AI Tutor', path: '/chat', icon: Bot },
  { name: 'Practice', path: '/practice', icon: Target },
  { name: 'Gaps', path: '/gaps', icon: Crosshair },
  { name: 'Knowledge Graph', path: '/graph', icon: Network },
  { name: 'Past Papers', path: '/past-papers', icon: FileStack },
  { name: 'Analytics', path: '/analytics', icon: BarChart3 },
  { name: 'Settings', path: '/settings', icon: Settings },
];

export function Logo({ compact = false }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className="w-9 h-9 rounded-xl bg-[#3555F5] flex items-center justify-center text-white font-bold text-lg shadow-sm shrink-0" aria-hidden>
        L
      </span>
      {!compact && <span className="font-bold text-xl text-slate-900 dark:text-white tracking-tight">Learnify</span>}
    </span>
  );
}

/** Level progress from the server's level fields ({ level, levelXp, levelSpan }). */
export function levelInfo(user) {
  const level = user?.level ?? 1;
  const span = Math.max(1, user?.levelSpan ?? 100);
  const into = Math.max(0, Math.min(span, user?.levelXp ?? 0));
  return { level, into, span, pct: Math.round((into / span) * 100), toNext: span - into };
}

export function useSignOut() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  return () => {
    logout(); // clears the stored token and the in-memory user
    navigate('/login', { replace: true });
    toast.info('Signed out');
  };
}

export const SUBJECT_COLORS = [
  '#3555F5', '#0E7569', '#7C3AED', '#DB2777', '#DC2626', '#AB490B', '#CA8A04', '#0891B2', '#475569',
];

export function AddSubjectModal({ open, onClose, onCreated }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [color, setColor] = useState(SUBJECT_COLORS[0]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setCategory('');
      setColor(SUBJECT_COLORS[0]);
    }
  }, [open]);

  const submit = async e => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const res = await subjectsApi.create({
        name: name.trim(),
        category: category.trim() || undefined,
        color,
      });
      toast.success(`Subject "${res.subject.name}" added`);
      window.dispatchEvent(new CustomEvent('studyos:subjects-changed', { detail: res.subject }));
      onCreated?.(res.subject);
      onClose();
    } catch (err) {
      toast.error(err.message || 'Failed to create subject');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add a subject" size="sm"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="sidebar-subject-form" loading={saving} disabled={!name.trim()}>Add subject</Button>
      </>}>
      <form id="sidebar-subject-form" onSubmit={submit} className="space-y-3.5">
        <Field label="Subject name">
          <Input
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="e.g. Operating Systems"
            maxLength={120}
            required
            autoFocus
          />
        </Field>
        <Field label="Category (optional)">
          <Input
            value={category}
            onChange={e => setCategory(e.target.value)}
            placeholder="e.g. Computer Science"
            maxLength={120}
          />
        </Field>
        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">Color</label>
          <div className="flex flex-wrap gap-2">
            {SUBJECT_COLORS.map(c => {
              const selected = c.toLowerCase() === color.toLowerCase();
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={cx(
                    'w-6 h-6 rounded-full transition-transform hover:scale-110 flex items-center justify-center',
                    selected && 'ring-2 ring-offset-2 ring-slate-400 dark:ring-offset-slate-900 scale-110'
                  )}
                  style={{ backgroundColor: c }}
                  aria-label={c}
                >
                  {selected && <Check className="w-3.5 h-3.5 text-white" aria-hidden />}
                </button>
              );
            })}
          </div>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Navigation + account summary. Used as the fixed desktop sidebar and inside the mobile drawer.
 * @param {{ onNavigate?: () => void, onClose?: () => void, className?: string, id?: string }} props
 */
export default function Sidebar({ onNavigate, onClose, className, id }) {
  const { user } = useAuth();
  const signOut = useSignOut();
  const location = useLocation();
  const lvl = levelInfo(user);
  const streak = user?.streakDays ?? 0;
  const [subjects, setSubjects] = useState([]);
  const [addSubjectOpen, setAddSubjectOpen] = useState(false);

  const loadSubjects = useCallback(async () => {
    if (!user) return;
    try {
      const res = await subjectsApi.list();
      setSubjects(res.subjects || []);
    } catch {
      // quiet on load error
    }
  }, [user]);

  useEffect(() => {
    loadSubjects();
    const handler = () => loadSubjects();
    window.addEventListener('studyos:subjects-changed', handler);
    return () => window.removeEventListener('studyos:subjects-changed', handler);
  }, [loadSubjects]);

  return (
    <aside id={id} className={cx('w-64 bg-white dark:bg-slate-900 border-r border-slate-100 dark:border-slate-800 flex flex-col', className)}>
      <div className="flex items-center justify-between px-5 pt-5 pb-4">
        <NavLink to="/dashboard" onClick={onNavigate} className="rounded-xl" aria-label="Learnify home">
          <Logo />
        </NavLink>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close menu"
            className="p-2 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800">
            <X className="w-5 h-5" aria-hidden />
          </button>
        )}
      </div>

      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 pb-4">
        <ul className="space-y-0.5">
          {NAV_ITEMS.map(item => (
            <li key={item.path}>
              <NavLink to={item.path} onClick={onNavigate}
                className={({ isActive }) => cx(
                  'flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm transition-colors',
                  isActive
                    ? 'bg-[#EEF2FF] text-[#3555F5] font-semibold dark:bg-[#3555F5]/15 dark:text-[#8EA2FF]'
                    : 'font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800/70',
                )}>
                {({ isActive }) => (
                  <>
                    <item.icon className={cx('w-4 h-4 shrink-0', isActive ? 'text-[#3555F5] dark:text-[#8EA2FF]' : 'text-slate-400 dark:text-slate-500')} aria-hidden />
                    <span className="truncate">{item.name}</span>
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>

        {/* Subjects Section */}
        <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center justify-between px-3.5 pb-2 text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
            <span className="flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5" aria-hidden />
              Subjects
            </span>
            <button
              type="button"
              onClick={() => setAddSubjectOpen(true)}
              title="Add subject"
              aria-label="Add subject"
              className="p-1 rounded-lg text-slate-400 hover:text-[#3555F5] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden />
            </button>
          </div>

          {subjects.length === 0 ? (
            <button
              type="button"
              onClick={() => setAddSubjectOpen(true)}
              className="w-full text-left flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-400 hover:text-[#3555F5] hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-xl transition-colors"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden />
              <span>Add your first subject</span>
            </button>
          ) : (
            <ul className="space-y-0.5">
              {subjects.map(s => {
                const isActive = location.pathname === '/materials' && location.search.includes(`subject=${s.id}`);
                return (
                  <li key={s.id}>
                    <NavLink
                      to={`/materials?subject=${s.id}`}
                      onClick={onNavigate}
                      className={cx(
                        'flex items-center gap-2.5 px-3.5 py-2 rounded-xl text-xs font-medium transition-colors group',
                        isActive
                          ? 'bg-[#EEF2FF] text-[#3555F5] font-semibold dark:bg-[#3555F5]/15 dark:text-[#8EA2FF]'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800/70'
                      )}
                      title={s.name}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 transition-transform group-hover:scale-125"
                        style={{ backgroundColor: s.color || '#3555F5' }}
                        aria-hidden
                      />
                      <span className="truncate flex-1">{s.name}</span>
                      {s.conceptCount != null && s.conceptCount > 0 && (
                        <span className="text-[10px] text-slate-400 dark:text-slate-500 font-normal shrink-0">
                          {s.conceptCount}
                        </span>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </nav>

      <AddSubjectModal
        open={addSubjectOpen}
        onClose={() => setAddSubjectOpen(false)}
        onCreated={() => loadSubjects()}
      />

      {user && (
        <div className="p-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="rounded-2xl bg-[#F4F6FB] dark:bg-slate-800/60 p-3">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="text-slate-700 dark:text-slate-200">Level {lvl.level}</span>
              <span className="text-slate-400 tabular-nums">{lvl.into} / {lvl.span} XP</span>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-white dark:bg-slate-700 overflow-hidden"
              role="progressbar" aria-label={`Level ${lvl.level} progress`} aria-valuemin={0} aria-valuemax={lvl.span} aria-valuenow={lvl.into}>
              <div className="h-full rounded-full bg-[#3555F5] transition-all" style={{ width: `${lvl.pct}%` }} />
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1">
                <Flame className={cx('w-3.5 h-3.5', streak > 0 ? 'text-orange-500' : 'text-slate-400')} aria-hidden />
                {streak > 0 ? `${streak}-day streak` : 'No streak yet'}
              </span>
              <span>{lvl.toNext} XP to next</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 px-1">
            <div className="w-9 h-9 rounded-full bg-[#0E7569] text-white flex items-center justify-center font-bold text-xs shrink-0" aria-hidden>
              {user.avatarText || (user.name || '?').slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1 text-xs">
              <p className="font-semibold text-slate-900 dark:text-white truncate">{user.name}</p>
              <p className="text-slate-400 truncate">{user.email}</p>
            </div>
            <button type="button" onClick={signOut} title="Sign out" aria-label="Sign out"
              className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors">
              <LogOut className="w-4 h-4" aria-hidden />
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
