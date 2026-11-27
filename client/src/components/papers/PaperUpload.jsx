// Add a past paper: upload a file or paste its text, with title / year / subject.
import React, { useRef, useState } from 'react';
import { Upload, ClipboardPaste, FileUp } from 'lucide-react';
import { pastPapers } from '../../services/api';
import { useToast } from '../Toast';
import { Button, Card, Field, Input, Select, Tabs, Textarea } from '../ui';

const ACCEPT = '.pdf,.docx,.pptx,.txt,.md,image/*';
const MAX_MB = 25;

export default function PaperUpload({ subjects, onCreated }) {
  const toast = useToast();
  const [mode, setMode] = useState('file');
  const [form, setForm] = useState({ title: '', year: '', subjectId: '', text: '' });
  const [file, setFile] = useState(null);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState({});
  const fileRef = useRef(null);

  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  const pickFile = e => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > MAX_MB * 1024 * 1024) { toast.error(`That file is larger than ${MAX_MB} MB.`); e.target.value = ''; return; }
    setFile(f);
    if (!form.title) setForm(x => ({ ...x, title: f.name.replace(/\.[^.]+$/, '') }));
  };

  const submit = async e => {
    e.preventDefault();
    const errs = {};
    const year = form.year ? Number(form.year) : undefined;
    if (form.year && (!Number.isInteger(year) || year < 1950 || year > 2100)) errs.year = 'Enter a year like 2024.';
    if (mode === 'file' && !file) errs.file = 'Choose the paper file.';
    if (mode === 'text') {
      if (!form.title.trim()) errs.title = 'Give the paper a title.';
      if (form.text.trim().length < 40) errs.text = 'Paste the full paper text (questions with their marks).';
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setPending(true);
    try {
      const meta = { title: form.title.trim() || undefined, year, subjectId: form.subjectId ? Number(form.subjectId) : undefined };
      const res = mode === 'file'
        ? await pastPapers.upload(file, meta)
        : await pastPapers.createFromText({ ...meta, title: form.title.trim(), text: form.text.trim() });
      toast.success(mode === 'file' ? 'Paper uploaded — extracting questions…' : 'Paper added');
      setForm({ title: '', year: '', subjectId: form.subjectId, text: '' });
      setFile(null);
      if (fileRef.current) fileRef.current.value = '';
      onCreated(res.paper);
    } catch (err) {
      toast.error(err.code === 'ai_unavailable' || err.status === 503
        ? 'Extracting questions needs the AI service, which is not configured right now.'
        : err);
    } finally {
      setPending(false);
    }
  };

  return (
    <Card as="form" onSubmit={submit} className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold text-slate-900 dark:text-white flex items-center gap-2"><FileUp className="w-5 h-5 text-[#3555F5]" aria-hidden /> Add a past paper</h2>
        <Tabs value={mode} onChange={setMode} tabs={[{ value: 'file', label: 'Upload file', icon: Upload }, { value: 'text', label: 'Paste text', icon: ClipboardPaste }]} />
      </div>
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1.5fr]">
        <Field label={mode === 'text' ? 'Title' : 'Title (optional)'} error={errors.title}>
          <Input value={form.title} onChange={set('title')} maxLength={200} placeholder="e.g. Algorithms final" />
        </Field>
        <Field label="Year" error={errors.year}>
          <Input type="number" inputMode="numeric" min={1950} max={2100} value={form.year} onChange={set('year')} placeholder="2024" />
        </Field>
        <Field label="Subject">
          <Select value={form.subjectId} onChange={set('subjectId')}>
            <option value="">No subject</option>
            {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
      </div>
      {mode === 'file' ? (
        <Field label="Paper file" hint={`PDF, Word, PowerPoint, text or a photo · up to ${MAX_MB} MB`} error={errors.file}>
          <input ref={fileRef} type="file" accept={ACCEPT} onChange={pickFile}
            className="block w-full text-sm text-slate-600 dark:text-slate-300 file:mr-3 file:px-3 file:py-2 file:rounded-xl file:border-0 file:bg-[#3555F5] file:text-white file:font-semibold file:text-xs" />
        </Field>
      ) : (
        <Field label="Paper text" hint="Include question numbers and marks, e.g. “Q3 (8 marks) …”" error={errors.text}>
          <Textarea value={form.text} onChange={set('text')} rows={8} maxLength={100000} />
        </Field>
      )}
      <Button type="submit" icon={mode === 'file' ? Upload : ClipboardPaste} loading={pending}>{mode === 'file' ? 'Upload paper' : 'Add paper'}</Button>
    </Card>
  );
}
