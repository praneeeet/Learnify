// "Manage cards": filterable list with create / edit / delete and a link to each card's source.
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Pencil, Trash2, BookOpen, Search, Layers } from 'lucide-react';
import { flashcards } from '../../services/api';
import { useAsync } from '../../hooks/useAsync';
import { useToast } from '../Toast';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, Field, IconButton, Input, Modal, Select, Skeleton, Textarea } from '../ui';
import { conceptsFor } from './useStudyOptions';
import { useStableCallback } from './shared';

export default function FlashcardManager({ options, subjectId, conceptId, createOpen, onCreateClose }) {
  const toast = useToast();
  const [filterSubject, setFilterSubject] = useState(subjectId || '');
  const [filterConcept, setFilterConcept] = useState(conceptId || '');
  const [q, setQ] = useState('');
  const [dueOnly, setDueOnly] = useState(false);
  const [editing, setEditing] = useState(null); // card | {} for new
  const [deleting, setDeleting] = useState(null);
  const [deletePending, setDeletePending] = useState(false);

  const { data, error, loading, reload, setData } = useAsync(
    () => flashcards.list({ subjectId: filterSubject || undefined, conceptId: filterConcept || undefined, due: dueOnly ? 1 : undefined, limit: 500 }),
    [filterSubject, filterConcept, dueOnly],
  );

  useEffect(() => { if (createOpen) setEditing({}); }, [createOpen]);

  const cards = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = data?.cards || [];
    if (!term) return list;
    return list.filter(c => `${c.front} ${c.back} ${c.conceptLabel || ''}`.toLowerCase().includes(term));
  }, [data, q]);

  const closeEditor = useStableCallback(() => { setEditing(null); onCreateClose?.(); });
  const cancelDelete = useStableCallback(() => setDeleting(null));

  const onSaved = (card, isNew) => {
    setData(d => {
      const list = d?.cards || [];
      return { ...d, cards: isNew ? [card, ...list] : list.map(c => (c.id === card.id ? card : c)), total: (d?.total || 0) + (isNew ? 1 : 0) };
    });
    toast.success(isNew ? 'Card created' : 'Card updated');
    closeEditor();
  };

  const confirmDelete = async () => {
    setDeletePending(true);
    try {
      await flashcards.remove(deleting.id);
      setData(d => ({ ...d, cards: (d?.cards || []).filter(c => c.id !== deleting.id), total: Math.max(0, (d?.total || 1) - 1) }));
      toast.success('Card deleted');
      setDeleting(null);
    } catch (err) {
      toast.error(err);
    } finally {
      setDeletePending(false);
    }
  };

  const conceptOptions = conceptsFor(options.concepts, filterSubject);

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_auto_auto] items-end">
          <Field label="Search cards">
            {id => (
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden />
                <Input id={id} value={q} onChange={e => setQ(e.target.value)} placeholder="Front, back or concept" className="pl-9" />
              </div>
            )}
          </Field>
          <Field label="Subject">
            <Select value={filterSubject} onChange={e => { setFilterSubject(e.target.value); setFilterConcept(''); }}>
              <option value="">All subjects</option>
              {options.subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Concept">
            <Select value={filterConcept} onChange={e => setFilterConcept(e.target.value)}>
              <option value="">All concepts</option>
              {conceptOptions.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </Select>
          </Field>
          <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300 pb-2">
            <input type="checkbox" checked={dueOnly} onChange={e => setDueOnly(e.target.checked)} className="rounded accent-[#3555F5]" />
            Due only
          </label>
          <Button icon={Plus} onClick={() => setEditing({})}>New card</Button>
        </div>
      </Card>

      {error ? <ErrorState error={error} onRetry={reload} />
        : loading && !data ? (
          <div className="space-y-2">{[0, 1, 2].map(i => <Skeleton key={i} className="h-20" />)}</div>
        ) : !cards.length ? (
          <Card>
            <EmptyState icon={Layers} title={data?.cards?.length ? 'No cards match your search' : 'No cards here yet'}
              description="Create a card, or upload materials to generate cards automatically."
              action={<Button icon={Plus} onClick={() => setEditing({})}>New card</Button>} />
          </Card>
        ) : (
          <>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {cards.length} card{cards.length === 1 ? '' : 's'}{data?.dueCount != null ? ` · ${data.dueCount} due` : ''}
            </p>
            <ul className="space-y-2">
              {cards.map(c => (
                <li key={c.id}>
                  <Card className="p-4 flex items-start gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm text-slate-900 dark:text-white break-words">{c.front}</p>
                      <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 break-words line-clamp-2">{c.back}</p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-2">
                        {c.isDue ? <Badge tone="amber">Due</Badge> : c.dueAt ? <Badge>Next {new Date(c.dueAt).toLocaleDateString()}</Badge> : null}
                        {c.subjectName && <Badge>{c.subjectName}</Badge>}
                        {c.conceptLabel && <Badge tone="blue">{c.conceptLabel}</Badge>}
                        {c.intervalDays > 0 && <Badge>Interval {Math.round(c.intervalDays)} d</Badge>}
                        {c.materialId && (
                          <Link to={`/materials/${c.materialId}${c.sourcePage ? `?page=${c.sourcePage}` : ''}`}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3555F5] hover:underline">
                            <BookOpen className="w-3 h-3" aria-hidden /> Source{c.sourcePage ? ` p. ${c.sourcePage}` : ''}
                          </Link>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0">
                      <IconButton icon={Pencil} label={`Edit card: ${c.front.slice(0, 40)}`} onClick={() => setEditing(c)} />
                      <IconButton icon={Trash2} label={`Delete card: ${c.front.slice(0, 40)}`} onClick={() => setDeleting(c)} className="hover:!text-rose-600" />
                    </div>
                  </Card>
                </li>
              ))}
            </ul>
          </>
        )}

      <CardEditor open={Boolean(editing)} card={editing} options={options} onClose={closeEditor} onSaved={onSaved}
        defaults={{ subjectId: filterSubject, conceptId: filterConcept }} />
      <ConfirmDialog open={Boolean(deleting)} title="Delete this card?" loading={deletePending}
        message={deleting ? `"${deleting.front.slice(0, 120)}" and its review history will be removed.` : ''}
        onConfirm={confirmDelete} onCancel={cancelDelete} />
    </div>
  );
}

function CardEditor({ open, card, options, onClose, onSaved, defaults }) {
  const toast = useToast();
  const isNew = !card?.id;
  const [form, setForm] = useState({ front: '', back: '', subjectId: '', conceptId: '' });
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setForm({
      front: card?.front || '',
      back: card?.back || '',
      subjectId: card?.subjectId ?? defaults?.subjectId ?? '',
      conceptId: card?.conceptId ?? defaults?.conceptId ?? '',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, card]);

  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  const save = async e => {
    e?.preventDefault();
    const errs = {};
    if (!form.front.trim()) errs.front = 'Write the question side.';
    if (!form.back.trim()) errs.back = 'Write the answer side.';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    const body = {
      front: form.front.trim(),
      back: form.back.trim(),
      subjectId: form.subjectId ? Number(form.subjectId) : null,
      conceptId: form.conceptId ? Number(form.conceptId) : null,
    };
    try {
      const res = isNew ? await flashcards.create(body) : await flashcards.update(card.id, body);
      onSaved(res.card, isNew);
    } catch (err) {
      toast.error(err);
    } finally {
      setSaving(false);
    }
  };

  const conceptOptions = conceptsFor(options.concepts, form.subjectId);

  return (
    <Modal open={open} onClose={onClose} title={isNew ? 'New flashcard' : 'Edit flashcard'}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={save} loading={saving}>{isNew ? 'Create card' : 'Save changes'}</Button>
      </>}>
      <form onSubmit={save} className="space-y-3">
        <Field label="Front (question)" error={errors.front}>
          <Textarea value={form.front} onChange={set('front')} rows={3} maxLength={2000} required />
        </Field>
        <Field label="Back (answer)" error={errors.back}>
          <Textarea value={form.back} onChange={set('back')} rows={4} maxLength={4000} required />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Subject">
            <Select value={form.subjectId} onChange={e => setForm(f => ({ ...f, subjectId: e.target.value, conceptId: '' }))}>
              <option value="">None</option>
              {options.subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Concept">
            <Select value={form.conceptId} onChange={set('conceptId')}>
              <option value="">None</option>
              {conceptOptions.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </Select>
          </Field>
        </div>
      </form>
    </Modal>
  );
}
