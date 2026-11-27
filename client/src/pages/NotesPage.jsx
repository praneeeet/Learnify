// Notes: searchable list + block editor (honours ?id and ?q).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { NotebookPen, StickyNote, Plus } from 'lucide-react';
import { notes as notesApi, subjects as subjectsApi } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { Button, Card, EmptyState, Field, Input, Modal, PageHeader, Select, cx } from '../components/ui';
import NotesList from '../components/notes/NotesList';
import NoteEditor from '../components/notes/NoteEditor';

function CreateNoteModal({ open, onClose, subjects, defaultSubjectId, onCreated }) {
  const toast = useToast();
  const { applyXp } = useAuth();
  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (open) { setTitle(''); setSubjectId(defaultSubjectId || ''); setError(''); } }, [open, defaultSubjectId]);

  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await notesApi.create({ title: title.trim() || 'Untitled note', subjectId: subjectId ? Number(subjectId) : undefined });
      applyXp(res.xp);
      onCreated(res.note);
      onClose();
    } catch (err) {
      setError(err.message);
      toast.error(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="New note"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="create-note-form" loading={saving} icon={Plus}>Create</Button>
      </>}>
      <form id="create-note-form" onSubmit={submit} className="space-y-3">
        <Field label="Title" error={error}>
          <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Week 3 — Thermodynamics" maxLength={255} />
        </Field>
        <Field label="Subject">
          <Select value={subjectId} onChange={e => setSubjectId(e.target.value)}>
            <option value="">No subject</option>
            {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </Field>
      </form>
    </Modal>
  );
}

export default function NotesPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('id');
  const q = params.get('q') || '';
  const paramSubject = params.get('subject') || params.get('subjectId') || '';
  const [search, setSearch] = useState(q);
  const [subjectId, setSubjectId] = useState(paramSubject);
  const [subjects, setSubjects] = useState([]);
  const [list, setList] = useState({ loading: true, error: null, notes: null });
  const [createOpen, setCreateOpen] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    const s = params.get('subject') || params.get('subjectId') || '';
    setSubjectId(s);
  }, [params]);

  useEffect(() => {
    subjectsApi.list().then(r => setSubjects(r.subjects || [])).catch(err => toast.error(`Could not load subjects: ${err.message}`));
  }, [toast]);

  // Search box <-> ?q (debounced)
  const pushedQ = useRef(params.get('q') || '');
  useEffect(() => {
    // Only follow ?q when it changed from outside (e.g. the global search), not from our own debounce
    const urlQ = params.get('q') || '';
    if (urlQ !== pushedQ.current) { pushedQ.current = urlQ; setSearch(urlQ); }
  }, [params]);
  useEffect(() => {
    const t = setTimeout(() => {
      const value = search.trim();
      if ((params.get('q') || '') === value) return;
      pushedQ.current = value;
      const next = new URLSearchParams(params);
      if (value) next.set('q', value); else next.delete('q');
      setParams(next, { replace: true });
    }, 300);
    return () => clearTimeout(t);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    const id = ++seq.current;
    setList(s => ({ ...s, loading: true, error: null }));
    try {
      const res = await notesApi.list({ q: q || undefined, subjectId: subjectId || undefined });
      if (id === seq.current) setList({ loading: false, error: null, notes: res.notes || [] });
    } catch (err) {
      if (id === seq.current) setList(s => ({ ...s, loading: false, error: err }));
    }
  }, [q, subjectId]);
  useEffect(() => { load(); }, [load]);

  const select = id => {
    const next = new URLSearchParams(params);
    if (id) next.set('id', String(id)); else next.delete('id');
    setParams(next);
  };

  const onCreated = note => {
    setList(s => ({ ...s, notes: [{ ...note, preview: '' }, ...(s.notes || []).filter(n => n.id !== note.id)] }));
    select(note.id);
  };
  const onMeta = useCallback(note => {
    setList(s => ({
      ...s,
      notes: (s.notes || []).map(n => (n.id === note.id ? { ...n, title: note.title, subjectId: note.subjectId, subjectName: note.subjectName, updatedAt: note.updatedAt || n.updatedAt } : n)),
    }));
  }, []);
  const onDeleted = id => {
    setList(s => ({ ...s, notes: (s.notes || []).filter(n => String(n.id) !== String(id)) }));
    select(null);
  };
  const closeCreate = useCallback(() => setCreateOpen(false), []);
  const onBack = useCallback(() => {
    const next = new URLSearchParams(params);
    next.delete('id');
    setParams(next);
    load();
  }, [params, setParams, load]);

  return (
    <div className="animate-fade-in">
      <div className="print:hidden">
        <PageHeader icon={NotebookPen} title="Notes" subtitle="Write in blocks, clip from your materials, and turn notes into summaries and flashcards." />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[300px_minmax(0,1fr)] gap-6 items-start">
        <aside className={cx('print:hidden', selectedId ? 'hidden lg:block' : 'block')} aria-label="Notes list">
          <NotesList notes={list.notes} loading={list.loading} error={list.error} onRetry={load} selectedId={selectedId} onSelect={select}
            search={search} onSearch={setSearch} subjectId={subjectId} onSubject={setSubjectId} subjects={subjects}
            onCreate={() => setCreateOpen(true)} filtered={Boolean(q || subjectId)} />
        </aside>
        <Card className={cx('min-w-0 print:border-0 print:shadow-none', selectedId ? 'block' : 'hidden lg:block')}>
          {selectedId ? (
            <NoteEditor key={selectedId} noteId={Number(selectedId)} subjects={subjects} onMeta={onMeta} onDeleted={onDeleted} onBack={onBack} />
          ) : (
            <EmptyState icon={StickyNote} title="Pick a note" description="Choose a note on the left or start a new one."
              action={<Button size="sm" icon={Plus} onClick={() => setCreateOpen(true)}>New note</Button>} />
          )}
        </Card>
      </div>
      <CreateNoteModal open={createOpen} onClose={closeCreate} subjects={subjects} defaultSubjectId={subjectId} onCreated={onCreated} />
    </div>
  );
}
