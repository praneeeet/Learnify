// Drag-and-drop + click upload area with subject / kind pickers. Uploads files one after another.
import React, { useEffect, useRef, useState } from 'react';
import { UploadCloud, FileUp, CheckCircle2, AlertTriangle, Loader2 } from 'lucide-react';
import { materials as materialsApi } from '../../services/api';
import { useToast } from '../Toast';
import { Button, Field, Select, cx } from '../ui';
import { ACCEPT, MAX_UPLOAD_BYTES, MAX_UPLOAD_MB, formatBytes, isAllowedFile } from './materialMeta';

let uid = 0;

export default function UploadZone({ subjects, defaultSubjectId = '', onUploaded }) {
  const toast = useToast();
  const inputRef = useRef(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [subjectId, setSubjectId] = useState(defaultSubjectId);
  const [kind, setKind] = useState('material');
  const [queue, setQueue] = useState([]); // {key, name, size, status: 'uploading'|'done'|'error', error}
  const busy = queue.some(q => q.status === 'uploading' || q.status === 'waiting');

  useEffect(() => { setSubjectId(defaultSubjectId); }, [defaultSubjectId]);

  const setItem = (key, patch) => setQueue(q => q.map(x => (x.key === key ? { ...x, ...patch } : x)));

  async function handleFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const rejected = [];
    const accepted = [];
    for (const f of files) {
      if (!isAllowedFile(f.name)) rejected.push(`${f.name}: unsupported file type`);
      else if (f.size > MAX_UPLOAD_BYTES) rejected.push(`${f.name}: larger than ${MAX_UPLOAD_MB} MB (${formatBytes(f.size)})`);
      else if (f.size === 0) rejected.push(`${f.name}: file is empty`);
      else accepted.push({ key: ++uid, file: f, name: f.name, size: f.size, status: 'waiting' });
    }
    if (rejected.length) toast.error(rejected.length === 1 ? rejected[0] : `${rejected.length} files skipped — ${rejected.join('; ')}`);
    if (!accepted.length) return;
    setQueue(q => [...q.filter(x => x.status !== 'done'), ...accepted.map(({ file, ...rest }) => rest)]);
    let ok = 0;
    for (const item of accepted) {
      setItem(item.key, { status: 'uploading' });
      try {
        const { material } = await materialsApi.upload(item.file, { subjectId: subjectId || undefined, kind });
        setItem(item.key, { status: 'done' });
        onUploaded?.(material);
        ok += 1;
      } catch (err) {
        setItem(item.key, { status: 'error', error: err.message });
        toast.error(`${item.name}: ${err.message}`);
      }
    }
    if (ok) toast.success(ok === 1 ? 'Uploaded — Learnify is reading it now.' : `${ok} files uploaded — Learnify is reading them now.`);
    // Clear finished rows after a moment, keep errors visible
    setTimeout(() => setQueue(q => q.filter(x => x.status !== 'done')), 4000);
  }

  const onDragEnter = e => {
    if (!Array.from(e.dataTransfer?.types || []).includes('Files')) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  };
  const onDragOver = e => {
    if (!Array.from(e.dataTransfer?.types || []).includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };
  const onDrop = e => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    handleFiles(e.dataTransfer?.files);
  };

  return (
    <div className="space-y-3">
      <div
        onDragEnter={onDragEnter} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}
        className={cx('rounded-3xl border-2 border-dashed p-6 sm:p-8 text-center transition-colors',
          dragging ? 'border-[#3555F5] bg-blue-50/60 dark:bg-blue-950/30' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900')}>
        <input ref={inputRef} type="file" multiple accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden
          onChange={e => { handleFiles(e.target.files); e.target.value = ''; }} />
        <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950 text-[#3555F5] flex items-center justify-center mx-auto mb-3">
          <UploadCloud className="w-6 h-6" aria-hidden />
        </div>
        <p className="font-bold text-slate-800 dark:text-slate-100 text-sm">
          {dragging ? 'Drop to upload' : 'Drag files here, or choose them from your device'}
        </p>
        <p className="text-slate-400 text-xs mt-1">PDF, Word, PowerPoint, Markdown, text, LaTeX, CSV and code — up to {MAX_UPLOAD_MB} MB each</p>
        <Button className="mt-4" icon={FileUp} onClick={() => inputRef.current?.click()} loading={busy}>
          {busy ? 'Uploading…' : 'Choose files'}
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Subject for new uploads">
          <Select value={subjectId} onChange={e => setSubjectId(e.target.value)}>
            <option value="">No subject</option>
            {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
        <Field label="Upload as" hint={kind === 'syllabus' ? 'A syllabus tells Learnify which topics your exam covers.' : undefined}>
          <Select value={kind} onChange={e => setKind(e.target.value)}>
            <option value="material">Study material (notes, slides, readings)</option>
            <option value="syllabus">Syllabus / course outline</option>
          </Select>
        </Field>
      </div>

      {queue.length > 0 && (
        <ul className="space-y-1.5" aria-label="Uploads">
          {queue.map(q => (
            <li key={q.key} className="flex items-center gap-2 text-xs rounded-xl px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
              {q.status === 'done' ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden />
                : q.status === 'error' ? <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" aria-hidden />
                : <Loader2 className={cx('w-4 h-4 text-[#3555F5] shrink-0', q.status === 'uploading' && 'animate-spin')} aria-hidden />}
              <span className="truncate font-medium text-slate-700 dark:text-slate-200">{q.name}</span>
              <span className="text-slate-400 shrink-0">{formatBytes(q.size)}</span>
              <span className={cx('ml-auto shrink-0', q.status === 'error' ? 'text-rose-600' : 'text-slate-400')}>
                {q.status === 'waiting' ? 'Waiting' : q.status === 'uploading' ? 'Uploading…' : q.status === 'done' ? 'Uploaded' : (q.error || 'Failed')}
              </span>
              {q.status === 'error' && (
                <button type="button" className="text-slate-400 hover:text-slate-700 dark:hover:text-white shrink-0 underline"
                  onClick={() => setQueue(list => list.filter(x => x.key !== q.key))}>Dismiss</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
