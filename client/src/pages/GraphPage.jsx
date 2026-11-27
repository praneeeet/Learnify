// Knowledge graph: concepts coloured by mastery, prerequisite arrows, side panel, list view alternative.
// Honours ?concept=<id> (select + centre) and ?subject=<id> (initial filter).
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Network, Plus, List, Share2 } from 'lucide-react';
import { concepts, subjects as subjectsApi } from '../services/api';
import { useAsync } from '../hooks/useAsync';
import { useToast } from '../components/Toast';
import { Button, Card, EmptyState, ErrorState, PageHeader, Select, Skeleton, Tabs } from '../components/ui';
import GraphCanvas from '../components/graph/GraphCanvas';
import ConceptPanel from '../components/graph/ConceptPanel';
import ConceptList from '../components/graph/ConceptList';
import { GraphLegend, AddConceptModal } from '../components/graph/GraphExtras';
import { intParam, useStableCallback } from '../components/practice/shared';

export default function GraphPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const paramConcept = intParam(params.get('concept'));
  const [subjectId, setSubjectId] = useState(params.get('subject') || '');
  const [selectedId, setSelectedId] = useState(paramConcept || null);
  const [focusRequest, setFocusRequest] = useState(paramConcept ? { id: paramConcept, n: 1 } : null);
  const [mode, setMode] = useState(() => (typeof window !== 'undefined' && window.innerWidth < 640 ? 'list' : 'graph'));
  const [addOpen, setAddOpen] = useState(false);

  const subjects = useAsync(() => subjectsApi.list(), []);
  const graph = useAsync(() => concepts.graph({ subjectId: subjectId || undefined }), [subjectId]);
  const nodes = useMemo(() => graph.data?.nodes || [], [graph.data]);
  const edges = useMemo(() => graph.data?.edges || [], [graph.data]);

  // Follow ?concept when it changes through navigation
  useEffect(() => {
    if (paramConcept && paramConcept !== selectedId) {
      setSelectedId(paramConcept);
      setFocusRequest({ id: paramConcept, n: Date.now() });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramConcept]);

  const select = useCallback((id, { center = false } = {}) => {
    setSelectedId(id);
    if (center && id) setFocusRequest({ id, n: Date.now() });
    const next = new URLSearchParams(params);
    if (id) next.set('concept', String(id)); else next.delete('concept');
    setParams(next, { replace: true });
  }, [params, setParams]);

  const closePanel = useStableCallback(() => select(null));
  const closeAdd = useStableCallback(() => setAddOpen(false));

  const moveNode = async (id, x, y) => {
    try {
      await concepts.update(id, { x, y });
      graph.setData(d => ({ ...d, nodes: (d?.nodes || []).map(n => (n.id === id ? { ...n, x, y } : n)) }));
    } catch (err) {
      toast.error(err);
      throw err;
    }
  };

  const onCreated = async concept => {
    setAddOpen(false);
    await graph.reload();
    select(concept.id, { center: true });
  };

  const onDeleted = () => {
    select(null);
    graph.reload();
  };

  const weak = nodes.filter(n => n.evidenceCount > 0 && (n.mastery ?? 0) < 50).length;
  const subjectList = subjects.data?.subjects || [];

  return (
    <div className="min-w-0">
      <PageHeader icon={Network} title="Knowledge graph"
        subtitle="How your concepts build on each other. Weak foundations show up in red."
        actions={<Button icon={Plus} onClick={() => setAddOpen(true)}>Add concept</Button>} />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="graph-subject" className="sr-only">Subject</label>
          <Select id="graph-subject" value={subjectId} onChange={e => setSubjectId(e.target.value)} className="!w-auto min-w-[10rem]">
            <option value="">All subjects</option>
            {subjectList.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
          {graph.data && (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {nodes.length} concept{nodes.length === 1 ? '' : 's'} · {edges.length} link{edges.length === 1 ? '' : 's'}{weak ? ` · ${weak} weak` : ''}
            </span>
          )}
        </div>
        <Tabs value={mode} onChange={setMode} tabs={[{ value: 'graph', label: 'Graph', icon: Share2 }, { value: 'list', label: 'List', icon: List }]} />
      </div>

      {graph.error ? <ErrorState error={graph.error} onRetry={graph.reload} />
        : graph.loading && !graph.data ? <Skeleton className="h-[62vh] min-h-[360px] rounded-3xl" />
          : !nodes.length ? (
            <Card>
              <EmptyState icon={Network} title={subjectId ? 'No concepts in this subject yet' : 'Your knowledge graph is empty'}
                description="Concepts are extracted automatically from uploaded materials. You can also add them yourself."
                action={<Button icon={Plus} onClick={() => setAddOpen(true)}>Add concept</Button>} />
            </Card>
          ) : (
            <div className={selectedId ? 'lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-4 items-start' : ''}>
              <div className="min-w-0 space-y-3">
                {mode === 'graph'
                  ? <GraphCanvas nodes={nodes} edges={edges} selectedId={selectedId} onSelect={id => select(id)} onMove={moveNode} focusRequest={focusRequest} />
                  : <ConceptList nodes={nodes} edges={edges} selectedId={selectedId} onSelect={id => select(id, { center: true })} />}
                <GraphLegend />
              </div>
              {selectedId && (
                <ConceptPanel key={selectedId} conceptId={selectedId} nodes={nodes} edges={edges}
                  onClose={closePanel} onSelect={id => select(id, { center: true })}
                  onGraphChanged={graph.reload} onDeleted={onDeleted} />
              )}
            </div>
          )}

      <AddConceptModal open={addOpen} onClose={closeAdd} subjects={subjectList} defaultSubjectId={subjectId} onCreated={onCreated} />
    </div>
  );
}
