// Legend + "Add concept" modal for the knowledge graph.
import React, { useEffect, useState } from 'react';
import { concepts } from '../../services/api';
import { useToast } from '../Toast';
import { Button, Field, Input, Modal, Select, Textarea, masteryTone } from '../ui';

const STATUSES = [
  masteryTone(0, 0),
  masteryTone(30, 1),
  masteryTone(65, 1),
  masteryTone(90, 1),
];
const RANGES = { New: 'no evidence', Weak: '< 50%', Learning: '50–79%', Mastered: '≥ 80%' };

export function GraphLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600 dark:text-slate-300" aria-label="Legend">
      {STATUSES.map(s => (
        <span key={s.label} className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full" style={{ backgroundColor: s.color }} aria-hidden />
          <span className="font-semibold">{s.label}</span>
          <span className="text-slate-400">{RANGES[s.label]}</span>
        </span>
      ))}
      <span className="inline-flex items-center gap-1.5">
        <svg width="34" height="10" aria-hidden><line x1="1" y1="5" x2="26" y2="5" strokeWidth="1.5" className="stroke-slate-400" /><path d="M26,1 L33,5 L26,9 z" className="fill-slate-400" /></svg>
        prerequisite → concept
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="w-2 h-2 rounded-full bg-slate-400" aria-hidden /><span className="w-3.5 h-3.5 rounded-full bg-slate-400" aria-hidden />
        size = evidence
      </span>
    </div>
  );
}

export function AddConceptModal({ open, onClose, subjects, defaultSubjectId, onCreated }) {
  const toast = useToast();
  const [form, setForm] = useState({ label: '', subjectId: '', description: '' });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (open) { setForm({ label: '', subjectId: defaultSubjectId || '', description: '' }); setErr(''); }
  }, [open, defaultSubjectId]);

  const save = async e => {
    e?.preventDefault();
    if (!form.label.trim()) { setErr('Give the concept a name.'); return; }
    setSaving(true);
    try {
      const res = await concepts.create({
        label: form.label.trim(),
        subjectId: form.subjectId ? Number(form.subjectId) : undefined,
        description: form.description.trim() || undefined,
      });
      toast.success(`Added "${res.concept.label}"`);
      onCreated(res.concept);
    } catch (error) {
      if (error.status === 409) setErr(error.message || 'A concept with this name already exists.');
      else toast.error(error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add a concept"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving}>Add concept</Button></>}>
      <form onSubmit={save} className="space-y-3">
        <Field label="Name" error={err}>
          <Input value={form.label} onChange={e => setForm(f => ({ ...f, label: e.target.value }))} maxLength={200} required placeholder="e.g. Eigenvalues" />
        </Field>
        <Field label="Subject">
          <Select value={form.subjectId} onChange={e => setForm(f => ({ ...f, subjectId: e.target.value }))}>
            <option value="">No subject</option>
            {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
        <Field label="Description (optional)">
          <Textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} rows={3} maxLength={2000} />
        </Field>
      </form>
    </Modal>
  );
}
