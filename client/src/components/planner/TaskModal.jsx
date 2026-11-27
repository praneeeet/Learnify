import React, { useCallback, useEffect, useState } from 'react';
import { Play, Trash2 } from 'lucide-react';
import { tasks as tasksApi } from '../../services/api';
import { Modal, ConfirmDialog, Button, Field, Input, Select, Badge } from '../ui';
import { useToast } from '../Toast';
import { useAuth } from '../../context/AuthContext';
import { KIND_OPTIONS, KIND_META, PRIORITY_META, STATUSES, STATUS_META, todayISO } from './plannerUtils';

const emptyForm = defaults => ({
  title: '',
  minutes: 30,
  scheduledDate: defaults?.scheduledDate ?? todayISO(),
  priority: 2,
  kind: 'custom',
  subjectId: defaults?.subjectId ?? '',
  status: 'todo',
});

/**
 * Create / edit a task. Calls the API itself and reports the saved task back.
 * onSaved(task, isNew), onDeleted(id), onStartFocus(task)
 */
export default function TaskModal({ open, task, defaults, subjects = [], onClose, onSaved, onDeleted, onStartFocus }) {
  const toast = useToast();
  const { applyXp } = useAuth();
  const [form, setForm] = useState(() => emptyForm(defaults));
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const isNew = !task?.id;
  const cancelDelete = useCallback(() => setConfirmDelete(false), []);

  useEffect(() => {
    if (!open) return;
    setError('');
    setConfirmDelete(false);
    setForm(task?.id ? {
      title: task.title || '',
      minutes: task.minutes ?? 30,
      scheduledDate: task.scheduledDate || '',
      priority: task.priority || 2,
      kind: task.kind || 'custom',
      subjectId: task.subjectId ?? '',
      status: task.status || 'todo',
    } : emptyForm(defaults));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, task?.id]);

  const set = key => e => setForm(f => ({ ...f, [key]: e.target.value }));

  const submit = async e => {
    e.preventDefault();
    const title = form.title.trim();
    const minutes = Math.round(Number(form.minutes));
    if (!title) { setError('Give the task a title.'); return; }
    if (!Number.isFinite(minutes) || minutes < 5 || minutes > 480) { setError('Minutes must be between 5 and 480.'); return; }
    const body = {
      title,
      minutes,
      scheduledDate: form.scheduledDate || null,
      priority: Number(form.priority),
      kind: form.kind,
      subjectId: form.subjectId ? Number(form.subjectId) : null,
      status: form.status,
    };
    setSaving(true);
    setError('');
    try {
      const res = isNew ? await tasksApi.create(body) : await tasksApi.update(task.id, body);
      applyXp(res.xp);
      toast.success(isNew ? 'Task added' : 'Task saved');
      onSaved?.(res.task, isNew);
      onClose?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await tasksApi.remove(task.id);
      toast.success('Task deleted');
      setConfirmDelete(false);
      onDeleted?.(task.id);
      onClose?.();
    } catch (err) {
      toast.error(err);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Modal open={open && !confirmDelete} onClose={onClose} title={isNew ? 'New task' : 'Edit task'}
        footer={<>
          {!isNew && (
            <Button variant="ghost" icon={Trash2} className="mr-auto text-rose-600 dark:text-rose-400" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          )}
          {!isNew && task.status !== 'done' && onStartFocus && (
            <Button variant="secondary" icon={Play} onClick={() => { onStartFocus(task); onClose?.(); }}>Start focus</Button>
          )}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="task-form" loading={saving}>{isNew ? 'Add task' : 'Save'}</Button>
        </>}>
        <form id="task-form" onSubmit={submit} className="space-y-3" noValidate>
          <Field label="Title">
            <Input value={form.title} onChange={set('title')} placeholder="e.g. Read chapter 4 — Paging" maxLength={255} required />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Minutes">
              <Input type="number" min={5} max={480} step={5} value={form.minutes} onChange={set('minutes')} required />
            </Field>
            <Field label="Date" hint="Leave empty to keep it unscheduled">
              <Input type="date" value={form.scheduledDate} onChange={set('scheduledDate')} />
            </Field>
            <Field label="Priority">
              <Select value={form.priority} onChange={set('priority')}>
                {[1, 2, 3].map(p => <option key={p} value={p}>{PRIORITY_META[p].label}</option>)}
              </Select>
            </Field>
            <Field label="Status">
              <Select value={form.status} onChange={set('status')}>
                {STATUSES.map(s => <option key={s} value={s}>{STATUS_META[s].label}</option>)}
              </Select>
            </Field>
            <Field label="Kind">
              <Select value={form.kind} onChange={set('kind')}>
                {[...new Set([...KIND_OPTIONS, form.kind])].map(k => <option key={k} value={k}>{(KIND_META[k] || { label: k }).label}</option>)}
              </Select>
            </Field>
            <Field label="Subject">
              <Select value={form.subjectId} onChange={set('subjectId')}>
                <option value="">No subject</option>
                {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
          </div>
          {!isNew && (task.conceptLabel || task.source === 'planner') && (
            <div className="flex flex-wrap gap-2 text-xs text-slate-500 dark:text-slate-400">
              {task.conceptLabel && <Badge tone="violet">Topic: {task.conceptLabel}</Badge>}
              {task.source === 'planner' && <Badge tone="blue">Auto-planned</Badge>}
            </div>
          )}
          {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        </form>
      </Modal>
      <ConfirmDialog open={open && confirmDelete} title="Delete task?"
        message={`"${task?.title || ''}" will be removed from your plan. This cannot be undone.`}
        loading={deleting} onConfirm={remove} onCancel={cancelDelete} />
    </>
  );
}
