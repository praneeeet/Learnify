// Misconceptions (wrong belief vs correction) with "mark resolved".
import React, { useState } from 'react';
import { AlertTriangle, Check, XCircle, CheckCircle2 } from 'lucide-react';
import { misconceptions as misApi } from '../../services/api';
import { useToast } from '../Toast';
import { Badge, Button, Card, EmptyState, timeAgo } from '../ui';
import { CitationLink } from '../practice/shared';

export default function MisconceptionList({ items, onResolved }) {
  const toast = useToast();
  const [pending, setPending] = useState(null);

  const resolve = async m => {
    setPending(m.id);
    try {
      await misApi.update(m.id, { resolved: true });
      onResolved(m.id);
      toast.success('Marked as resolved');
    } catch (err) {
      toast.error(err);
    } finally {
      setPending(null);
    }
  };

  if (!items?.length) {
    return (
      <Card>
        <EmptyState icon={AlertTriangle} title="No misconceptions detected"
          description="When you answer confidently but wrongly, or repeat the same mistake, we note the wrong belief here." className="py-8" />
      </Card>
    );
  }

  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {items.map(m => (
        <li key={m.id}>
          <Card className="p-4 h-full flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-bold text-sm text-slate-900 dark:text-white break-words">{m.title || m.concept}</p>
                {m.concept && m.title && <p className="text-xs text-slate-500 dark:text-slate-400">{m.concept}</p>}
              </div>
              {m.occurrences > 0 && <Badge tone="amber">×{m.occurrences}</Badge>}
            </div>
            <div className="grid gap-2 text-sm">
              <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-2.5">
                <p className="text-[11px] font-bold text-rose-700 dark:text-rose-300 flex items-center gap-1"><XCircle className="w-3.5 h-3.5" aria-hidden /> You believed</p>
                <p className="text-rose-900 dark:text-rose-100 mt-0.5">{m.wrongBelief}</p>
              </div>
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-2.5">
                <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" aria-hidden /> Actually</p>
                <p className="text-emerald-900 dark:text-emerald-100 mt-0.5">{m.correction}</p>
              </div>
            </div>
            <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {m.citation && <CitationLink citation={m.citation} />}
                {m.lastSeenAt && <span className="text-[11px] text-slate-400">Last seen {timeAgo(m.lastSeenAt)}</span>}
              </div>
              <Button size="sm" variant="secondary" icon={Check} loading={pending === m.id} onClick={() => resolve(m)}>Mark resolved</Button>
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}
