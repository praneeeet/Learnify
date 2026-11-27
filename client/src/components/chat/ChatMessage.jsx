// One chat message. Assistant answers render Markdown with clickable [S#] citations and per-answer actions.
import React, { useState } from 'react';
import { Copy, CalendarPlus, Layers, AlertTriangle, RotateCcw, Check } from 'lucide-react';
import Markdown from '../Markdown';
import { Badge, cx } from '../ui';

const actionCls = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50';

export default function ChatMessage({ m, onCitation, onCopy, onPlan, onFlashcard, onRetry }) {
  const [busy, setBusy] = useState(null);
  const [copied, setCopied] = useState(false);
  const run = async (key, fn) => {
    setBusy(key);
    try { await fn(); } finally { setBusy(null); }
  };

  if (m.role === 'user') {
    return (
      <div className="flex flex-col items-end gap-1">
        <div className={cx('rounded-2xl rounded-tr-md px-4 py-2.5 text-sm max-w-[85%] whitespace-pre-wrap break-words shadow-sm',
          m.failed ? 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300' : 'bg-[#3555F5] text-white')}>
          {m.content}
        </div>
        {m.failed && (
          <button type="button" onClick={() => onRetry(m)} className="text-[11px] font-semibold text-[#3555F5] hover:underline inline-flex items-center gap-1">
            <RotateCcw className="w-3 h-3" aria-hidden /> Not sent — retry
          </button>
        )}
      </div>
    );
  }

  const streaming = m.status === 'streaming';
  const done = m.status === 'done' || m.status === 'stopped';
  const sources = m.sources || [];

  return (
    <div className="flex items-start gap-3">
      <div className="w-8 h-8 rounded-xl bg-[#0E7569] text-white flex items-center justify-center font-bold text-xs shrink-0 mt-0.5" aria-hidden>L</div>
      <div className="flex-1 min-w-0 space-y-2">
        <div className="bg-white dark:bg-slate-900 rounded-2xl rounded-tl-md px-4 py-3 border border-slate-200/70 dark:border-slate-800 shadow-sm"
          aria-busy={streaming}>
          {(m.mode === 'socratic' || m.scope === 'outside' || m.scope === 'hybrid') && (
            <div className="flex flex-wrap gap-1.5 mb-1.5">
              {m.mode === 'socratic' && <Badge tone="violet">Socratic</Badge>}
              {m.scope === 'outside' && <Badge tone="green">Open learning · Outside materials</Badge>}
              {m.scope === 'hybrid' && <Badge tone="amber">Materials + Expand</Badge>}
            </div>
          )}
          {m.content ? (
            <Markdown text={m.content} citations={sources} onCitation={onCitation} />
          ) : streaming ? (
            <p className="text-xs text-slate-400 flex items-center gap-1.5 py-1" role="status">
              <span className="flex gap-0.5" aria-hidden>
                <span className="w-1.5 h-1.5 rounded-full bg-slate-300 animate-bounce" />
                <span className="w-1.5 h-1.5 rounded-full bg-slate-300 animate-bounce [animation-delay:120ms]" />
                <span className="w-1.5 h-1.5 rounded-full bg-slate-300 animate-bounce [animation-delay:240ms]" />
              </span>
              {m.scope === 'outside' ? 'Thinking…' : 'Looking through your materials…'}
            </p>
          ) : null}
          {streaming && m.content && <span className="inline-block w-1.5 h-4 bg-[#3555F5] animate-pulse align-middle ml-0.5" aria-hidden />}
          {m.status === 'stopped' && <p className="text-[11px] text-slate-400 mt-1">Stopped.</p>}
          {m.status === 'error' && (
            <p className="text-xs text-rose-600 dark:text-rose-400 mt-1 flex items-start gap-1.5" role="alert">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden /> {m.error || 'Something went wrong.'}
            </p>
          )}
          {sources.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-2 mt-2 border-t border-slate-100 dark:border-slate-800">
              <span className="sr-only">Sources:</span>
              {sources.map(c => (
                <button key={c.tag} type="button" onClick={() => onCitation(c)} title={c.snippet || c.label}
                  className="max-w-full truncate px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-[#3555F5] hover:bg-blue-100 dark:bg-blue-950 dark:text-blue-300">
                  {c.tag} · {c.label}
                </button>
              ))}
            </div>
          )}
        </div>
        {done && m.content && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Answer actions">
            <button type="button" className={actionCls} onClick={async () => { if (await onCopy(m)) { setCopied(true); setTimeout(() => setCopied(false), 1500); } }}>
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden /> : <Copy className="w-3.5 h-3.5" aria-hidden />} {copied ? 'Copied' : 'Copy'}
            </button>
            <button type="button" className={actionCls} disabled={busy === 'plan'} onClick={() => run('plan', () => onPlan(m))}>
              <CalendarPlus className="w-3.5 h-3.5" aria-hidden /> Add to planner
            </button>
            <button type="button" className={actionCls} disabled={busy === 'card'} onClick={() => run('card', () => onFlashcard(m))}>
              <Layers className="w-3.5 h-3.5" aria-hidden /> Make flashcard
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
