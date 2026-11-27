import React, { useEffect, useState } from 'react';
import { exams as examsApi } from '../../services/api';
import { Modal, Button, Field, Input, Textarea } from '../ui';
import { useToast } from '../Toast';
import { addDays, todayISO } from './plannerUtils';

/** Create an exam. onCreated(exam) */
export default function ExamModal({ open, onClose, onCreated, subjects = [] }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [examDate, setExamDate] = useState('');
  const [subjectIds, setSubjectIds] = useState([]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setName(''); setExamDate(addDays(todayISO(), 21)); setSubjectIds([]); setNotes(''); setError('');
  }, [open]);

  const toggle = id => setSubjectIds(ids => (ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]));

  const submit = async e => {
    e.preventDefault();
    if (!name.trim()) { setError('Name the exam.'); return; }
    if (!examDate) { setError('Pick the exam date.'); return; }
    setSaving(true);
    setError('');
    try {
      const { exam } = await examsApi.create({ name: name.trim(), examDate, subjectIds, notes: notes.trim() || undefined });
      toast.success(`Exam "${exam.name}" added`);
      onCreated?.(exam);
      onClose?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add an exam"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="exam-form" loading={saving}>Add exam</Button>
      </>}>
      <form id="exam-form" onSubmit={submit} className="space-y-3" noValidate>
        <Field label="Exam name">
          <Input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Operating Systems final" maxLength={200} required />
        </Field>
        <Field label="Exam date">
          <Input type="date" value={examDate} min={todayISO()} onChange={e => setExamDate(e.target.value)} required />
        </Field>
        {subjects.length > 0 && (
          <fieldset>
            <legend className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Subjects covered</legend>
            <div className="flex flex-wrap gap-2">
              {subjects.map(s => (
                <label key={s.id} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm text-slate-700 dark:text-slate-200 cursor-pointer has-[:checked]:border-[#3555F5] has-[:checked]:bg-[#3555F5]/5">
                  <input type="checkbox" checked={subjectIds.includes(s.id)} onChange={() => toggle(s.id)} className="rounded text-[#3555F5] focus:ring-[#3555F5]" />
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color || '#94A3B8' }} aria-hidden />
                  {s.name}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <Field label="Notes (optional)">
          <Textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Format, allowed materials, room…" />
        </Field>
        {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
      </form>
    </Modal>
  );
}
