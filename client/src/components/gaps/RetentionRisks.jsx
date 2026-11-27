// Concepts at risk of being forgotten (due / overdue cards) with a "Review now" link.
import React from 'react';
import { Link } from 'react-router-dom';
import { Clock, RotateCcw } from 'lucide-react';
import { Badge, Card, EmptyState } from '../ui';

function riskBadge(risk) {
  if (risk == null) return null;
  if (typeof risk === 'number') {
    const v = risk <= 1 ? risk * 100 : risk; // accept 0-1 or 0-100
    const tone = v >= 70 ? 'red' : v >= 40 ? 'amber' : 'slate';
    return <Badge tone={tone}>{Math.round(v)}% risk</Badge>;
  }
  const s = String(risk).toLowerCase();
  const tone = s === 'high' ? 'red' : s === 'medium' ? 'amber' : 'slate';
  return <Badge tone={tone}>{s.charAt(0).toUpperCase() + s.slice(1)} risk</Badge>;
}

export default function RetentionRisks({ items }) {
  if (!items?.length) {
    return (
      <Card>
        <EmptyState icon={Clock} title="Nothing is fading" description="Concepts with overdue flashcards will appear here before you forget them." className="py-8" />
      </Card>
    );
  }
  return (
    <Card className="divide-y divide-slate-100 dark:divide-slate-800">
      {items.map(r => (
        <div key={r.conceptId} className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">{r.concept}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {r.subject ? `${r.subject} · ` : ''}{r.dueCards ?? 0} card{r.dueCards === 1 ? '' : 's'} due
              {r.overdueDays > 0 ? ` · ${Math.round(r.overdueDays)} day${Math.round(r.overdueDays) === 1 ? '' : 's'} overdue` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {riskBadge(r.risk)}
            <Link to={`/practice?tab=flashcards&concept=${r.conceptId}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-[#3555F5] text-white hover:bg-[#2542D0]">
              <RotateCcw className="w-3.5 h-3.5" aria-hidden /> Review now
            </Link>
          </div>
        </div>
      ))}
    </Card>
  );
}
