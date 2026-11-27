// Side panel for one concept: mastery, stats, prerequisites/dependents (add/remove), passages, misconceptions, actions.
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { X, ListChecks, MessageSquare, Compass, Trash2, Plus, Link2Off, AlertTriangle } from 'lucide-react';
import { concepts } from '../../services/api';
import { useAsync } from '../../hooks/useAsync';
import { useToast } from '../Toast';
import { Badge, Button, ConfirmDialog, ErrorState, IconButton, PageLoader, ProgressBar, Select, masteryTone } from '../ui';
import { CitationList, pct, useStableCallback } from '../practice/shared';

export default function ConceptPanel({ conceptId, nodes, edges, onClose, onSelect, onGraphChanged, onDeleted }) {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => concepts.get(conceptId), [conceptId]);
  const [prereqId, setPrereqId] = useState('');
  const [linkError, setLinkError] = useState('');
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const cancelDelete = useStableCallback(() => setConfirmDelete(false));

  const concept = data?.concept;
  const prerequisites = data?.prerequisites || [];
  const dependents = data?.dependents || [];
  const stats = data?.stats || {};
  const tone = concept ? masteryTone(concept.mastery ?? 0, concept.evidenceCount ?? 0) : null;

  const existing = new Set(prerequisites.map(p => p.id));
  const candidates = nodes.filter(n => n.id !== conceptId && !existing.has(n.id)).sort((a, b) => a.label.localeCompare(b.label));

  const addPrereq = async e => {
    e.preventDefault();
    if (!prereqId) return;
    setAdding(true); setLinkError('');
    try {
      await concepts.addPrerequisite(conceptId, Number(prereqId));
      setPrereqId('');
      toast.success('Prerequisite added');
      reload(); onGraphChanged();
    } catch (err) {
      if (err.status === 409) {
        const other = nodes.find(n => n.id === Number(prereqId));
        setLinkError(`${err.message || 'That link would create a cycle.'} ${other ? `"${other.label}" already depends on "${concept?.label}", directly or indirectly.` : ''}`.trim());
      } else {
        setLinkError(err.message);
      }
    } finally {
      setAdding(false);
    }
  };

  const removePrereq = async p => {
    const edgeId = p.edgeId ?? edges.find(e => e.from === p.id && e.to === conceptId)?.id;
    if (!edgeId) { toast.error('Could not find this link. Clear the subject filter and try again.'); return; }
    setRemoving(p.id);
    try {
      await concepts.removePrerequisite(edgeId);
      toast.success('Prerequisite removed');
      reload(); onGraphChanged();
    } catch (err) {
      toast.error(err);
    } finally {
      setRemoving(null);
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await concepts.remove(conceptId);
      toast.success('Concept deleted');
      setConfirmDelete(false);
      onDeleted();
    } catch (err) {
      toast.error(err);
      setDeleting(false);
    }
  };

  return (
    <aside aria-label="Concept details"
      className="fixed inset-x-0 bottom-0 z-30 max-h-[78vh] rounded-t-3xl shadow-2xl lg:shadow-sm lg:static lg:max-h-[calc(62vh+2px)] lg:min-h-[360px] lg:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 flex flex-col">
      <div className="flex items-start gap-2 p-4 border-b border-slate-100 dark:border-slate-800">
        <div className="flex-1 min-w-0">
          {concept ? (
            <>
              <h2 className="font-bold text-slate-900 dark:text-white break-words">{concept.label}</h2>
              <div className="flex flex-wrap items-center gap-1.5 mt-1">
                <Badge tone={tone.tone}>{tone.label}</Badge>
                {concept.subjectName && <Badge>{concept.subjectName}</Badge>}
              </div>
            </>
          ) : <h2 className="font-bold text-slate-900 dark:text-white">Concept</h2>}
        </div>
        <IconButton icon={X} label="Close concept details" onClick={onClose} />
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {error ? <ErrorState error={error} onRetry={reload} />
          : loading && !data ? <PageLoader label="Loading concept…" />
            : concept && (
              <>
                {concept.description && <p className="text-sm text-slate-600 dark:text-slate-300">{concept.description}</p>}

                <div>
                  <div className="flex justify-between text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
                    <span>Mastery</span>
                    <span>{concept.evidenceCount ? `${Math.round(concept.mastery ?? 0)}%` : 'No evidence yet'}</span>
                  </div>
                  <ProgressBar value={concept.mastery ?? 0} color={tone.color} label="Mastery" />
                  <dl className="grid grid-cols-4 gap-2 mt-3 text-center">
                    {[['Attempts', stats.attempts ?? 0], ['Accuracy', stats.attempts ? pct(stats.accuracy) : '—'], ['Cards', stats.cards ?? 0], ['Due', stats.dueCards ?? 0]].map(([l, v]) => (
                      <div key={l} className="rounded-xl bg-slate-50 dark:bg-slate-800 py-2">
                        <dt className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">{l}</dt>
                        <dd className="text-sm font-bold text-slate-900 dark:text-white">{v}</dd>
                      </div>
                    ))}
                  </dl>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <ActionLink to={`/practice?tab=quiz&concept=${conceptId}`} icon={ListChecks}>Practise</ActionLink>
                  <ActionLink to={`/chat?concept=${conceptId}`} icon={MessageSquare}>Ask tutor</ActionLink>
                  <ActionLink to={`/gaps?concept=${conceptId}`} icon={Compass}>Resources</ActionLink>
                </div>

                <section>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">Prerequisites ({prerequisites.length})</h3>
                  {prerequisites.length ? (
                    <ul className="space-y-1">
                      {prerequisites.map(p => (
                        <li key={p.id} className="flex items-center gap-1">
                          <ConceptChip c={p} onSelect={onSelect} />
                          <IconButton icon={Link2Off} label={`Remove prerequisite ${p.label}`} onClick={() => removePrereq(p)}
                            disabled={removing === p.id} className="hover:!text-rose-600" />
                        </li>
                      ))}
                    </ul>
                  ) : <p className="text-xs text-slate-400">No prerequisites linked.</p>}
                  <form onSubmit={addPrereq} className="mt-2 flex gap-2">
                    <label htmlFor="add-prereq" className="sr-only">Add a prerequisite</label>
                    <Select id="add-prereq" value={prereqId} onChange={e => { setPrereqId(e.target.value); setLinkError(''); }} className="flex-1 min-w-0">
                      <option value="">Add a prerequisite…</option>
                      {candidates.map(n => <option key={n.id} value={n.id}>{n.label}</option>)}
                    </Select>
                    <Button type="submit" size="sm" icon={Plus} disabled={!prereqId} loading={adding}>Add</Button>
                  </form>
                  {linkError && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400 mt-1.5">{linkError}</p>}
                </section>

                <section>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">Needed for ({dependents.length})</h3>
                  {dependents.length ? (
                    <ul className="space-y-1">{dependents.map(d => <li key={d.id}><ConceptChip c={d} onSelect={onSelect} /></li>)}</ul>
                  ) : <p className="text-xs text-slate-400">Nothing depends on this concept yet.</p>}
                </section>

                {data.misconceptions?.length > 0 && (
                  <section>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">Misconceptions</h3>
                    <ul className="space-y-2">
                      {data.misconceptions.map(m => (
                        <li key={m.id} className="rounded-xl bg-amber-50 dark:bg-amber-950/40 p-2.5 text-xs">
                          <p className="font-semibold text-amber-800 dark:text-amber-200 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" aria-hidden /> {m.title || m.wrongBelief}</p>
                          {m.title && m.wrongBelief && <p className="text-amber-900 dark:text-amber-100 mt-0.5">Belief: {m.wrongBelief}</p>}
                          {m.correction && <p className="text-amber-900 dark:text-amber-100 mt-0.5">Correction: {m.correction}</p>}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <CitationList citations={data.passages || []} title="In your materials" emptyText="No passages linked to this concept yet." />

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <Button variant="ghost" size="sm" icon={Trash2} onClick={() => setConfirmDelete(true)} className="!text-rose-600">Delete concept</Button>
                </div>
              </>
            )}
      </div>

      <ConfirmDialog open={confirmDelete} title="Delete this concept?" loading={deleting}
        message={`"${concept?.label}" and its prerequisite links will be removed. Cards and questions stay but lose this concept tag.`}
        onConfirm={remove} onCancel={cancelDelete} />
    </aside>
  );
}

function ActionLink({ to, icon: Icon, children }) {
  return (
    <Link to={to} className="flex flex-col items-center gap-1 rounded-2xl border border-slate-200 dark:border-slate-700 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50">
      <Icon className="w-4 h-4 text-[#3555F5]" aria-hidden /> {children}
    </Link>
  );
}

function ConceptChip({ c, onSelect }) {
  const t = masteryTone(c.mastery ?? 0, c.evidenceCount ?? 1);
  return (
    <button type="button" onClick={() => onSelect(c.id)}
      className="flex-1 min-w-0 flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-sm text-left hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50">
      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: t.color }} aria-hidden />
      <span className="flex-1 truncate text-slate-800 dark:text-slate-100">{c.label}</span>
      {c.mastery != null && <span className="text-xs text-slate-400">{Math.round(c.mastery)}%</span>}
    </button>
  );
}
