// Accessible list alternative to the SVG graph (small screens, screen readers).
import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Badge, Card, Input, ProgressBar, cx, masteryTone } from '../ui';

export default function ConceptList({ nodes, edges, selectedId, onSelect }) {
  const [q, setQ] = useState('');
  const byId = useMemo(() => new Map(nodes.map(n => [n.id, n])), [nodes]);
  const prereqsOf = useMemo(() => {
    const m = new Map();
    edges.forEach(e => { if (!m.has(e.to)) m.set(e.to, []); m.get(e.to).push(e.from); });
    return m;
  }, [edges]);

  const groups = useMemo(() => {
    const term = q.trim().toLowerCase();
    const g = new Map();
    nodes.filter(n => !term || n.label.toLowerCase().includes(term))
      .sort((a, b) => (a.mastery ?? 0) - (b.mastery ?? 0) || a.label.localeCompare(b.label))
      .forEach(n => {
        const key = n.subjectName || 'No subject';
        if (!g.has(key)) g.set(key, []);
        g.get(key).push(n);
      });
    return [...g.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [nodes, q]);

  return (
    <div className="space-y-4">
      <div className="relative max-w-sm">
        <label htmlFor="concept-filter" className="sr-only">Filter concepts</label>
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden />
        <Input id="concept-filter" value={q} onChange={e => setQ(e.target.value)} placeholder="Filter concepts" className="pl-9" />
      </div>
      {!groups.length && <p className="text-sm text-slate-500">No concepts match “{q}”.</p>}
      {groups.map(([subject, list], gi) => (
        <section key={subject} aria-labelledby={`concept-grp-${gi}`}>
          <h3 id={`concept-grp-${gi}`} className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">{subject} · {list.length}</h3>
          <Card as="ul" className="divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            {list.map(n => {
              const t = masteryTone(n.mastery ?? 0, n.evidenceCount ?? 0);
              const prereqs = (prereqsOf.get(n.id) || []).map(id => byId.get(id)?.label).filter(Boolean);
              return (
                <li key={n.id}>
                  <button type="button" onClick={() => onSelect(n.id)} aria-pressed={selectedId === n.id}
                    className={cx('w-full text-left p-3 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:bg-slate-50 dark:focus-visible:bg-slate-800',
                      selectedId === n.id && 'bg-blue-50 dark:bg-blue-950/40')}>
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: t.color }} aria-hidden />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-semibold text-slate-900 dark:text-white truncate">{n.label}</span>
                      {prereqs.length > 0 && <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">Needs: {prereqs.join(', ')}</span>}
                    </span>
                    <span className="hidden sm:block w-24"><ProgressBar value={n.mastery ?? 0} color={t.color} label={`${n.label} mastery`} /></span>
                    <span className="text-xs font-semibold text-slate-500 w-9 text-right">{n.evidenceCount ? `${Math.round(n.mastery ?? 0)}%` : '—'}</span>
                    <Badge tone={t.tone}>{t.label}</Badge>
                  </button>
                </li>
              );
            })}
          </Card>
        </section>
      ))}
    </div>
  );
}
