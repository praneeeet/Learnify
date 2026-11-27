// Resources for a concept: passages from your materials, web results (or search links when web search is unavailable).
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, FileText, PlayCircle, Plus, Check, Search, Info, Globe } from 'lucide-react';
import { resources } from '../../services/api';
import { useAsync } from '../../hooks/useAsync';
import { useToast } from '../Toast';
import { Badge, Button, ErrorState, Modal, PageLoader } from '../ui';
import { CitationList, useStableCallback } from '../practice/shared';

export default function ResourcesModal({ conceptId, conceptLabel, onClose }) {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => resources.forConcept(conceptId), [conceptId]);
  const [added, setAdded] = useState({}); // url -> 'pending' | 'done'
  const close = useStableCallback(onClose);

  const add = async item => {
    setAdded(a => ({ ...a, [item.url]: 'pending' }));
    try {
      const res = await resources.add({ url: item.url, title: item.title, conceptId });
      setAdded(a => ({ ...a, [item.url]: 'done' }));
      toast.success(`Added "${res.material?.name || item.title}" to your materials${res.task ? ' with a reading task' : ''}`);
    } catch (err) {
      setAdded(a => { const n = { ...a }; delete n[item.url]; return n; });
      toast.error(err);
    }
  };

  const label = data?.concept?.label || conceptLabel || 'this concept';

  return (
    <Modal open onClose={close} size="lg" title={`Resources: ${label}`} footer={<Button variant="secondary" onClick={close}>Close</Button>}>
      {error ? <ErrorState error={error} onRetry={reload} />
        : loading && !data ? <PageLoader label="Looking through your materials…" />
          : (
            <div className="space-y-6">
              <section>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2 mb-2"><FileText className="w-4 h-4 text-[#3555F5]" aria-hidden /> From your materials</h3>
                <CitationList citations={data?.fromMaterials || []} title={null}
                  emptyText="None of your materials cover this concept yet. Upload lecture notes or add one of the links below." />
              </section>

              <section>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2 mb-2"><Globe className="w-4 h-4 text-[#3555F5]" aria-hidden /> From the web</h3>
                {data?.webAvailable === false && (
                  <p className="text-xs flex items-start gap-2 rounded-2xl bg-slate-50 dark:bg-slate-800 p-3 text-slate-600 dark:text-slate-300 mb-3">
                    <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden />
                    Live web search is not available with this server's AI key, so we cannot pick articles or videos for you. Use the search links below instead.
                  </p>
                )}
                {data?.web?.length > 0 && (
                  <ul className="space-y-2 mb-3">
                    {data.web.map(w => {
                      const state = added[w.url];
                      return (
                        <li key={w.url} className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 flex flex-col sm:flex-row sm:items-start gap-3">
                          <div className="flex-1 min-w-0">
                            <a href={w.url} target="_blank" rel="noopener noreferrer"
                              className="text-sm font-semibold text-slate-900 dark:text-white hover:text-[#3555F5] inline-flex items-center gap-1.5 break-words">
                              {w.type === 'video' ? <PlayCircle className="w-4 h-4 shrink-0 text-rose-500" aria-hidden /> : <FileText className="w-4 h-4 shrink-0 text-slate-400" aria-hidden />}
                              {w.title}
                              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden />
                              <span className="sr-only">(opens in a new tab)</span>
                            </a>
                            {w.why && <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{w.why}</p>}
                            <Badge className="mt-1.5">{w.type === 'video' ? 'Video' : 'Article'}</Badge>
                          </div>
                          <Button size="sm" variant={state === 'done' ? 'success' : 'secondary'} icon={state === 'done' ? Check : Plus}
                            loading={state === 'pending'} disabled={state === 'done'} onClick={() => add(w)}>
                            {state === 'done' ? 'Added' : 'Add to my materials'}
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {data?.webAvailable !== false && !data?.web?.length && (
                  <p className="text-xs text-slate-400 mb-3">No web results found.</p>
                )}
                {data?.searchLinks?.length > 0 && (
                  <ul className="flex flex-wrap gap-2">
                    {data.searchLinks.map(s => (
                      <li key={s.url}>
                        <a href={s.url} target="_blank" rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">
                          <Search className="w-3.5 h-3.5" aria-hidden /> {s.label}
                          <span className="sr-only">(opens in a new tab)</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <div className="flex flex-wrap gap-3 text-xs font-semibold">
                <Link to={`/chat?concept=${conceptId}`} className="text-[#3555F5] hover:underline">Ask the tutor about {label}</Link>
                <Link to={`/practice?tab=quiz&concept=${conceptId}`} className="text-[#3555F5] hover:underline">Practise it</Link>
              </div>
            </div>
          )}
    </Modal>
  );
}
