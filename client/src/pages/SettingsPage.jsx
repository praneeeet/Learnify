import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Settings, User, Clock, Palette, BookOpen, CalendarClock, Trophy, KeyRound, Database, Plus, Pencil, Trash2,
  Check, Sun, Moon, Monitor, Download, Flame, Eye, EyeOff, Sparkles, AlertTriangle, ArrowRight, Loader2,
} from 'lucide-react';
import { me as meApi, subjects as subjectsApi, exams as examsApi, planner as plannerApi } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../components/Toast';
import { useAsync } from '../hooks/useAsync';
import {
  Button, Card, PageHeader, Field, Input, Textarea, Modal, ConfirmDialog, EmptyState, ErrorState, Skeleton,
  Badge, ProgressBar, timeAgo, isoDate, cx,
} from '../components/ui';

// ====================================================================== shared form pieces (also used by OnboardingPage)

export const SUBJECT_COLORS = [
  { value: '#3555F5', name: 'Blue' },
  { value: '#0E7569', name: 'Teal' },
  { value: '#7C3AED', name: 'Violet' },
  { value: '#DB2777', name: 'Pink' },
  { value: '#DC2626', name: 'Red' },
  { value: '#AB490B', name: 'Orange' },
  { value: '#CA8A04', name: 'Amber' },
  { value: '#0891B2', name: 'Cyan' },
  { value: '#475569', name: 'Slate' },
];

// 0 = Sunday … 6 = Saturday (matches the API); shown Monday first
const WEEKDAYS = [
  { value: 1, short: 'Mon', long: 'Monday' }, { value: 2, short: 'Tue', long: 'Tuesday' },
  { value: 3, short: 'Wed', long: 'Wednesday' }, { value: 4, short: 'Thu', long: 'Thursday' },
  { value: 5, short: 'Fri', long: 'Friday' }, { value: 6, short: 'Sat', long: 'Saturday' },
  { value: 0, short: 'Sun', long: 'Sunday' },
];

export function ColorPicker({ value, onChange, label = 'Colour' }) {
  const custom = !SUBJECT_COLORS.some(c => c.value.toLowerCase() === (value || '').toLowerCase());
  return (
    <fieldset>
      <legend className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">{label}</legend>
      <div className="flex flex-wrap items-center gap-2">
        {SUBJECT_COLORS.map(c => {
          const selected = c.value.toLowerCase() === (value || '').toLowerCase();
          return (
            <button key={c.value} type="button" onClick={() => onChange(c.value)} aria-pressed={selected} aria-label={c.name} title={c.name}
              className={cx('w-7 h-7 rounded-full flex items-center justify-center transition-transform hover:scale-110',
                selected && 'ring-2 ring-offset-2 ring-slate-400 dark:ring-offset-slate-900')}
              style={{ backgroundColor: c.value }}>
              {selected && <Check className="w-3.5 h-3.5 text-white" aria-hidden />}
            </button>
          );
        })}
        <label className={cx('relative w-7 h-7 rounded-full overflow-hidden cursor-pointer border border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center',
          custom && 'ring-2 ring-offset-2 ring-slate-400 dark:ring-offset-slate-900')}
          style={custom ? { backgroundColor: value } : undefined} title="Custom colour">
          <span className="sr-only">Custom colour</span>
          {!custom && <Plus className="w-3.5 h-3.5 text-slate-400" aria-hidden />}
          <input type="color" value={value || '#3555F5'} onChange={e => onChange(e.target.value)} className="absolute inset-0 opacity-0 cursor-pointer" />
        </label>
      </div>
    </fieldset>
  );
}

export function WeekdayPicker({ value = [], onChange, label = 'Busy days (no study scheduled)' }) {
  const toggle = d => onChange(value.includes(d) ? value.filter(x => x !== d) : [...value, d].sort((a, b) => a - b));
  return (
    <fieldset>
      <legend className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {WEEKDAYS.map(d => {
          const busy = value.includes(d.value);
          return (
            <button key={d.value} type="button" onClick={() => toggle(d.value)} aria-pressed={busy} aria-label={`${d.long}${busy ? ', busy' : ''}`}
              className={cx('min-w-[3rem] px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors',
                busy
                  ? 'bg-slate-800 text-white border-slate-800 dark:bg-slate-200 dark:text-slate-900 dark:border-slate-200'
                  : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700')}>
              {d.short}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export const prefsFromUser = u => ({
  dailyHours: String(u?.dailyHours ?? 2),
  focusMinutes: String(u?.focusMinutes ?? 25),
  breakMinutes: String(u?.breakMinutes ?? 5),
  busyWeekdays: Array.isArray(u?.busyWeekdays) ? [...u.busyWeekdays].sort((a, b) => a - b) : [],
});

export function validatePrefs(v) {
  const errs = {};
  const h = Number(v.dailyHours);
  if (!Number.isFinite(h) || h < 0.5 || h > 12) errs.dailyHours = 'Between 0.5 and 12 hours.';
  const f = Number(v.focusMinutes);
  if (!Number.isInteger(f) || f < 5 || f > 90) errs.focusMinutes = 'Whole minutes, 5–90.';
  const b = Number(v.breakMinutes);
  if (!Number.isInteger(b) || b < 1 || b > 30) errs.breakMinutes = 'Whole minutes, 1–30.';
  if ((v.busyWeekdays || []).length >= 7) errs.busyWeekdays = 'Leave at least one day free for studying.';
  return errs;
}

export const prefsPayload = v => ({
  dailyHours: Math.round(Number(v.dailyHours) * 2) / 2,
  focusMinutes: Number(v.focusMinutes),
  breakMinutes: Number(v.breakMinutes),
  busyWeekdays: [...(v.busyWeekdays || [])].sort((a, b) => a - b),
});

export function PreferencesFields({ value, onChange, errors = {} }) {
  const set = key => e => onChange({ ...value, [key]: e.target.value });
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Field label="Study time per day (hours)" error={errors.dailyHours} hint="The planner fills each day up to this.">
          <Input type="number" inputMode="decimal" min={0.5} max={12} step={0.5} value={value.dailyHours} onChange={set('dailyHours')}
            aria-invalid={Boolean(errors.dailyHours)} />
        </Field>
        <Field label="Focus block (minutes)" error={errors.focusMinutes} hint="Pomodoro focus length.">
          <Input type="number" inputMode="numeric" min={5} max={90} step={5} value={value.focusMinutes} onChange={set('focusMinutes')}
            aria-invalid={Boolean(errors.focusMinutes)} />
        </Field>
        <Field label="Break (minutes)" error={errors.breakMinutes} hint="Short break after each block.">
          <Input type="number" inputMode="numeric" min={1} max={30} step={1} value={value.breakMinutes} onChange={set('breakMinutes')}
            aria-invalid={Boolean(errors.breakMinutes)} />
        </Field>
      </div>
      <div>
        <WeekdayPicker value={value.busyWeekdays} onChange={days => onChange({ ...value, busyWeekdays: days })} />
        {errors.busyWeekdays && <p className="text-[11px] text-rose-600 mt-1">{errors.busyWeekdays}</p>}
      </div>
    </div>
  );
}

export function SubjectChips({ subjects = [], value = [], onChange, label = 'Subjects covered' }) {
  const toggle = id => onChange(value.includes(id) ? value.filter(x => x !== id) : [...value, id]);
  return (
    <fieldset>
      <legend className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">{label}</legend>
      {subjects.length ? (
        <div className="flex flex-wrap gap-1.5">
          {subjects.map(s => {
            const on = value.includes(s.id);
            return (
              <button key={s.id} type="button" onClick={() => toggle(s.id)} aria-pressed={on}
                className={cx('inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors',
                  on ? 'bg-[#EEF2FF] border-[#3555F5]/40 text-[#3555F5] dark:bg-[#3555F5]/15 dark:text-[#8EA2FF]'
                    : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300')}>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color || '#3555F5' }} aria-hidden />
                {s.name}
                {on && <Check className="w-3 h-3" aria-hidden />}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-slate-400">No subjects yet — add some first to link them to this exam.</p>
      )}
    </fieldset>
  );
}

export const emptyExam = () => ({ name: '', examDate: '', subjectIds: [], notes: '' });

export function validateExam(v, { original } = {}) {
  const errs = {};
  if (!v.name.trim()) errs.name = 'Give the exam a name.';
  if (!v.examDate) errs.examDate = 'Pick the exam date.';
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(v.examDate)) errs.examDate = 'Use a valid date.';
  else if (v.examDate < isoDate() && v.examDate !== original?.examDate) errs.examDate = 'Pick today or a future date.';
  return errs;
}

export const examPayload = v => ({
  name: v.name.trim(), examDate: v.examDate, subjectIds: v.subjectIds, notes: v.notes?.trim() || undefined,
});

export function ExamFields({ value, onChange, subjects, errors = {}, showNotes = true }) {
  const set = key => e => onChange({ ...value, [key]: e.target.value });
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Exam name" error={errors.name}>
          <Input value={value.name} onChange={set('name')} maxLength={150} placeholder="e.g. Linear Algebra final" aria-invalid={Boolean(errors.name)} />
        </Field>
        <Field label="Exam date" error={errors.examDate}>
          <Input type="date" min={isoDate()} value={value.examDate} onChange={set('examDate')} aria-invalid={Boolean(errors.examDate)} />
        </Field>
      </div>
      <SubjectChips subjects={subjects} value={value.subjectIds} onChange={ids => onChange({ ...value, subjectIds: ids })} />
      {showNotes && (
        <Field label="Notes (optional)">
          <Textarea rows={3} value={value.notes || ''} onChange={set('notes')} maxLength={2000} placeholder="Format, allowed materials, topics to focus on…" />
        </Field>
      )}
    </div>
  );
}

export function formatExamDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export function daysLeftLabel(n) {
  if (n == null) return null;
  if (n < 0) return { text: 'Passed', tone: 'slate' };
  if (n === 0) return { text: 'Today', tone: 'red' };
  if (n === 1) return { text: 'Tomorrow', tone: 'red' };
  return { text: `In ${n} days`, tone: n <= 7 ? 'amber' : 'blue' };
}

// ====================================================================== page

const SECTIONS = [
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'preferences', label: 'Study preferences', icon: Clock },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'subjects', label: 'Subjects', icon: BookOpen },
  { id: 'exams', label: 'Exams', icon: CalendarClock },
  { id: 'xp', label: 'XP & level', icon: Trophy },
  { id: 'security', label: 'Password', icon: KeyRound },
  { id: 'data', label: 'Your data', icon: Database },
];

function Section({ id, icon: Icon, title, description, children, actions }) {
  return (
    <Card as="section" id={id} aria-labelledby={`${id}-title`} className="p-5 sm:p-6 scroll-mt-24">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-5">
        <div>
          <h2 id={`${id}-title`} className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Icon className="w-4 h-4 text-[#3555F5]" aria-hidden /> {title}
          </h2>
          {description && <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2 shrink-0">{actions}</div>}
      </div>
      {children}
    </Card>
  );
}

// ---------------------------------------------------------------------- profile
function ProfileSection() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user?.name || '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { setName(user?.name || ''); }, [user?.name]);
  const dirty = name.trim() !== (user?.name || '');

  const save = async e => {
    e.preventDefault();
    if (!name.trim()) { setError('Your name can’t be empty.'); return; }
    setSaving(true);
    try {
      const res = await meApi.update({ name: name.trim() });
      if (res?.user) setUser(res.user);
      setError('');
      toast.success('Profile saved');
    } catch (err) {
      setError(err.message);
      toast.error(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section id="profile" icon={User} title="Profile" description="How Learnify addresses you.">
      <form onSubmit={save} noValidate className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
        <Field label="Name" error={error}>
          <Input value={name} onChange={e => { setName(e.target.value); setError(''); }} maxLength={100} autoComplete="name" aria-invalid={Boolean(error)} />
        </Field>
        <Field label="Email" hint="Used to sign in. It can’t be changed here.">
          <Input value={user?.email || ''} readOnly disabled className="opacity-70 cursor-not-allowed" />
        </Field>
        <div className="sm:col-span-2 flex justify-end">
          <Button type="submit" loading={saving} disabled={!dirty}>Save profile</Button>
        </div>
      </form>
    </Section>
  );
}

// ---------------------------------------------------------------------- preferences
function PreferencesSection() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  // Keyed by value so a profile refresh (new array identity) doesn't wipe unsaved edits
  const initialKey = JSON.stringify(prefsFromUser(user));
  const initial = useMemo(() => JSON.parse(initialKey), [initialKey]);
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  useEffect(() => { setForm(initial); }, [initial]);
  const dirty = JSON.stringify(prefsPayloadSafe(form)) !== JSON.stringify(prefsPayloadSafe(initial));

  const save = async e => {
    e.preventDefault();
    const errs = validatePrefs(form);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      const res = await meApi.update(prefsPayload(form));
      if (res?.user) setUser(res.user);
      toast.success('Study preferences saved');
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section id="preferences" icon={Clock} title="Study preferences"
      description="Used by the planner and the focus timer. Existing tasks don’t move — rebuild your plan from the Planner after big changes.">
      <form onSubmit={save} noValidate>
        <PreferencesFields value={form} onChange={v => { setForm(v); setErrors({}); }} errors={errors} />
        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <Link to="/planner" className="text-xs font-semibold text-[#3555F5] hover:underline mr-auto">Open the planner</Link>
          {dirty && <Button variant="ghost" onClick={() => { setForm(initial); setErrors({}); }}>Discard</Button>}
          <Button type="submit" loading={saving} disabled={!dirty}>Save preferences</Button>
        </div>
      </form>
    </Section>
  );
}
function prefsPayloadSafe(v) {
  return { h: String(v.dailyHours), f: String(v.focusMinutes), b: String(v.breakMinutes), w: [...(v.busyWeekdays || [])].sort().join(',') };
}

// ---------------------------------------------------------------------- appearance
const THEME_CHOICES = [
  { value: 'system', label: 'System', hint: 'Follow your device', icon: Monitor },
  { value: 'light', label: 'Light', hint: 'Bright and clean', icon: Sun },
  { value: 'dark', label: 'Dark', hint: 'Easy on the eyes', icon: Moon },
];

function AppearanceSection() {
  const { theme, setTheme, saving } = useTheme();
  return (
    <Section id="appearance" icon={Palette} title="Appearance" description="Saved to your account, so it follows you across devices.">
      <fieldset>
        <legend className="sr-only">Theme</legend>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {THEME_CHOICES.map(t => {
            const selected = theme === t.value;
            return (
              <label key={t.value}
                className={cx('relative flex items-center gap-3 p-4 rounded-2xl border cursor-pointer transition-colors focus-within:ring-2 focus-within:ring-[#3555F5]/50',
                  selected ? 'border-[#3555F5] bg-[#EEF2FF] dark:bg-[#3555F5]/10' : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600')}>
                <input type="radio" name="theme" value={t.value} checked={selected} onChange={() => setTheme(t.value)} className="sr-only" />
                <span className={cx('w-9 h-9 rounded-xl flex items-center justify-center shrink-0',
                  selected ? 'bg-[#3555F5] text-white' : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300')}>
                  <t.icon className="w-4 h-4" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900 dark:text-white">{t.label}</span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">{t.hint}</span>
                </span>
                {selected && (saving
                  ? <Loader2 className="w-4 h-4 animate-spin text-[#3555F5] ml-auto" aria-label="Saving" />
                  : <Check className="w-4 h-4 text-[#3555F5] ml-auto" aria-hidden />)}
              </label>
            );
          })}
        </div>
      </fieldset>
    </Section>
  );
}

// ---------------------------------------------------------------------- subjects
function SubjectRow({ subject, onSaved, onDelete }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ name: subject.name, color: subject.color || '#3555F5', category: subject.category || '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const startEdit = () => {
    setForm({ name: subject.name, color: subject.color || '#3555F5', category: subject.category || '' });
    setError('');
    setEditing(true);
  };

  const save = async e => {
    e.preventDefault();
    if (!form.name.trim()) { setError('Name can’t be empty.'); return; }
    setSaving(true);
    try {
      const res = await subjectsApi.update(subject.id, { name: form.name.trim(), color: form.color, category: form.category.trim() || undefined });
      onSaved(res.subject);
      setEditing(false);
      toast.success('Subject updated');
    } catch (err) {
      setError(err.message);
      toast.error(err);
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <li className="py-4">
        <form onSubmit={save} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Subject name" error={error}>
              <Input value={form.name} onChange={e => { setForm(f => ({ ...f, name: e.target.value })); setError(''); }} maxLength={120} autoFocus />
            </Field>
            <Field label="Category (optional)">
              <Input value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))} maxLength={60} placeholder="e.g. Mathematics" />
            </Field>
          </div>
          <ColorPicker value={form.color} onChange={color => setForm(f => ({ ...f, color }))} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditing(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" loading={saving} icon={Check}>Save</Button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="py-3 flex items-center gap-3">
      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: subject.color || '#3555F5' }} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{subject.name}</p>
        <p className="text-xs text-slate-400 truncate">
          {[subject.category && subject.category !== 'General' ? subject.category : null,
            `${subject.materialCount ?? 0} material${subject.materialCount === 1 ? '' : 's'}`,
            `${subject.conceptCount ?? 0} concept${subject.conceptCount === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}
        </p>
      </div>
      {typeof subject.progress === 'number' && subject.conceptCount > 0 && (
        <div className="hidden sm:block w-28">
          <ProgressBar value={subject.progress} color={subject.color || '#3555F5'} label={`${subject.name} average mastery`} />
          <p className="text-[10px] text-slate-400 mt-1 text-right">{Math.round(subject.progress)}% mastery</p>
        </div>
      )}
      <div className="flex items-center gap-1 shrink-0">
        <button type="button" onClick={startEdit} aria-label={`Edit ${subject.name}`} title="Edit"
          className="p-2 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-100 dark:hover:text-white dark:hover:bg-slate-800">
          <Pencil className="w-4 h-4" aria-hidden />
        </button>
        <button type="button" onClick={() => onDelete(subject)} aria-label={`Delete ${subject.name}`} title="Delete"
          className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40">
          <Trash2 className="w-4 h-4" aria-hidden />
        </button>
      </div>
    </li>
  );
}

function AddSubjectForm({ onCreated, autoFocus = false }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [color, setColor] = useState(SUBJECT_COLORS[0].value);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async e => {
    e.preventDefault();
    if (!name.trim()) { setError('Enter a subject name.'); return; }
    setSaving(true);
    try {
      const res = await subjectsApi.create({ name: name.trim(), color });
      onCreated(res.subject);
      setName('');
      setError('');
      // Rotate to the next colour so consecutive subjects are easy to tell apart
      const i = SUBJECT_COLORS.findIndex(c => c.value === color);
      setColor(SUBJECT_COLORS[(i + 1) % SUBJECT_COLORS.length].value);
      toast.success(`Added “${res.subject.name}”`);
    } catch (err) {
      setError(err.message);
      toast.error(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      <div className="flex flex-col sm:flex-row gap-2 sm:items-start">
        <Field label="New subject" error={error} className="flex-1">
          <Input value={name} onChange={e => { setName(e.target.value); setError(''); }} maxLength={120} autoFocus={autoFocus}
            placeholder="e.g. Organic Chemistry" aria-invalid={Boolean(error)} />
        </Field>
        <Button type="submit" icon={Plus} loading={saving} className="sm:mt-5">Add subject</Button>
      </div>
      <ColorPicker value={color} onChange={setColor} />
    </form>
  );
}

function SubjectsSection({ state }) {
  const toast = useToast();
  const { data, error, loading, reload, setData } = state;
  const list = data?.subjects || [];
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const remove = async () => {
    setDeleting(true);
    try {
      await subjectsApi.remove(toDelete.id);
      setData(d => ({ ...d, subjects: d.subjects.filter(s => s.id !== toDelete.id) }));
      toast.success(`Deleted “${toDelete.name}”`);
      setToDelete(null);
    } catch (err) {
      toast.error(err);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Section id="subjects" icon={BookOpen} title="Subjects" description="Group your materials, concepts and tasks by course.">
      {loading && !data ? (
        <div className="space-y-3"><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : (
        <>
          {list.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 -mt-2 mb-5">
              {list.map(s => (
                <SubjectRow key={s.id} subject={s} onDelete={setToDelete}
                  onSaved={u => setData(d => ({ ...d, subjects: d.subjects.map(x => (x.id === u.id ? { ...x, ...u } : x)) }))} />
              ))}
            </ul>
          ) : (
            <EmptyState icon={BookOpen} title="No subjects yet" description="Add the courses you’re taking this term." className="py-6" />
          )}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
            <AddSubjectForm onCreated={s => setData(d => ({ ...(d || {}), subjects: [...(d?.subjects || []), s] }))} />
          </div>
        </>
      )}
      <ConfirmDialog open={Boolean(toDelete)} title={`Delete “${toDelete?.name}”?`} loading={deleting}
        message="Materials, notes, concepts, flashcards and tasks are kept but will no longer belong to this subject. Exams stop covering it. This can’t be undone."
        onConfirm={remove} onCancel={() => !deleting && setToDelete(null)} />
    </Section>
  );
}

// ---------------------------------------------------------------------- exams
function ExamModal({ open, exam, subjects, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(emptyExam());
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(exam ? { name: exam.name, examDate: exam.examDate, subjectIds: exam.subjectIds || [], notes: exam.notes || '' } : emptyExam());
    setErrors({});
  }, [open, exam]);

  const submit = async e => {
    e?.preventDefault();
    const errs = validateExam(form, { original: exam });
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      const payload = examPayload(form);
      const res = exam ? await examsApi.update(exam.id, { ...payload, notes: form.notes.trim() }) : await examsApi.create(payload);
      onSaved(res.exam, !exam);
      toast.success(exam ? 'Exam updated' : `Added “${res.exam.name}”`);
      onClose();
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={() => !saving && onClose()} title={exam ? 'Edit exam' : 'Add exam'}
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button onClick={submit} loading={saving}>{exam ? 'Save changes' : 'Add exam'}</Button>
      </>}>
      <form onSubmit={submit} noValidate>
        <ExamFields value={form} onChange={v => { setForm(v); setErrors({}); }} subjects={subjects} errors={errors} />
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

function ExamsSection({ subjectsState }) {
  const toast = useToast();
  const { applyXp } = useAuth();
  const { data, error, loading, reload, setData } = useAsync(() => examsApi.list(), []);
  const list = data?.exams || [];
  const subjects = subjectsState.data?.subjects || [];
  const subjectById = useMemo(() => new Map(subjects.map(s => [s.id, s])), [subjects]);
  const [modal, setModal] = useState({ open: false, exam: null });
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [planning, setPlanning] = useState(null);

  const sortByDate = arr => [...arr].sort((a, b) => (a.examDate < b.examDate ? -1 : a.examDate > b.examDate ? 1 : 0));

  const onSaved = (exam, isNew) => {
    setData(d => ({ ...(d || {}), exams: sortByDate(isNew ? [...(d?.exams || []), exam] : (d?.exams || []).map(x => (x.id === exam.id ? exam : x))) }));
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await examsApi.remove(toDelete.id);
      setData(d => ({ ...d, exams: d.exams.filter(x => x.id !== toDelete.id) }));
      toast.success(`Deleted “${toDelete.name}”`);
      setToDelete(null);
    } catch (err) {
      toast.error(err);
    } finally {
      setDeleting(false);
    }
  };

  const rebuildPlan = async exam => {
    setPlanning(exam.id);
    try {
      const res = await plannerApi.generate({ examId: exam.id });
      applyXp(res?.xp);
      toast.success(`Plan rebuilt for “${exam.name}”${typeof res?.created === 'number' ? ` — ${res.created} task${res.created === 1 ? '' : 's'} scheduled` : ''}.`);
    } catch (err) {
      toast.error(err);
    } finally {
      setPlanning(null);
    }
  };

  return (
    <Section id="exams" icon={CalendarClock} title="Exams" description="The planner schedules your study up to each exam date."
      actions={<Button size="sm" icon={Plus} onClick={() => setModal({ open: true, exam: null })}>Add exam</Button>}>
      {loading && !data ? (
        <div className="space-y-3"><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : list.length ? (
        <ul className="space-y-3">
          {list.map(exam => {
            const dl = daysLeftLabel(exam.daysLeft);
            const passed = exam.daysLeft != null && exam.daysLeft < 0;
            return (
              <li key={exam.id} className={cx('rounded-2xl border border-slate-100 dark:border-slate-800 p-4', passed && 'opacity-70')}>
                <div className="flex flex-col sm:flex-row sm:items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-slate-900 dark:text-white">{exam.name}</p>
                      {dl && <Badge tone={dl.tone}>{dl.text}</Badge>}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{formatExamDate(exam.examDate)}</p>
                    {exam.subjectIds?.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {exam.subjectIds.map(id => subjectById.get(id)).filter(Boolean).map(s => (
                          <span key={s.id} className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-full px-2 py-0.5">
                            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: s.color }} aria-hidden />{s.name}
                          </span>
                        ))}
                      </div>
                    )}
                    {exam.notes && <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 whitespace-pre-line line-clamp-3">{exam.notes}</p>}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!passed && (
                      <Button size="sm" variant="secondary" icon={Sparkles} loading={planning === exam.id} disabled={planning != null}
                        onClick={() => rebuildPlan(exam)}>
                        Rebuild plan
                      </Button>
                    )}
                    <button type="button" onClick={() => setModal({ open: true, exam })} aria-label={`Edit ${exam.name}`} title="Edit"
                      className="p-2 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-100 dark:hover:text-white dark:hover:bg-slate-800">
                      <Pencil className="w-4 h-4" aria-hidden />
                    </button>
                    <button type="button" onClick={() => setToDelete(exam)} aria-label={`Delete ${exam.name}`} title="Delete"
                      className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40">
                      <Trash2 className="w-4 h-4" aria-hidden />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState icon={CalendarClock} title="No exams yet" description="Add an exam and Learnify will plan your revision up to that day."
          action={<Button size="sm" icon={Plus} onClick={() => setModal({ open: true, exam: null })}>Add exam</Button>} className="py-6" />
      )}

      <ExamModal open={modal.open} exam={modal.exam} subjects={subjects} onClose={() => setModal({ open: false, exam: null })} onSaved={onSaved} />
      <ConfirmDialog open={Boolean(toDelete)} title={`Delete “${toDelete?.name}”?`} loading={deleting}
        message="Tasks already planned for this exam are kept but no longer linked to it. This can’t be undone."
        onConfirm={remove} onCancel={() => !deleting && setToDelete(null)} />
    </Section>
  );
}

// ---------------------------------------------------------------------- XP
const XP_EVENT_LABELS = {
  task_done: 'Completed a task',
  focus_session: 'Focus session',
  flashcard_review: 'Reviewed a flashcard',
  quiz_correct: 'Correct quiz answer',
  quiz_attempt: 'Answered a quiz question',
  gap_healed: 'Healed a learning gap',
  gap_traced: 'Traced a gap to its root',
  feynman: 'Feynman explanation',
  answer_graded: 'Written answer graded',
  material_ready: 'Material processed',
  note_created: 'Created a note',
  mock_exam: 'Finished a mock exam',
  resource_completed: 'Finished a resource',
  plan_generated: 'Generated a study plan',
  reading: 'Reading time',
};
const xpLabel = e => XP_EVENT_LABELS[e] || String(e || '').replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());

function XpSection() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useAsync(() => meApi.xp(), [user?.xp]);
  const span = Math.max(1, data?.levelSpan || 1);

  return (
    <Section id="xp" icon={Trophy} title="XP & level" description="XP is earned for real study: focus sessions, reviews, quizzes, healed gaps and more.">
      {loading && !data ? (
        <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-32" /></div>
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : data && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="col-span-2 rounded-2xl bg-[#F4F6FB] dark:bg-slate-800/60 p-4">
              <div className="flex items-baseline justify-between">
                <p className="text-sm font-bold text-slate-900 dark:text-white">Level {data.level}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{data.levelXp} / {data.levelSpan} XP</p>
              </div>
              <ProgressBar value={data.levelXp} max={span} className="mt-2" label={`Level ${data.level} progress`} />
              <p className="text-[11px] text-slate-400 mt-1.5">{Math.max(0, data.levelSpan - data.levelXp)} XP to level {data.level + 1}</p>
            </div>
            <div className="rounded-2xl bg-[#F4F6FB] dark:bg-slate-800/60 p-4">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1"><Trophy className="w-3.5 h-3.5" aria-hidden /> Total</p>
              <p className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">{(data.xp ?? 0).toLocaleString()} XP</p>
            </div>
            <div className="rounded-2xl bg-[#F4F6FB] dark:bg-slate-800/60 p-4">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1"><Flame className="w-3.5 h-3.5" aria-hidden /> Streak</p>
              <p className="text-xl font-bold text-slate-900 dark:text-white tabular-nums">{data.streakDays ?? 0} <span className="text-sm font-semibold">days</span></p>
              <p className="text-[11px] text-slate-400">Best: {data.longestStreak ?? 0}</p>
            </div>
          </div>

          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400 mt-6 mb-2">Recent XP</h3>
          {data.recent?.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto pr-1">
              {data.recent.map((r, i) => (
                <li key={`${r.createdAt}-${i}`} className="py-2 flex items-center gap-3 text-sm">
                  <span className="flex-1 min-w-0 text-slate-700 dark:text-slate-200 truncate">{xpLabel(r.event)}</span>
                  <span className="text-xs text-slate-400 shrink-0">{timeAgo(r.createdAt)}</span>
                  <span className="w-14 text-right font-bold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">+{r.amount}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-400">No XP yet. Finish a focus block or review some flashcards to earn your first points.</p>
          )}
        </>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------------- password
function PasswordInput({ id, value, onChange, show, autoComplete, invalid }) {
  return <Input id={id} type={show ? 'text' : 'password'} value={value} onChange={onChange} autoComplete={autoComplete} aria-invalid={invalid} />;
}

function SecuritySection() {
  const toast = useToast();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = key => e => { setForm(f => ({ ...f, [key]: e.target.value })); setErrors(x => ({ ...x, [key]: undefined })); };

  const submit = async e => {
    e.preventDefault();
    const errs = {};
    if (!form.currentPassword) errs.currentPassword = 'Enter your current password.';
    if (form.newPassword.length < 8 || !/[a-z]/i.test(form.newPassword) || !/\d/.test(form.newPassword)) errs.newPassword = 'At least 8 characters with a letter and a number.';
    else if (form.newPassword === form.currentPassword) errs.newPassword = 'Choose a password different from the current one.';
    if (form.confirm !== form.newPassword) errs.confirm = 'Passwords don’t match.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      await meApi.changePassword({ currentPassword: form.currentPassword, newPassword: form.newPassword });
      setForm({ currentPassword: '', newPassword: '', confirm: '' });
      toast.success('Password changed');
    } catch (err) {
      const field = /current/i.test(err.message) || err.status === 401 || err.status === 403 ? 'currentPassword' : 'newPassword';
      setErrors({ [field]: err.message });
      toast.error(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Section id="security" icon={KeyRound} title="Change password"
      actions={
        <Button size="sm" variant="ghost" icon={show ? EyeOff : Eye} onClick={() => setShow(s => !s)} aria-pressed={show}>
          {show ? 'Hide' : 'Show'} passwords
        </Button>
      }>
      <form onSubmit={submit} noValidate className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-start">
        <Field label="Current password" error={errors.currentPassword}>
          {id => <PasswordInput id={id} value={form.currentPassword} onChange={set('currentPassword')} show={show} autoComplete="current-password" invalid={Boolean(errors.currentPassword)} />}
        </Field>
        <Field label="New password" error={errors.newPassword} hint="8+ characters, a letter and a number.">
          {id => <PasswordInput id={id} value={form.newPassword} onChange={set('newPassword')} show={show} autoComplete="new-password" invalid={Boolean(errors.newPassword)} />}
        </Field>
        <Field label="Confirm new password" error={errors.confirm}>
          {id => <PasswordInput id={id} value={form.confirm} onChange={set('confirm')} show={show} autoComplete="new-password" invalid={Boolean(errors.confirm)} />}
        </Field>
        <div className="sm:col-span-3 flex justify-end">
          <Button type="submit" loading={saving} disabled={!form.currentPassword || !form.newPassword}>Change password</Button>
        </div>
      </form>
    </Section>
  );
}

// ---------------------------------------------------------------------- data
function DataSection() {
  const { logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);

  const close = () => { if (!deleting) { setOpen(false); setPassword(''); setError(''); } };

  const remove = async e => {
    e?.preventDefault();
    if (!password) { setError('Enter your password to confirm.'); return; }
    setDeleting(true);
    try {
      await meApi.remove(password);
      logout();
      navigate('/login', { replace: true });
      toast.success('Your account and all its data were deleted.');
    } catch (err) {
      setError(err.message);
      toast.error(err);
      setDeleting(false);
    }
  };

  return (
    <Section id="data" icon={Database} title="Your data" description="Everything you put into Learnify belongs to you.">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-slate-100 dark:border-slate-800 p-4">
        <div className="flex-1">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">Export my data</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">A JSON file with your subjects, exams, materials metadata, notes, flashcards, tasks and study history.</p>
        </div>
        <a href={meApi.exportUrl()} download
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-100 dark:border-slate-700">
          <Download className="w-4 h-4" aria-hidden /> Download export
        </a>
      </div>

      <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/50 dark:bg-rose-950/20 p-4">
        <div className="flex-1">
          <p className="text-sm font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" aria-hidden /> Delete account</p>
          <p className="text-xs text-rose-700/80 dark:text-rose-300/80">Permanently removes your account, uploaded files and all study history.</p>
        </div>
        <Button variant="danger" icon={Trash2} onClick={() => setOpen(true)}>Delete account</Button>
      </div>

      <Modal open={open} onClose={close} title="Delete your account?" size="sm"
        footer={<>
          <Button variant="secondary" onClick={close} disabled={deleting}>Cancel</Button>
          <Button variant="danger" onClick={remove} loading={deleting}>Delete forever</Button>
        </>}>
        <form onSubmit={remove} noValidate className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            This deletes your materials, notes, flashcards, plans and progress. <strong>It can’t be undone.</strong> Consider downloading an export first.
          </p>
          <Field label="Your password" error={error}>
            <Input type="password" value={password} onChange={e => { setPassword(e.target.value); setError(''); }} autoComplete="current-password" aria-invalid={Boolean(error)} />
          </Field>
        </form>
      </Modal>
    </Section>
  );
}

// ---------------------------------------------------------------------- page
export default function SettingsPage() {
  const { user } = useAuth();
  const location = useLocation();
  const subjectsState = useAsync(() => subjectsApi.list(), []);

  useEffect(() => {
    document.title = 'Settings · Learnify';
    return () => { document.title = 'Learnify'; };
  }, []);

  useEffect(() => {
    if (!location.hash) return;
    const el = document.getElementById(location.hash.slice(1));
    if (el) setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }, [location.hash]);

  return (
    <div className="animate-fade-in">
      <PageHeader icon={Settings} title="Settings" subtitle="Profile, study preferences, subjects, exams and your data." />

      {user && !user.onboarded && (
        <Card className="p-4 mb-6 flex flex-col sm:flex-row sm:items-center gap-3 border-[#3555F5]/30 bg-[#EEF2FF] dark:bg-[#3555F5]/10">
          <Sparkles className="w-5 h-5 text-[#3555F5] shrink-0" aria-hidden />
          <p className="flex-1 text-sm text-slate-700 dark:text-slate-200">You haven’t finished setting up Learnify yet.</p>
          <Link to="/onboarding" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#3555F5] hover:underline">
            Continue setup <ArrowRight className="w-4 h-4" aria-hidden />
          </Link>
        </Card>
      )}

      <div className="lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-8">
        <nav aria-label="Settings sections" className="mb-6 lg:mb-0">
          <ul className="flex lg:flex-col gap-1 overflow-x-auto no-scrollbar lg:sticky lg:top-24 -mx-1 px-1 pb-1">
            {SECTIONS.map(s => (
              <li key={s.id} className="shrink-0">
                <a href={`#${s.id}`}
                  className={cx('flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-medium whitespace-nowrap transition-colors',
                    location.hash === `#${s.id}`
                      ? 'bg-white dark:bg-slate-900 text-[#3555F5] shadow-sm'
                      : 'text-slate-500 hover:text-slate-900 hover:bg-white/70 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-900/60')}>
                  <s.icon className="w-4 h-4" aria-hidden /> {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="space-y-6 min-w-0">
          <ProfileSection />
          <PreferencesSection />
          <AppearanceSection />
          <SubjectsSection state={subjectsState} />
          <ExamsSection subjectsState={subjectsState} />
          <XpSection />
          <SecuritySection />
          <DataSection />
        </div>
      </div>
    </div>
  );
}
