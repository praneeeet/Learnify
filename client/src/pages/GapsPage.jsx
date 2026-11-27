// Knowledge gaps: readiness, gaps by severity (trace / heal / resources / plan), misconceptions, retention risks.
// Honours ?concept=<id>: highlights that concept's gap and opens its resources.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Crosshair, RefreshCw, ShieldCheck } from 'lucide-react';
import { gaps as gapsApi } from '../services/api';
import { useAsync } from '../hooks/useAsync';
import { useToast } from '../components/Toast';
import { Button, Card, EmptyState, ErrorState, PageHeader, Skeleton, Tabs } from '../components/ui';
import ReadinessPanel from '../components/gaps/ReadinessPanel';
import GapCard, { SEVERITY } from '../components/gaps/GapCard';
import TraceModal from '../components/gaps/TraceModal';
import HealModal from '../components/gaps/HealModal';
import ResourcesModal from '../components/gaps/ResourcesModal';
import MisconceptionList from '../components/gaps/MisconceptionList';
import RetentionRisks from '../components/gaps/RetentionRisks';
import { intParam, useStableCallback } from '../components/practice/shared';

const sortGaps = list => [...list].sort((a, b) =>
  (a.status === 'healed') - (b.status === 'healed')
  || (SEVERITY[a.severity]?.rank ?? 9) - (SEVERITY[b.severity]?.rank ?? 9)
  || (a.mastery ?? 0) - (b.mastery ?? 0));

export default function GapsPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const focusConcept = intParam(params.get('concept'));
  const { data, error, loading, reload, setData } = useAsync(() => gapsApi.overview(), []);
  const [scanning, setScanning] = useState(false);
  const [modal, setModal] = useState(null); // {kind:'trace'|'heal'|'resources', gap?, conceptId?, label?}
  const [planning, setPlanning] = useState(null);
  const [planned, setPlanned] = useState({}); // gapId -> tasks
  const [showHealed, setShowHealed] = useState(false);
  const cardRefs = useRef({});
  const handledConcept = useRef(null);
  const [highlight, setHighlight] = useState(focusConcept);

  const gapList = useMemo(() => sortGaps(data?.gaps || []), [data]);
  const visibleGaps = showHealed ? gapList : gapList.filter(g => g.status !== 'healed');
  const healedCount = gapList.length - gapList.filter(g => g.status !== 'healed').length;

  // ?concept → scroll to its gap and open resources (once per param value)
  useEffect(() => {
    if (!data || !focusConcept || handledConcept.current === focusConcept) return;
    handledConcept.current = focusConcept;
    setHighlight(focusConcept);
    const gap = gapList.find(g => Number(g.conceptId) === focusConcept);
    if (gap) {
      if (gap.status === 'healed') setShowHealed(true);
      setTimeout(() => {
        const el = cardRefs.current[gap.id];
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 50);
    }
    setModal({ kind: 'resources', conceptId: focusConcept, label: gap?.concept });
  }, [data, focusConcept, gapList]);

  const rescan = async () => {
    setScanning(true);
    try {
      const res = await gapsApi.scan();
      setData(d => ({ ...d, gaps: res.gaps || [] }));
      toast.success(`Scan complete: ${(res.gaps || []).filter(g => g.status !== 'healed').length} open gap(s)`);
      reload();
    } catch (err) {
      toast.error(err);
    } finally {
      setScanning(false);
    }
  };

  const plan = async gap => {
    setPlanning(gap.id);
    try {
      const res = await gapsApi.plan(gap.id);
      const tasks = res.tasks || [];
      setPlanned(p => ({ ...p, [gap.id]: tasks }));
      toast.success(tasks.length ? `Planned ${tasks.length} remediation task${tasks.length === 1 ? '' : 's'} for ${gap.concept}` : 'Nothing new to plan — tasks already exist.');
    } catch (err) {
      toast.error(err);
    } finally {
      setPlanning(null);
    }
  };

  const closeModal = useStableCallback(() => {
    if (modal?.kind === 'resources' && focusConcept) {
      const next = new URLSearchParams(params);
      next.delete('concept');
      setParams(next, { replace: true });
      handledConcept.current = null;
    }
    setModal(null);
  });

  const removeMisconception = id => setData(d => ({ ...d, misconceptions: (d?.misconceptions || []).filter(m => m.id !== id) }));

  return (
    <div className="min-w-0 space-y-8">
      <PageHeader icon={Crosshair} title="Knowledge gaps"
        subtitle="What is holding your exam score back, why, and how to fix it."
        actions={<Button variant="secondary" icon={RefreshCw} loading={scanning} onClick={rescan}>Rescan</Button>} />

      {error ? <ErrorState error={error} onRetry={reload} />
        : loading && !data ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-20" />)}</div>
            <Skeleton className="h-40" /><Skeleton className="h-40" />
          </div>
        ) : (
          <>
            <section aria-labelledby="readiness-h">
              <h2 id="readiness-h" className="sr-only">Readiness</h2>
              <ReadinessPanel readiness={data?.readiness} />
            </section>

            <section aria-labelledby="gaps-h" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="gaps-h" className="text-lg font-bold text-slate-900 dark:text-white">Gaps <span className="text-sm font-semibold text-slate-400">by severity</span></h2>
                {healedCount > 0 && (
                  <Tabs value={showHealed ? 'all' : 'open'} onChange={v => setShowHealed(v === 'all')}
                    tabs={[{ value: 'open', label: 'Open', count: gapList.length - healedCount }, { value: 'all', label: 'All', count: gapList.length }]} />
                )}
              </div>
              {!visibleGaps.length ? (
                <Card>
                  <EmptyState icon={ShieldCheck} title={gapList.length ? 'All gaps healed' : 'No gaps detected yet'}
                    description={gapList.length ? 'Great work. Keep practising to stay ahead.' : 'Answer quiz questions and review flashcards — gaps appear once there is enough evidence. You can also rescan now.'}
                    action={<Button variant="secondary" icon={RefreshCw} loading={scanning} onClick={rescan}>Rescan</Button>} />
                </Card>
              ) : (
                <div className="grid gap-3 lg:grid-cols-2">
                  {visibleGaps.map(g => (
                    <GapCard key={g.id} gap={g} ref={el => { cardRefs.current[g.id] = el; }}
                      highlighted={highlight === Number(g.conceptId)}
                      onTrace={gap => setModal({ kind: 'trace', gap })}
                      onHeal={gap => setModal({ kind: 'heal', gap })}
                      onResources={gap => setModal({ kind: 'resources', conceptId: gap.conceptId, label: gap.concept })}
                      onPlan={plan} planning={planning === g.id} plannedTasks={planned[g.id]} />
                  ))}
                </div>
              )}
            </section>

            <section aria-labelledby="mis-h" className="space-y-3">
              <h2 id="mis-h" className="text-lg font-bold text-slate-900 dark:text-white">Misconceptions</h2>
              <MisconceptionList items={data?.misconceptions} onResolved={removeMisconception} />
            </section>

            <section aria-labelledby="ret-h" className="space-y-3">
              <h2 id="ret-h" className="text-lg font-bold text-slate-900 dark:text-white">Retention risks</h2>
              <RetentionRisks items={data?.retentionRisks} />
            </section>
          </>
        )}

      {modal?.kind === 'trace' && <TraceModal gap={modal.gap} onClose={closeModal} onFinished={reload} />}
      {modal?.kind === 'heal' && <HealModal gap={modal.gap} onClose={closeModal} onChanged={reload} />}
      {modal?.kind === 'resources' && <ResourcesModal conceptId={modal.conceptId} conceptLabel={modal.label} onClose={closeModal} />}
    </div>
  );
}
