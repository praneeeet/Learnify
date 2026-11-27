// Smaller dashboard cards: stats row, priorities, subjects, recent materials, getting-started checklist.
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Flame, Clock, Timer, Layers, Target, Gauge, Network, PenLine, BookOpen, FileText, Upload, Plus,
  GraduationCap, Sparkles, Circle, CheckCircle2, AlertTriangle, Loader2,
} from 'lucide-react';
import { subjects as subjectsApi } from '../../services/api';
import { Card, StatCard, EmptyState, ProgressBar, Badge, Button, Modal, Field, Input, masteryTone, timeAgo, cx } from '../ui';
import { useToast } from '../Toast';
import { fmtMinutes } from '../planner/plannerUtils';

const linkCard = 'block rounded-3xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50 hover-lift';

const readinessValue = r => {
  const v = r && typeof r === 'object' ? r.overall : r;
  return v == null || Number.isNaN(Number(v)) ? null : Math.round(Number(v));
};

export function StatsRow({ stats = {} }) {
  const readiness = readinessValue(stats.readiness);
  const hours = Number(stats.hoursThisWeek) || 0;
  const items = [
    { to: '/analytics', icon: Flame, tone: 'amber', label: 'Study streak', value: `${stats.streakDays ?? 0} day${stats.streakDays === 1 ? '' : 's'}` },
    { to: '/analytics', icon: Clock, tone: 'blue', label: 'This week', value: `${hours % 1 ? hours.toFixed(1) : hours} h` },
    { to: '/analytics', icon: Timer, tone: 'violet', label: 'Focus today', value: fmtMinutes(stats.focusMinutesToday ?? 0), hint: stats.tasksToday ? `${stats.tasksDoneToday ?? 0}/${stats.tasksToday} tasks done` : undefined },
    { to: '/practice?tab=flashcards', icon: Layers, tone: stats.cardsDue ? 'blue' : 'slate', label: 'Cards due', value: stats.cardsDue ?? 0, hint: stats.cardsDue ? 'Review now' : 'All caught up' },
    { to: '/gaps', icon: Target, tone: stats.openGaps ? 'red' : 'green', label: 'Open gaps', value: stats.openGaps ?? 0, hint: stats.openGaps ? 'Fix them' : 'None open' },
    { to: '/gaps', icon: Gauge, tone: 'green', label: 'Readiness', value: readiness == null ? '–' : `${readiness}%`, hint: readiness == null ? 'Practise to measure' : undefined },
  ];
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
      {items.map(s => (
        <Link key={s.label} to={s.to} className={linkCard} aria-label={`${s.label}: ${s.value}${s.hint ? `. ${s.hint}` : ''}`}>
          <StatCard icon={s.icon} tone={s.tone} label={s.label} value={s.value} hint={s.hint} />
        </Link>
      ))}
    </div>
  );
}

export function PrioritiesCard({ priorities = [] }) {
  return (
    <Card className="p-5">
      <h2 className="font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-3">
        <Target className="w-4 h-4 text-[#3555F5]" aria-hidden />Top priorities
      </h2>
      {priorities.length === 0 ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Nothing urgent. Priorities appear once you have concepts from your materials and some practice results.
        </p>
      ) : (
        <ol className="space-y-2">
          {priorities.map((p, i) => (
            <li key={p.conceptId ?? i} className="flex items-start gap-3 rounded-2xl border border-slate-100 dark:border-slate-800 p-3">
              <span className="w-6 h-6 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">{i + 1}</span>
              <div className="min-w-0 flex-1">
                <Link to={`/graph?concept=${p.conceptId}`} className="text-sm font-semibold text-slate-800 dark:text-slate-100 hover:text-[#3555F5] hover:underline inline-flex items-center gap-1">
                  <Network className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden />{p.label}
                </Link>
                {p.reason && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{p.reason}</p>}
              </div>
              <Link to={`/practice?tab=quiz&concept=${p.conceptId}`} aria-label={`Practise ${p.label}`}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-[#3555F5] text-white hover:bg-[#2542D0]">
                <PenLine className="w-3.5 h-3.5" aria-hidden />Practise
              </Link>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

const SUBJECT_COLORS = ['#3555F5', '#0E7569', '#AB490B', '#6366F1', '#D97706', '#DB2777'];

function AddSubjectModal({ open, onClose, onCreated, count }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setName(''); setCategory(''); } }, [open]);
  const submit = async e => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const { subject } = await subjectsApi.create({
        name: name.trim(), category: category.trim() || undefined, color: SUBJECT_COLORS[count % SUBJECT_COLORS.length],
      });
      toast.success(`Subject "${subject.name}" added`);
      onCreated(subject);
      onClose();
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Add a subject" size="sm"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="subject-form" loading={saving} disabled={!name.trim()}>Add subject</Button>
      </>}>
      <form id="subject-form" onSubmit={submit} className="space-y-3">
        <Field label="Name"><Input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Operating Systems" maxLength={120} required /></Field>
        <Field label="Category (optional)"><Input value={category} onChange={e => setCategory(e.target.value)} placeholder="e.g. Computer Science" maxLength={120} /></Field>
      </form>
    </Modal>
  );
}

export function SubjectsCard({ subjects = [], onSubjectCreated }) {
  const [adding, setAdding] = useState(false);
  const close = useCallback(() => setAdding(false), []);
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3 mb-3">
        <h2 className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-[#3555F5]" aria-hidden />Subjects
        </h2>
        <Button size="xs" variant="ghost" icon={Plus} onClick={() => setAdding(true)}>Add subject</Button>
      </div>
      {subjects.length === 0 ? (
        <EmptyState icon={BookOpen} className="!py-6" title="No subjects yet"
          description="Add the courses you are taking. Progress shows the average mastery of each subject's concepts."
          action={<Button size="sm" icon={Plus} onClick={() => setAdding(true)}>Add your first subject</Button>} />
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {subjects.map(s => {
            const progress = Math.round(Number(s.progress) || 0);
            const tone = masteryTone(progress, s.conceptCount ? 1 : 0);
            return (
              <li key={s.id}>
                <Link to={`/materials?subject=${s.id}`}
                  className="block rounded-2xl border border-slate-100 dark:border-slate-800 p-3 hover:border-slate-200 dark:hover:border-slate-700 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: s.color || '#94A3B8' }} aria-hidden />
                    <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">{s.name}</span>
                    <span className="ml-auto text-xs font-bold text-slate-600 dark:text-slate-300">{s.conceptCount ? `${progress}%` : '–'}</span>
                  </div>
                  {s.category && <p className="text-[11px] text-slate-400 mt-0.5 truncate">{s.category}</p>}
                  <ProgressBar className="mt-2" value={progress} color={s.color || tone.color} label={`${s.name} mastery`} />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                    {s.conceptCount ?? 0} concept{s.conceptCount === 1 ? '' : 's'} · {s.materialCount ?? 0} material{s.materialCount === 1 ? '' : 's'}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <AddSubjectModal open={adding} onClose={close} count={subjects.length} onCreated={s => onSubjectCreated?.(s)} />
    </Card>
  );
}

const INGEST = {
  pending: { tone: 'slate', label: 'Queued', icon: Loader2, spin: false },
  processing: { tone: 'blue', label: 'Processing', icon: Loader2, spin: true },
  ready: { tone: 'green', label: 'Ready', icon: CheckCircle2 },
  failed: { tone: 'red', label: 'Failed', icon: AlertTriangle },
};

export function RecentMaterialsCard({ materials = [] }) {
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3 mb-3">
        <h2 className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <FileText className="w-4 h-4 text-[#3555F5]" aria-hidden />Recent materials
        </h2>
        <Link to="/materials" className="text-xs font-semibold text-[#3555F5] hover:underline">All materials</Link>
      </div>
      {materials.length === 0 ? (
        <EmptyState icon={Upload} className="!py-6" title="No materials yet"
          description="Upload lecture slides, notes or links. Learnify turns them into concepts, flashcards and quizzes."
          action={<Link to="/materials" className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-[#3555F5] text-white hover:bg-[#2542D0]"><Upload className="w-4 h-4" aria-hidden />Upload material</Link>} />
      ) : (
        <ul className="space-y-2">
          {materials.map(m => {
            const st = INGEST[m.ingestStatus] || INGEST.pending;
            const Icon = st.icon;
            return (
              <li key={m.id}>
                <Link to={`/materials/${m.id}`}
                  className="flex items-center gap-3 rounded-2xl border border-slate-100 dark:border-slate-800 p-3 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50">
                  <span className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-500 dark:text-slate-300 flex items-center justify-center shrink-0 uppercase">
                    {(m.type || 'doc').slice(0, 4)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">{m.name}</span>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {[m.subjectName, m.pageCount ? `${m.pageCount} pages` : null, timeAgo(m.createdAt)].filter(Boolean).join(' · ')}
                    </span>
                    {m.ingestStatus === 'processing' && (
                      <ProgressBar className="mt-1.5 !h-1" value={m.ingestProgress ?? 0} label={`${m.name} processing`} />
                    )}
                    {m.ingestStatus === 'failed' && m.ingestError && (
                      <span className="block text-[11px] text-rose-600 dark:text-rose-400 truncate mt-0.5">{m.ingestError}</span>
                    )}
                  </span>
                  <Badge tone={st.tone} className="shrink-0">
                    <Icon className={cx('w-3 h-3', st.spin && 'animate-spin')} aria-hidden />
                    {st.label}{m.ingestStatus === 'processing' && m.ingestProgress != null ? ` ${Math.round(m.ingestProgress)}%` : ''}
                  </Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/** Checklist for new users. Hidden once an exam and a material exist. */
export function GettingStarted({ hasExam, hasMaterial, hasPlan, onAddExam, onGenerate, generating }) {
  if (hasExam && hasMaterial) return null;
  const steps = [
    {
      done: hasMaterial, icon: Upload, title: 'Upload your course material',
      text: 'Slides, PDFs, notes or links — Learnify builds concepts, cards and quizzes from them.',
      action: <Link to="/materials" className="text-xs font-semibold text-[#3555F5] hover:underline">Go to materials</Link>,
    },
    {
      done: hasExam, icon: GraduationCap, title: 'Add your next exam',
      text: 'The planner counts down to it and weights topics by what matters.',
      action: <Button size="xs" variant="secondary" onClick={onAddExam}>Add exam</Button>,
    },
    {
      done: hasPlan, icon: Sparkles, title: 'Generate your study plan',
      text: 'Daily tasks that fit the hours you have, rebalanced when you miss a day.',
      action: hasExam
        ? <Button size="xs" variant="secondary" loading={generating} onClick={onGenerate}>Generate plan</Button>
        : <span className="text-[11px] text-slate-400">Add an exam first</span>,
    },
  ];
  return (
    <Card className="p-5">
      <h2 className="font-bold text-slate-900 dark:text-white mb-1">Get started</h2>
      <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">Three steps to a plan that adapts to you.</p>
      <ol className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {steps.map((s, i) => (
          <li key={s.title} className={cx('rounded-2xl border p-3 flex flex-col gap-2', s.done ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/30' : 'border-slate-100 dark:border-slate-800')}>
            <div className="flex items-center gap-2">
              {s.done ? <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden /> : <Circle className="w-4 h-4 text-slate-300" aria-hidden />}
              <span className="text-sm font-semibold text-slate-800 dark:text-slate-100">{i + 1}. {s.title}</span>
              <span className="sr-only">{s.done ? '(done)' : '(to do)'}</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 flex-1">{s.text}</p>
            {!s.done && <div>{s.action}</div>}
          </li>
        ))}
      </ol>
    </Card>
  );
}
