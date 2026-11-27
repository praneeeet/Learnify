// Past papers: upload / paste, processing status (polled), question detail, topic weights.
import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileStack, FileText, BarChart3 } from 'lucide-react';
import { pastPapers, subjects as subjectsApi, exams as examsApi } from '../services/api';
import { useAsync } from '../hooks/useAsync';
import { ErrorState, PageHeader, Skeleton, Tabs } from '../components/ui';
import PaperUpload from '../components/papers/PaperUpload';
import PaperList, { isProcessing } from '../components/papers/PaperList';
import PaperDetail from '../components/papers/PaperDetail';
import TopicWeights from '../components/papers/TopicWeights';
import { intParam } from '../components/practice/shared';

const POLL_MS = 4000;

export default function PastPapersPage() {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'weights' ? 'weights' : 'papers';
  const openId = intParam(params.get('paper'));
  const list = useAsync(() => pastPapers.list(), []);
  const meta = useAsync(async () => {
    const [s, e] = await Promise.all([
      subjectsApi.list().catch(() => ({ subjects: [] })),
      examsApi.list().catch(() => ({ exams: [] })),
    ]);
    return { subjects: s.subjects || [], exams: e.exams || [] };
  }, []);

  const papers = useMemo(() => list.data?.papers || [], [list.data]);
  const anyProcessing = papers.some(isProcessing);

  // Poll while any paper is queued or being processed
  useEffect(() => {
    if (!anyProcessing) return undefined;
    const t = setInterval(async () => {
      try {
        const res = await pastPapers.list();
        list.setData(res);
      } catch { /* keep the last list; next tick retries */ }
    }, POLL_MS);
    return () => clearInterval(t);
  }, [anyProcessing, list.setData]); // eslint-disable-line react-hooks/exhaustive-deps

  const setParam = (k, v) => {
    const next = new URLSearchParams(params);
    if (v == null || v === '') next.delete(k); else next.set(k, String(v));
    setParams(next);
  };

  const onCreated = paper => {
    if (paper) list.setData(d => ({ ...d, papers: [paper, ...(d?.papers || []).filter(p => p.id !== paper.id)] }));
    list.reload();
  };

  const onDeleted = id => {
    list.setData(d => ({ ...d, papers: (d?.papers || []).filter(p => p.id !== id) }));
    setParam('paper', null);
  };

  const openSummary = openId ? papers.find(p => p.id === openId) || (list.data ? { id: openId } : null) : null;
  const subjects = meta.data?.subjects || [];
  const exams = meta.data?.exams || [];

  return (
    <div className="min-w-0">
      <PageHeader icon={FileStack} title="Past papers"
        subtitle="Learn what examiners ask, how many marks each topic carries, and practise real questions." />

      <Tabs className="mb-5" value={view} onChange={v => {
        const next = new URLSearchParams();
        if (v === 'weights') next.set('view', 'weights');
        setParams(next);
      }} tabs={[{ value: 'papers', label: 'Papers', icon: FileText, count: papers.length || undefined }, { value: 'weights', label: 'Topic weights', icon: BarChart3 }]} />

      {view === 'weights' ? <TopicWeights subjects={subjects} exams={exams} />
        : openSummary ? (
          <PaperDetail key={openSummary.id} summary={openSummary} onBack={() => setParam('paper', null)} onDeleted={onDeleted} />
        ) : (
          <div className="space-y-4">
            <PaperUpload subjects={subjects} onCreated={onCreated} />
            {list.error ? <ErrorState error={list.error} onRetry={list.reload} />
              : list.loading && !list.data ? <div className="space-y-2">{[0, 1, 2].map(i => <Skeleton key={i} className="h-16" />)}</div>
                : <PaperList papers={papers} onOpen={p => setParam('paper', p.id)} />}
          </div>
        )}
    </div>
  );
}
