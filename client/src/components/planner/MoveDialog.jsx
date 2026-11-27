import React, { useEffect, useState } from 'react';
import { Modal, Button, Field, Input, Select } from '../ui';
import { STATUSES, STATUS_META, todayISO, addDays } from './plannerUtils';

/** Keyboard / touch alternative to drag and drop: pick a day and a status. */
export default function MoveDialog({ open, task, onClose, onMove }) {
  const [date, setDate] = useState('');
  const [status, setStatus] = useState('todo');

  useEffect(() => {
    if (open && task) {
      setDate(task.scheduledDate || '');
      setStatus(task.status || 'todo');
    }
  }, [open, task]);

  if (!task) return null;
  const today = todayISO();

  const submit = e => {
    e.preventDefault();
    const patch = {};
    if ((date || null) !== (task.scheduledDate || null)) patch.scheduledDate = date || null;
    if (status !== task.status) patch.status = status;
    if (Object.keys(patch).length) onMove(task, patch);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title="Move task" size="sm"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="move-form">Move</Button>
      </>}>
      <form id="move-form" onSubmit={submit} className="space-y-3">
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 line-clamp-2">{task.title}</p>
        <Field label="Day" hint="Empty = unscheduled">
          <Input type="date" value={date} onChange={e => setDate(e.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-1.5" aria-label="Quick dates">
          {[['Today', today], ['Tomorrow', addDays(today, 1)], ['In a week', addDays(today, 7)]].map(([label, d]) => (
            <Button key={label} size="xs" variant={date === d ? 'primary' : 'secondary'} onClick={() => setDate(d)}>{label}</Button>
          ))}
          <Button size="xs" variant={!date ? 'primary' : 'secondary'} onClick={() => setDate('')}>Unscheduled</Button>
        </div>
        <Field label="Status">
          <Select value={status} onChange={e => setStatus(e.target.value)}>
            {STATUSES.map(s => <option key={s} value={s}>{STATUS_META[s].label}</option>)}
          </Select>
        </Field>
      </form>
    </Modal>
  );
}
