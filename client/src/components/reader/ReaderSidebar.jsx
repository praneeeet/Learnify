// Reader side panel (desktop column / mobile bottom sheet): About (summary, concepts, skipped sections), Highlights, Ask AI.
import React from 'react';
import { Link } from 'react-router-dom';
import { Info, Highlighter, Sparkles, MessageSquare, Target, Brain, Network, Trash2, X, Clock, EyeOff, RefreshCw } from 'lucide-react';
import Markdown from '../Markdown';
import { Badge, Button, EmptyState, IconButton, Skeleton, Tabs, masteryTone } from '../ui';

const linkCls = 'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50';

function minutes(sec) {
  const m = Math.round((sec || 0) / 60);
  return m < 1 ? 'under a minute' : `${m} min`;
}

function About({ material, concepts, reading, onJump, onCheckpoint, pageLabel }) {
  return (
    <div className="space-y-5">
      <section aria-labelledby="about-summary">
        <h3 id="about-summary" className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1.5">Summary</h3>
        {material.summary
          ? <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{material.summary}</p>
          : <p className="text-sm text-slate-400">{material.ingestStatus === 'ready' ? 'No summary available.' : 'The summary appears once Learnify has finished reading this.'}</p>}
      </section>

      <div className="grid grid-cols-2 gap-2">
        <Link to={`/chat?doc=${material.id}`} className={`${linkCls} bg-[#3555F5] hover:bg-[#2542D0] text-white`}>
          <MessageSquare className="w-3.5 h-3.5" aria-hidden /> Chat about this
        </Link>
        <Link to={`/practice?tab=quiz&material=${material.id}`} className={`${linkCls} bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200`}>
          <Target className="w-3.5 h-3.5" aria-hidden /> Quiz me
        </Link>
        <Button variant="secondary" size="sm" icon={Brain} className="col-span-2" onClick={onCheckpoint}>Check my understanding</Button>
      </div>

      <section aria-labelledby="about-concepts">
        <h3 id="about-concepts" className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1.5 flex items-center gap-1.5">
          <Network className="w-3.5 h-3.5" aria-hidden /> Concepts in this material
        </h3>
        {concepts.length ? (
          <ul className="flex flex-wrap gap-1.5">
            {concepts.map(c => {
              const t = masteryTone(c.mastery ?? 0, c.mastery ? 1 : 0);
              return (
                <li key={c.id}>
                  <Link to={`/graph?concept=${c.id}`} title={`${t.label}${c.mastery != null ? ` · ${Math.round(c.mastery)}%` : ''}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200">
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: t.color }} aria-hidden />
                    {c.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : <p className="text-sm text-slate-400">No concepts linked yet.</p>}
      </section>

      <section aria-labelledby="about-reading" className="space-y-2">
        <h3 id="about-reading" className="text-xs font-bold uppercase tracking-wide text-slate-400 flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5" aria-hidden /> Your reading
        </h3>
        {reading.loading && !reading.data ? <Skeleton className="h-10" /> : reading.data ? (
          <>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {reading.data.totalSeconds ? `You've spent ${minutes(reading.data.totalSeconds)} with this material.` : 'Reading time is recorded while you read.'}
            </p>
            {reading.data.skipped?.length > 0 && (
              <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 p-3 space-y-2">
                <p className="text-xs font-bold text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                  <EyeOff className="w-3.5 h-3.5" aria-hidden /> You skipped these key sections
                </p>
                <p className="text-[11px] text-amber-700/80 dark:text-amber-300/80">They cover concepts you'll need — worth a quick look.</p>
                <ul className="space-y-1">
                  {reading.data.skipped.map(s => (
                    <li key={s.page}>
                      <button type="button" onClick={() => onJump(s.page)}
                        className="w-full text-left text-xs rounded-xl px-2.5 py-1.5 bg-white/70 dark:bg-slate-900/60 hover:bg-white dark:hover:bg-slate-900 text-slate-700 dark:text-slate-200">
                        <span className="font-semibold">{pageLabel} {s.page}</span>{s.heading ? ` — ${s.heading}` : ''}
                        {s.concepts?.length > 0 && <span className="block text-[11px] text-slate-400 truncate">{s.concepts.join(', ')}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : reading.error ? (
          <button type="button" onClick={reading.reload} className="text-xs text-[#3555F5] hover:underline inline-flex items-center gap-1">
            <RefreshCw className="w-3 h-3" aria-hidden /> Couldn't load reading stats — retry
          </button>
        ) : null}
      </section>
    </div>
  );
}

function Highlights({ highlights, onJump, onDelete, pageLabel }) {
  if (highlights.loading && !highlights.data) return <div className="space-y-2">{[0, 1].map(i => <Skeleton key={i} className="h-16" />)}</div>;
  if (highlights.error && !highlights.data) {
    return <Button size="sm" variant="secondary" icon={RefreshCw} onClick={highlights.reload}>Retry loading highlights</Button>;
  }
  const list = [...(highlights.data || [])].sort((a, b) => (a.page || 0) - (b.page || 0));
  if (!list.length) {
    return <EmptyState icon={Highlighter} title="No highlights yet" description="Select text in the document and choose Highlight." className="py-6" />;
  }
  return (
    <ul className="space-y-2">
      {list.map(h => (
        <li key={h.id} className="group rounded-2xl border border-slate-200 dark:border-slate-800 p-3 flex gap-2">
          <span className="w-1 rounded-full bg-yellow-300 shrink-0" aria-hidden />
          <div className="flex-1 min-w-0">
            <button type="button" onClick={() => h.page && onJump(h.page)} disabled={!h.page}
              className="text-left text-sm text-slate-700 dark:text-slate-200 line-clamp-3 hover:text-[#3555F5] disabled:hover:text-inherit">
              {h.text}
            </button>
            {h.note && <p className="text-xs text-slate-500 mt-1">{h.note}</p>}
            {h.page && <p className="text-[11px] text-slate-400 mt-1">{pageLabel} {h.page}</p>}
          </div>
          <IconButton icon={Trash2} label="Delete highlight" onClick={() => onDelete(h)} className="self-start" />
        </li>
      ))}
    </ul>
  );
}

function Ask({ ask, onCitation, materialId }) {
  if (!ask) {
    return <EmptyState icon={Sparkles} title="Ask about any passage" description="Select text in the document and choose Ask AI for an explanation grounded in your materials." className="py-6" />;
  }
  return (
    <div className="space-y-3">
      <blockquote className="text-xs text-slate-500 dark:text-slate-400 border-l-4 border-[#3555F5]/40 pl-3 line-clamp-4">{ask.text}</blockquote>
      {ask.loading ? (
        <div className="space-y-2" role="status" aria-label="Thinking">
          <Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-5/6" /><Skeleton className="h-4 w-2/3" />
        </div>
      ) : ask.error ? (
        <div role="alert" className="text-sm text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 rounded-xl p-3">
          {ask.error.status === 503 ? 'The AI tutor is not available right now (no AI key configured on the server).' : ask.error.message}
        </div>
      ) : (
        <>
          <Markdown text={ask.answer || ''} citations={ask.citations || []} onCitation={onCitation} />
          {ask.citations?.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {ask.citations.map(c => (
                <button key={c.tag} type="button" onClick={() => onCitation(c)}
                  className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-[#3555F5] hover:bg-blue-100 dark:bg-blue-950 dark:text-blue-300">
                  {c.tag} · {c.label}
                </button>
              ))}
            </div>
          )}
          <Link to={`/chat?doc=${materialId}&q=${encodeURIComponent(`Explain this passage in more depth: "${ask.text.slice(0, 300)}"`)}`}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#3555F5] hover:underline">
            <MessageSquare className="w-3.5 h-3.5" aria-hidden /> Continue in chat
          </Link>
        </>
      )}
    </div>
  );
}

export default function ReaderSidebar({ tab, onTab, material, concepts, reading, highlights, ask, onJump, onDeleteHighlight,
  onCheckpoint, onCitation, onClose, pageLabel = 'Page' }) {
  const tabs = [
    { value: 'about', label: 'About', icon: Info },
    { value: 'highlights', label: 'Highlights', icon: Highlighter, count: highlights.data?.length || undefined },
    { value: 'ask', label: 'Ask AI', icon: Sparkles },
  ];
  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center gap-2">
        <Tabs tabs={tabs} value={tab} onChange={onTab} className="flex-1" />
        {onClose && <IconButton icon={X} label="Close panel" onClick={onClose} className="lg:hidden" />}
      </div>
      {material.ingestStatus !== 'ready' && (
        <Badge tone={material.ingestStatus === 'failed' ? 'red' : 'blue'}>
          {material.ingestStatus === 'failed' ? 'Processing failed — AI features unavailable' : `Still processing (${material.ingestProgress || 0}%) — AI features unlock when ready`}
        </Badge>
      )}
      <div role="tabpanel" aria-label={tabs.find(t => t.value === tab)?.label}>
        {tab === 'about' && <About material={material} concepts={concepts} reading={reading} onJump={onJump} onCheckpoint={onCheckpoint} pageLabel={pageLabel} />}
        {tab === 'highlights' && <Highlights highlights={highlights} onJump={onJump} onDelete={onDeleteHighlight} pageLabel={pageLabel} />}
        {tab === 'ask' && <Ask ask={ask} onCitation={onCitation} materialId={material.id} />}
      </div>
    </div>
  );
}
