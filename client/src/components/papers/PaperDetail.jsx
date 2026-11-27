// One past paper: its questions with marks, mapped concepts and a "practise writing this answer" link.
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, PenLine, Trash2, BookOpen, Loader2 } from 'lucide-react';
import { pastPapers } from '../../services/api';
import { useAsync } from '../../hooks/useAsync';
import { useToast } from '../Toast';
import Markdown from '../Markdown';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorState, PageLoader } from '../ui';
import { useStableCallback } from '../practice/shared';
import { PaperStatus, isProcessing } from './PaperList';

export default function PaperDetail({ summary, onBack, onDeleted }) {
  const toast = useToast();
  const navigate = useNavigate();
  const headingRef = useRef(null);
  // Re-fetch when the list poll reports a new status for this paper
  const { data, error, loading, reload } = useAsync(() => pastPapers.get(summary.id), [summary.id, summary.status]);
  const [confirm, setConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const cancel = useStableCallback(() => setConfirm(false));

  useEffect(() => { headingRef.current?.focus(); }, [summary.id]);

  const paper = data?.paper || summary;
  const questions = data?.questions || [];

  const remove = async () => {
    setDeleting(true);
    try {
      await pastPapers.remove(summary.id);
      toast.success('Paper deleted');
      setConfirm(false);
      onDeleted(summary.id);
    } catch (err) {
      toast.error(err);
      setDeleting(false);
    }
  };

  const practise = q => {
    const p = new URLSearchParams({ tab: 'answers', question: q.text || '', marks: String(q.marks || 10), paperQuestion: String(q.id) });
    navigate(`/practice?${p.toString()}`);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={onBack}>All papers</Button>
        <div className="flex flex-wrap gap-2">
          {paper.materialId && (
            <Link to={`/materials/${paper.materialId}`} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">
              <BookOpen className="w-4 h-4" aria-hidden /> Open original
            </Link>
          )}
          <Button variant="ghost" size="sm" icon={Trash2} className="!text-rose-600" onClick={() => setConfirm(true)}>Delete</Button>
        </div>
      </div>

      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 ref={headingRef} tabIndex={-1} className="text-lg font-bold text-slate-900 dark:text-white break-words outline-none">{paper.title || 'Untitled paper'}</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {[paper.year, paper.subjectName, `${paper.questionCount ?? questions.length} questions`, paper.totalMarks ? `${paper.totalMarks} marks` : null].filter(Boolean).join(' · ')}
            </p>
          </div>
          <PaperStatus paper={paper} />
        </div>
        {paper.status === 'failed' && (
          <ErrorState className="mt-3" error={paper.error || 'Processing this paper failed.'} />
        )}
      </Card>

      {error ? <ErrorState error={error} onRetry={reload} />
        : loading && !data ? <PageLoader label="Loading questions…" />
          : isProcessing(paper) ? (
            <Card className="p-6 flex items-center gap-3 text-sm text-slate-600 dark:text-slate-300" role="status">
              <Loader2 className="w-5 h-5 animate-spin text-[#3555F5]" aria-hidden />
              Extracting questions and mapping them to your concepts. This page updates automatically.
            </Card>
          ) : !questions.length ? (
            <Card><EmptyState icon={PenLine} title="No questions found" description="We could not find numbered questions in this paper." /></Card>
          ) : (
            <ol className="space-y-3">
              {questions.map(q => (
                <li key={q.id}>
                  <Card className="p-4 sm:p-5 space-y-3">
                    <div className="flex items-start gap-3">
                      <span className="shrink-0 min-w-[2.25rem] h-9 px-2 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-sm font-bold text-slate-700 dark:text-slate-200">
                        {q.number || '•'}
                      </span>
                      <div className="flex-1 min-w-0">
                        <Markdown text={q.text || ''} className="!text-slate-800 dark:!text-slate-100" />
                      </div>
                      {q.marks != null && <Badge tone="violet">{q.marks} mark{q.marks === 1 ? '' : 's'}</Badge>}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <ul className="flex flex-wrap gap-1.5" aria-label="Concepts tested">
                        {(q.concepts || []).map(c => (
                          <li key={c.id}>
                            <Link to={`/graph?concept=${c.id}`} className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300 hover:underline">
                              {c.label}
                            </Link>
                          </li>
                        ))}
                        {!q.concepts?.length && <li className="text-[11px] text-slate-400">No concepts mapped</li>}
                      </ul>
                      <Button size="sm" variant="secondary" icon={PenLine} onClick={() => practise(q)}>Practise writing this answer</Button>
                    </div>
                  </Card>
                </li>
              ))}
            </ol>
          )}

      <ConfirmDialog open={confirm} title="Delete this past paper?" loading={deleting}
        message="Its questions and topic weights will be removed. Graded answers you wrote stay in your history."
        onConfirm={remove} onCancel={cancel} />
    </div>
  );
}
