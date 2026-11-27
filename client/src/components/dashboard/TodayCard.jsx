import React, { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { ListChecks, Plus, Sparkles, CalendarDays } from 'lucide-react';
import { tasks as tasksApi, planner as plannerApi } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../Toast';
import { Card, Button, Input, Select, EmptyState, ProgressBar } from '../ui';
import TaskCard from '../planner/TaskCard';
import TaskModal from '../planner/TaskModal';
import { fmtMinutes, sortTasks, todayISO, FALLBACK_SUBJECT_COLOR } from '../planner/plannerUtils';

/**
 * Today's tasks with toggle, focus, edit and quick add.
 * setTasks(updater) updates the dashboard's `today` list; onPlanGenerated() reloads the dashboard.
 */
export default function TodayCard({ tasks, setTasks, subjects, exam, startFocus, onPlanGenerated }) {
  const toast = useToast();
  const { applyXp } = useAuth();
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState(25);
  const [subjectId, setSubjectId] = useState('');
  const [adding, setAdding] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [editing, setEditing] = useState(null);
  const closeEditor = useCallback(() => setEditing(null), []);

  const colorOf = id => subjects.find(s => s.id === id)?.color || FALLBACK_SUBJECT_COLOR;
  const done = tasks.filter(t => t.status === 'done');
  const totalMin = tasks.reduce((s, t) => s + (Number(t.minutes) || 0), 0);
  const doneMin = done.reduce((s, t) => s + (Number(t.minutes) || 0), 0);

  const replace = task => setTasks(list => {
    const isToday = task.scheduledDate === todayISO();
    const rest = list.filter(t => t.id !== task.id);
    return isToday ? [...rest, task] : rest;
  });

  const toggle = async task => {
    const status = task.status === 'done' ? 'todo' : 'done';
    setTasks(list => list.map(t => (t.id === task.id ? { ...t, status } : t)));
    try {
      const res = await tasksApi.update(task.id, { status });
      applyXp(res.xp);
      if (res.task) setTasks(list => list.map(t => (t.id === task.id ? res.task : t)));
    } catch (err) {
      setTasks(list => list.map(t => (t.id === task.id ? task : t)));
      toast.error(`Couldn't update "${task.title}": ${err.message}`);
    }
  };

  const add = async e => {
    e.preventDefault();
    const name = title.trim();
    const mins = Math.round(Number(minutes));
    if (!name) return;
    if (!Number.isFinite(mins) || mins < 5 || mins > 480) { toast.error('Minutes must be between 5 and 480.'); return; }
    setAdding(true);
    try {
      const { task } = await tasksApi.create({
        title: name, minutes: mins, subjectId: subjectId ? Number(subjectId) : undefined, scheduledDate: todayISO(),
      });
      setTasks(list => [...list, task]);
      setTitle('');
      toast.success('Added to today');
    } catch (err) {
      toast.error(err);
    } finally {
      setAdding(false);
    }
  };

  const generate = async () => {
    setGenerating(true);
    try {
      const res = await plannerApi.generate({ examId: exam?.id });
      toast.success(`Plan generated: ${res.created ?? 0} tasks created.`);
      onPlanGenerated?.();
    } catch (err) {
      toast.error(err);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3 mb-1">
        <h2 className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <ListChecks className="w-4 h-4 text-[#3555F5]" aria-hidden />Today
        </h2>
        <Link to="/planner" className="text-xs font-semibold text-[#3555F5] hover:underline inline-flex items-center gap-1">
          <CalendarDays className="w-3.5 h-3.5" aria-hidden />Open planner
        </Link>
      </div>
      {tasks.length > 0 && (
        <div className="mb-3">
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">
            {done.length} of {tasks.length} done · {fmtMinutes(doneMin)} of {fmtMinutes(totalMin)}
          </p>
          <ProgressBar value={doneMin} max={Math.max(totalMin, 1)} color="#10B981" label="Today's progress" />
        </div>
      )}

      {tasks.length === 0 ? (
        <EmptyState icon={ListChecks} className="!py-6" title="Nothing planned for today"
          description={exam ? 'Generate a plan towards your exam, or add a task below.' : 'Add a task below, or add an exam and let Learnify plan your days.'}
          action={exam && <Button size="sm" icon={Sparkles} loading={generating} onClick={generate}>Generate plan</Button>} />
      ) : (
        <div className="space-y-2 max-h-[26rem] overflow-y-auto pr-1">
          {sortTasks(tasks).map(t => (
            <TaskCard key={t.id} task={t} color={colorOf(t.subjectId)} onToggleDone={toggle}
              onOpen={task => setEditing(task)} onStartFocus={startFocus} />
          ))}
        </div>
      )}

      <form onSubmit={add} className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-[1fr_auto] sm:grid-cols-[1fr_5rem_9rem_auto] gap-2">
        <label className="sr-only" htmlFor="quick-task-title">New task for today</label>
        <Input id="quick-task-title" value={title} onChange={e => setTitle(e.target.value)} placeholder="Add a task for today…" maxLength={255}
          className="col-span-2 sm:col-span-1" />
        <label className="sr-only" htmlFor="quick-task-minutes">Minutes</label>
        <Input id="quick-task-minutes" type="number" min={5} max={480} step={5} value={minutes} onChange={e => setMinutes(e.target.value)} title="Minutes" />
        <label className="sr-only" htmlFor="quick-task-subject">Subject</label>
        <Select id="quick-task-subject" value={subjectId} onChange={e => setSubjectId(e.target.value)} className="col-span-2 sm:col-span-1 order-last sm:order-none">
          <option value="">No subject</option>
          {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
        <Button type="submit" icon={Plus} loading={adding} disabled={!title.trim()} aria-label="Add task">
          <span className="hidden sm:inline">Add</span>
        </Button>
      </form>

      <TaskModal open={Boolean(editing)} task={editing} subjects={subjects} onClose={closeEditor}
        onStartFocus={startFocus} onSaved={replace} onDeleted={id => setTasks(list => list.filter(t => t.id !== id))} />
    </Card>
  );
}
