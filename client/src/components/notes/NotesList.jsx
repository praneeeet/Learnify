// Notes sidebar: search, subject filter, list of notes.
import React from 'react';
import { Search, Plus, StickyNote } from 'lucide-react';
import { Button, EmptyState, ErrorState, Field, Input, Select, Skeleton, cx, timeAgo } from '../ui';

export default function NotesList({ notes, loading, error, onRetry, selectedId, onSelect, search, onSearch, subjectId, onSubject, subjects, onCreate, filtered }) {
  return (
    <div className="flex flex-col gap-3 min-h-0">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-bold text-slate-900 dark:text-white">All notes {notes && <span className="text-slate-400 text-sm font-semibold">({notes.length})</span>}</h2>
        <Button size="sm" icon={Plus} onClick={onCreate}>New note</Button>
      </div>
      <Field label="Search notes">
        {id => (
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden />
            <Input id={id} type="search" value={search} onChange={e => onSearch(e.target.value)} placeholder="Title or text…" className="pl-9" />
          </div>
        )}
      </Field>
      <Field label="Subject">
        <Select value={subjectId} onChange={e => onSubject(e.target.value)}>
          <option value="">All subjects</option>
          {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
      </Field>

      {error ? (
        <ErrorState error={error} onRetry={onRetry} />
      ) : loading && !notes ? (
        <div className="space-y-2">{[0, 1, 2].map(i => <Skeleton key={i} className="h-16 rounded-2xl" />)}</div>
      ) : !notes?.length ? (
        filtered
          ? <EmptyState icon={Search} title="No matching notes" description="Try a different search or subject." className="py-6" />
          : <EmptyState icon={StickyNote} title="No notes yet" description="Create a note, or clip passages from the reader." className="py-6"
              action={<Button size="sm" icon={Plus} onClick={onCreate}>New note</Button>} />
      ) : (
        <ul className={cx('space-y-1.5', loading && 'opacity-60')} aria-busy={loading} aria-label="Notes">
          {notes.map(n => {
            const active = String(n.id) === String(selectedId);
            return (
              <li key={n.id}>
                <button type="button" onClick={() => onSelect(n.id)} aria-current={active ? 'true' : undefined}
                  className={cx('w-full text-left rounded-2xl px-3 py-2.5 border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50',
                    active ? 'bg-blue-50 border-blue-200 dark:bg-blue-950/40 dark:border-blue-900'
                      : 'bg-white border-slate-200/70 hover:bg-slate-50 dark:bg-slate-900 dark:border-slate-800 dark:hover:bg-slate-800')}>
                  <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">{n.title || 'Untitled note'}</p>
                  {n.preview && <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">{n.preview}</p>}
                  <p className="text-[11px] text-slate-400 mt-1 flex items-center gap-1.5">
                    {n.subjectName && <span className="truncate max-w-[9rem]">{n.subjectName}</span>}
                    {n.subjectName && <span aria-hidden>·</span>}
                    <span>{timeAgo(n.updatedAt)}</span>
                  </p>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
