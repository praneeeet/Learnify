// Block editor for one note: title/subject, inline blocks with keyboard + drag reordering, debounced autosave,
// AI summary / flashcards, Markdown export and print.
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft, Check, Loader2, AlertTriangle, MoreHorizontal, Sparkles, Layers, Download, Printer, Eye, Pencil, Trash2, Plus,
} from 'lucide-react';
import { notes as notesApi } from '../../services/api';
import { useToast } from '../Toast';
import Markdown from '../Markdown';
import { Button, ConfirmDialog, ErrorState, PageLoader, Select, cx, timeAgo } from '../ui';
import Menu from '../materials/Menu';
import ActionNotice from '../reader/ActionNotice';
import Block from './Block';
import { MD_SHORTCUTS, blocksToMarkdown, downloadText, nextTypeAfter, slugify } from './blockTypes';

const SAVE_DELAY = 800;
const byOrder = (a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0);

function SaveIndicator({ state, onRetry }) {
  if (state === 'saving') return <span className="inline-flex items-center gap-1 text-xs text-slate-400"><Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> Saving…</span>;
  if (state === 'unsaved') return <span className="text-xs text-slate-400">Unsaved changes</span>;
  if (state === 'error') {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-rose-600">
        <AlertTriangle className="w-3.5 h-3.5" aria-hidden /> Couldn't save
        <button type="button" onClick={onRetry} className="font-bold underline">Retry</button>
      </span>
    );
  }
  return <span className="inline-flex items-center gap-1 text-xs text-slate-400"><Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden /> Saved</span>;
}

function PreviewBlock({ b, onToggle }) {
  const text = b.text || '';
  switch (b.type) {
    case 'h1': return <h2 className="text-2xl font-bold text-slate-900 dark:text-white mt-4">{text}</h2>;
    case 'h2': return <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-3">{text}</h3>;
    case 'bullet': return <div className="flex gap-2"><span className="text-slate-400" aria-hidden>•</span><Markdown text={text} className="flex-1 [&_p]:my-0" /></div>;
    case 'todo':
      return (
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={Boolean(b.done)} onChange={onToggle} className="mt-1 w-4 h-4 accent-[#3555F5]" />
          <span className={cx('text-sm', b.done && 'line-through text-slate-400')}>{text}</span>
        </label>
      );
    case 'callout': return <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900 rounded-xl px-3 py-1"><Markdown text={text} /></div>;
    case 'quote': return <blockquote className="border-l-4 border-slate-300 dark:border-slate-600 pl-3 italic"><Markdown text={text} /></blockquote>;
    case 'code': return <pre className="bg-slate-900 text-slate-100 rounded-xl p-3 text-xs overflow-x-auto"><code>{text}</code></pre>;
    default: return text.trim() ? <Markdown text={text} /> : <div className="h-4" aria-hidden />;
  }
}

export default function NoteEditor({ noteId, subjects, onMeta, onDeleted, onBack }) {
  const toast = useToast();
  const [state, setState] = useState({ loading: true, error: null, updatedAt: null });
  const [title, setTitle] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [blocks, setBlocks] = useState([]);
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const [saveState, setSaveState] = useState('saved');
  const [preview, setPreview] = useState(false);
  const [aiBusy, setAiBusy] = useState(null);
  const [notice, setNotice] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [adding, setAdding] = useState(false);
  const inputs = useRef(new Map());
  const focusReq = useRef(null); // {id, pos: 'start'|'end'|number, handle?}
  const onMetaRef = useRef(onMeta);
  onMetaRef.current = onMeta;

  // ------------------------------------------------------------ load
  const load = useCallback(async () => {
    setState(s => ({ ...s, loading: true, error: null }));
    try {
      const { note } = await notesApi.get(noteId);
      setTitle(note.title || '');
      setSubjectId(note.subjectId ? String(note.subjectId) : '');
      setBlocks([...(note.blocks || [])].sort(byOrder));
      setState({ loading: false, error: null, updatedAt: note.updatedAt });
    } catch (err) {
      setState({ loading: false, error: err, updatedAt: null });
    }
  }, [noteId]);
  useEffect(() => { load(); }, [load]);

  // ------------------------------------------------------------ autosave
  const pending = useRef(new Map()); // 'note' | blockId -> patch
  const timers = useRef(new Map());
  const inflight = useRef(0);
  const failed = useRef(false);
  const updateStatus = useCallback(() => {
    setSaveState(failed.current ? 'error' : inflight.current > 0 ? 'saving' : pending.current.size ? 'unsaved' : 'saved');
  }, []);

  const chains = useRef(new Map()); // key -> promise of the last save, so saves for one key never overlap
  const send = useCallback(key => {
    clearTimeout(timers.current.get(key));
    timers.current.delete(key);
    const run = async () => {
      const patch = pending.current.get(key); // latest merged patch at the time this save starts
      if (!patch) return;
      pending.current.delete(key);
      inflight.current += 1;
      updateStatus();
      try {
        if (key === 'note') {
          const { note } = await notesApi.update(noteId, patch);
          if (note) onMetaRef.current?.(note);
        } else {
          await notesApi.updateBlock(noteId, key, patch);
        }
        failed.current = false;
        setState(s => ({ ...s, updatedAt: new Date().toISOString() }));
      } catch (err) {
        if (err.status !== 404) {
          pending.current.set(key, { ...patch, ...(pending.current.get(key) || {}) });
          if (!failed.current) toast.error(`Could not save: ${err.message}`);
          failed.current = true;
        }
      } finally {
        inflight.current -= 1;
        updateStatus();
      }
    };
    const p = (chains.current.get(key) || Promise.resolve()).then(run);
    chains.current.set(key, p.catch(() => {}));
    return p;
  }, [noteId, toast, updateStatus]);

  const queue = useCallback((key, patch, delay = SAVE_DELAY) => {
    pending.current.set(key, { ...(pending.current.get(key) || {}), ...patch });
    clearTimeout(timers.current.get(key));
    timers.current.set(key, setTimeout(() => send(key), delay));
    updateStatus();
  }, [send, updateStatus]);

  const flushAll = useCallback(() => {
    failed.current = false;
    return Promise.all([...pending.current.keys()].map(k => send(k)));
  }, [send]);

  const cancelPending = useCallback(key => {
    clearTimeout(timers.current.get(key));
    timers.current.delete(key);
    pending.current.delete(key);
    updateStatus();
  }, [updateStatus]);

  // Save on leave
  useEffect(() => {
    const onUnload = e => {
      if (pending.current.size || inflight.current) { flushAll(); e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => { window.removeEventListener('beforeunload', onUnload); flushAll(); };
  }, [flushAll]);

  // ------------------------------------------------------------ focus management
  useLayoutEffect(() => {
    const req = focusReq.current;
    if (!req) return;
    focusReq.current = null;
    if (req.handle) {
      document.querySelector(`[data-block-id="${req.id}"] button`)?.focus();
      return;
    }
    const el = inputs.current.get(req.id);
    if (!el) return;
    el.focus();
    const pos = req.pos === 'start' ? 0 : req.pos === 'end' ? el.value.length : Math.min(req.pos, el.value.length);
    el.setSelectionRange(pos, pos);
  });
  const registerInput = useCallback((id, el) => { if (el) inputs.current.set(id, el); else inputs.current.delete(id); }, []);
  const focusInput = (id, pos) => {
    const el = inputs.current.get(id);
    if (!el) return;
    el.focus();
    const p = pos === 'start' ? 0 : el.value.length;
    el.setSelectionRange(p, p);
  };

  // ------------------------------------------------------------ block operations
  const patchLocal = (id, patch) => setBlocks(bs => bs.map(x => (x.id === id ? { ...x, ...patch } : x)));

  const insertAfter = useCallback(async (index, type = 'text', text = '', keepText) => {
    const prev = index >= 0 ? blocksRef.current[index] : null;
    if (prev && keepText !== undefined && keepText !== prev.text) {
      patchLocal(prev.id, { text: keepText });
      queue(prev.id, { text: keepText }, 0);
    }
    setAdding(true);
    try {
      const { block } = await notesApi.addBlock(noteId, { type, text, ...(prev ? { afterBlockId: prev.id } : {}) });
      setBlocks(bs => {
        const i = prev ? bs.findIndex(x => x.id === prev.id) : bs.length - 1;
        const next = [...bs];
        next.splice(i + 1, 0, block);
        return next;
      });
      focusReq.current = { id: block.id, pos: 'start' };
    } catch (err) {
      if (prev && keepText !== undefined) { patchLocal(prev.id, { text: prev.text }); queue(prev.id, { text: prev.text }, 0); }
      toast.error(err);
    } finally {
      setAdding(false);
    }
  }, [noteId, queue, toast]);

  const removeBlock = useCallback(async index => {
    const bs = blocksRef.current;
    const b = bs[index];
    if (!b) return;
    cancelPending(b.id);
    const neighbour = bs[index - 1] || bs[index + 1];
    setBlocks(list => list.filter(x => x.id !== b.id));
    if (neighbour) focusReq.current = { id: neighbour.id, pos: index > 0 ? 'end' : 'start' };
    try {
      await notesApi.removeBlock(noteId, b.id);
    } catch (err) {
      if (err.status !== 404) {
        setBlocks(list => { const n = [...list]; n.splice(Math.min(index, n.length), 0, b); return n; });
        toast.error(err);
      }
    }
  }, [noteId, cancelPending, toast]);

  const changeType = useCallback((index, type) => {
    const b = blocksRef.current[index];
    if (!b || b.type === type) return;
    patchLocal(b.id, { type });
    queue(b.id, { type }, 0);
    const el = inputs.current.get(b.id);
    focusReq.current = { id: b.id, pos: el ? el.selectionStart : 'end' };
  }, [queue]);

  const toggleDone = useCallback(index => {
    const b = blocksRef.current[index];
    if (!b) return;
    patchLocal(b.id, { done: !b.done });
    queue(b.id, { done: !b.done }, 0);
  }, [queue]);

  const applyOrder = useCallback(async (next, prevList) => {
    setBlocks(next);
    try {
      await notesApi.reorder(noteId, next.map(b => b.id));
    } catch (err) {
      setBlocks(prevList);
      toast.error(`Could not reorder: ${err.message}`);
    }
  }, [noteId, toast]);

  const move = useCallback((index, dir, fromHandle = false) => {
    const bs = blocksRef.current;
    const j = index + dir;
    if (j < 0 || j >= bs.length) return;
    const next = [...bs];
    const [item] = next.splice(index, 1);
    next.splice(j, 0, item);
    const el = inputs.current.get(item.id);
    focusReq.current = fromHandle ? { id: item.id, handle: true } : { id: item.id, pos: el ? el.selectionStart : 'end' };
    applyOrder(next, bs);
  }, [applyOrder]);

  const onText = useCallback((index, value) => {
    const b = blocksRef.current[index];
    if (!b) return;
    if (b.type === 'text') {
      for (const s of MD_SHORTCUTS) {
        const m = value.match(s.re);
        if (m && !(b.text || '').match(s.re)) {
          const text = value.slice(m[0].length);
          patchLocal(b.id, { type: s.type, text });
          queue(b.id, { type: s.type, text }, 0);
          focusReq.current = { id: b.id, pos: 'start' };
          return;
        }
      }
    }
    patchLocal(b.id, { text: value });
    queue(b.id, { text: value });
  }, [queue]);

  const onKeyDown = useCallback((e, index) => {
    const bs = blocksRef.current;
    const b = bs[index];
    const el = e.currentTarget;
    if (!b) return;
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      move(index, e.key === 'ArrowUp' ? -1 : 1);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      if (b.type === 'code' && !(e.ctrlKey || e.metaKey)) return; // newline inside code
      e.preventDefault();
      if ((b.type === 'bullet' || b.type === 'todo') && !b.text) { changeType(index, 'text'); return; }
      const text = b.text || '';
      insertAfter(index, nextTypeAfter(b.type), text.slice(el.selectionEnd), text.slice(0, el.selectionStart));
      return;
    }
    const atStart = el.selectionStart === 0 && el.selectionEnd === 0;
    if (e.key === 'Backspace' && atStart) {
      if (!b.text && bs.length > 1) { e.preventDefault(); removeBlock(index); return; }
      if (b.text && b.type !== 'text') { e.preventDefault(); changeType(index, 'text'); }
      return;
    }
    if (e.key === 'ArrowUp' && atStart && index > 0) {
      e.preventDefault();
      focusInput(bs[index - 1].id, 'end');
    } else if (e.key === 'ArrowDown' && el.selectionStart === el.value.length && el.selectionEnd === el.value.length && index < bs.length - 1) {
      e.preventDefault();
      focusInput(bs[index + 1].id, 'start');
    }
  }, [move, changeType, insertAfter, removeBlock]);

  // ------------------------------------------------------------ drag and drop (HTML5)
  const [drag, setDrag] = useState({ from: null, over: null, after: false });
  const [handleId, setHandleId] = useState(null);
  useEffect(() => {
    if (handleId == null) return undefined;
    // Releasing the handle without dragging; a real drag ends in onDragEnd instead
    const up = () => setHandleId(null);
    document.addEventListener('mouseup', up);
    document.addEventListener('touchend', up);
    return () => { document.removeEventListener('mouseup', up); document.removeEventListener('touchend', up); };
  }, [handleId]);

  const onDragStart = (e, index) => {
    if (e.target !== e.currentTarget) return; // dragging selected text inside a block, not the block itself
    if (blocksRef.current[index]?.id !== handleId) { e.preventDefault(); return; }
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', String(blocksRef.current[index].id)); } catch { /* IE */ }
    setDrag({ from: index, over: null, after: false });
  };
  const onDragOver = (e, index) => {
    if (drag.from == null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const r = e.currentTarget.getBoundingClientRect();
    const after = e.clientY > r.top + r.height / 2;
    if (drag.over !== index || drag.after !== after) setDrag(d => ({ ...d, over: index, after }));
  };
  const onDrop = (e, index) => {
    if (drag.from == null) return;
    e.preventDefault();
    const from = drag.from;
    let to = drag.after ? index + 1 : index;
    if (from < to) to -= 1;
    setDrag({ from: null, over: null, after: false });
    setHandleId(null);
    if (to === from) return;
    const bs = blocksRef.current;
    const next = [...bs];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    applyOrder(next, bs);
  };
  const onDragEnd = () => { setDrag({ from: null, over: null, after: false }); setHandleId(null); };

  // ------------------------------------------------------------ title / subject
  const onTitle = value => {
    setTitle(value);
    if (value.trim()) queue('note', { title: value.trim() });
  };
  const onTitleBlur = () => {
    if (!title.trim()) { setTitle('Untitled note'); queue('note', { title: 'Untitled note' }, 0); }
  };
  const onSubject = value => {
    setSubjectId(value);
    queue('note', { subjectId: value ? Number(value) : null }, 0);
  };

  // ------------------------------------------------------------ AI + export
  async function summarise() {
    setAiBusy('summary');
    try {
      await flushAll();
      const { block } = await notesApi.summarize(noteId);
      if (block) setBlocks(bs => [block, ...bs.filter(x => x.id !== block.id)]);
      toast.success('Summary added at the top of the note');
    } catch (err) {
      toast.error(err.status === 503 ? 'The AI tutor is not available right now (no AI key configured).' : err);
    } finally {
      setAiBusy(null);
    }
  }
  async function makeCards() {
    setAiBusy('cards');
    try {
      await flushAll();
      const { count, cards } = await notesApi.flashcards(noteId);
      const n = count ?? cards?.length ?? 0;
      setNotice({ id: Date.now(), message: n ? `Created ${n} flashcard${n === 1 ? '' : 's'} from this note.` : 'No new flashcards — add more content first.', link: n ? { to: '/practice?tab=flashcards', label: 'Review cards' } : null });
    } catch (err) {
      toast.error(err.status === 503 ? 'The AI tutor is not available right now (no AI key configured).' : err);
    } finally {
      setAiBusy(null);
    }
  }
  const exportMd = () => downloadText(`${slugify(title)}.md`, blocksToMarkdown(title, blocksRef.current));

  async function doDelete() {
    setDeleting(true);
    try {
      [...pending.current.keys()].forEach(cancelPending);
      await notesApi.remove(noteId);
      toast.success('Note deleted');
      setConfirmDelete(false);
      onDeleted?.(noteId);
    } catch (err) {
      toast.error(err);
    } finally {
      setDeleting(false);
    }
  }
  const closeConfirm = useCallback(() => setConfirmDelete(false), []);
  const dismissNotice = useCallback(() => setNotice(null), []);

  // ------------------------------------------------------------ render
  if (state.loading && !title && !blocks.length) return <PageLoader label="Opening note…" />;
  if (state.error) {
    return (
      <div className="p-4 space-y-3">
        {onBack && <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={onBack} className="lg:hidden">All notes</Button>}
        <ErrorState error={state.error.status === 404 ? new Error('This note no longer exists.') : state.error} onRetry={state.error.status === 404 ? undefined : load} />
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-0">
      <div className="flex items-center gap-2 flex-wrap px-4 sm:px-6 pt-4 pb-2 border-b border-slate-100 dark:border-slate-800 print:hidden">
        {onBack && <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={onBack} className="lg:hidden -ml-2">Notes</Button>}
        <SaveIndicator state={saveState} onRetry={flushAll} />
        {state.updatedAt && saveState === 'saved' && <span className="text-[11px] text-slate-400 hidden sm:inline">· edited {timeAgo(state.updatedAt)}</span>}
        <div className="ml-auto flex items-center gap-1.5">
          <Button size="sm" variant="secondary" icon={Sparkles} loading={aiBusy === 'summary'} disabled={Boolean(aiBusy) || !blocks.length} onClick={summarise}>
            <span className="hidden sm:inline">Summarise</span>
          </Button>
          <Button size="sm" variant="secondary" icon={Layers} loading={aiBusy === 'cards'} disabled={Boolean(aiBusy) || !blocks.length} onClick={makeCards}>
            <span className="hidden sm:inline">Make flashcards</span>
          </Button>
          <Button size="sm" variant="ghost" icon={preview ? Pencil : Eye} onClick={() => setPreview(p => !p)} aria-pressed={preview}>
            <span className="hidden sm:inline">{preview ? 'Edit' : 'Preview'}</span>
          </Button>
          <Menu label="More note actions" icon={MoreHorizontal} items={[
            { label: 'Export as Markdown', icon: Download, onClick: exportMd },
            { label: 'Print', icon: Printer, onClick: () => window.print() },
            { label: 'Delete note', icon: Trash2, danger: true, onClick: () => setConfirmDelete(true) },
          ]} />
        </div>
      </div>

      <div className="px-4 sm:px-8 py-5 space-y-4">
        <div className="space-y-2">
          <label htmlFor={`note-title-${noteId}`} className="sr-only">Note title</label>
          <input id={`note-title-${noteId}`} value={title} onChange={e => onTitle(e.target.value)} onBlur={onTitleBlur} maxLength={255}
            placeholder="Untitled note"
            className="w-full bg-transparent border-0 p-0 text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white placeholder:text-slate-300 focus:outline-none focus:ring-0" />
          <div className="flex items-center gap-2 print:hidden">
            <label htmlFor={`note-subject-${noteId}`} className="text-xs font-semibold text-slate-500">Subject</label>
            <Select id={`note-subject-${noteId}`} value={subjectId} onChange={e => onSubject(e.target.value)} className="!w-auto !py-1 text-xs">
              <option value="">No subject</option>
              {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </div>
        </div>

        {preview ? (
          <div className="space-y-2">
            {blocks.length ? blocks.map((b, i) => <PreviewBlock key={b.id} b={b} onToggle={() => toggleDone(i)} />)
              : <p className="text-sm text-slate-400">This note is empty.</p>}
          </div>
        ) : (
          <div className="space-y-0.5" role="list" aria-label="Note blocks"
            onDragOver={e => { if (drag.from != null) e.preventDefault(); }}>
            {blocks.map((b, i) => (
              <div role="listitem" key={b.id}>
                <Block block={b} index={i} count={blocks.length} inputRef={registerInput}
                  onText={onText} onKeyDown={onKeyDown} onType={changeType} onToggle={toggleDone} onDelete={removeBlock} onMove={move}
                  draggable={handleId === b.id} dragging={drag.from === i}
                  dropHint={drag.from != null && drag.over === i ? (drag.after ? 'after' : 'before') : null}
                  onHandleDown={() => setHandleId(b.id)} onDragStart={onDragStart} onDragOver={onDragOver} onDrop={onDrop} onDragEnd={onDragEnd} />
              </div>
            ))}
            <button type="button" onClick={() => insertAfter(blocks.length - 1)} disabled={adding}
              className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-[#3555F5] px-2 py-1.5 rounded-lg print:hidden disabled:opacity-50">
              <Plus className="w-3.5 h-3.5" aria-hidden /> {blocks.length ? 'Add block' : 'Start writing'}
            </button>
            {blocks.length > 0 && (
              <p className="text-[11px] text-slate-400 px-2 print:hidden hidden sm:block">
                Enter: new block · Shift+Enter: line break · Backspace on an empty block: delete · Alt+↑/↓: move
              </p>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog open={confirmDelete} title="Delete note?" loading={deleting} onConfirm={doDelete} onCancel={closeConfirm}
        message={`“${title || 'Untitled note'}” and all its blocks will be deleted. This cannot be undone.`} />
      <ActionNotice notice={notice} onDismiss={dismissNotice} />
      <span className="sr-only" aria-live="polite">{saveState === 'saving' ? 'Saving' : saveState === 'error' ? 'Could not save' : ''}</span>
    </div>
  );
}
