// List of past papers with processing status.
import React from 'react';
import { FileText, ChevronRight, AlertTriangle, Loader2 } from 'lucide-react';
import { Badge, Card, EmptyState } from '../ui';

export const isProcessing = p => p.status === 'pending' || p.status === 'processing';

export function PaperStatus({ paper }) {
  if (isProcessing(paper)) {
    return <Badge tone="blue"><Loader2 className="w-3 h-3 animate-spin" aria-hidden /> {paper.status === 'pending' ? 'Queued' : 'Processing'}</Badge>;
  }
  if (paper.status === 'failed') return <Badge tone="red"><AlertTriangle className="w-3 h-3" aria-hidden /> Failed</Badge>;
  return <Badge tone="green">Ready</Badge>;
}

export default function PaperList({ papers, onOpen }) {
  if (!papers.length) {
    return (
      <Card>
        <EmptyState icon={FileText} title="No past papers yet"
          description="Add past exam papers to see which topics carry the most marks and to practise real exam questions." />
      </Card>
    );
  }
  return (
    <Card as="ul" className="divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
      {papers.map(p => (
        <li key={p.id}>
          <button type="button" onClick={() => onOpen(p)}
            className="w-full text-left p-4 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:bg-slate-50 dark:focus-visible:bg-slate-800">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 dark:bg-blue-950 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5 text-[#3555F5]" aria-hidden />
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">{p.title || 'Untitled paper'}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {[p.year, p.subjectName, !isProcessing(p) && p.status !== 'failed'
                  ? `${p.questionCount ?? 0} question${p.questionCount === 1 ? '' : 's'}${p.totalMarks ? ` · ${p.totalMarks} marks` : ''}` : null]
                  .filter(Boolean).join(' · ')}
              </p>
              {p.status === 'failed' && p.error && <p className="text-xs text-rose-600 dark:text-rose-400 mt-0.5 line-clamp-2">{p.error}</p>}
            </div>
            <PaperStatus paper={p} />
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden />
          </button>
        </li>
      ))}
    </Card>
  );
}
