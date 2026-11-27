// One knowledge gap with mastery, reason, prerequisites, root concept and actions.
import React, { forwardRef } from 'react';
import { Link } from 'react-router-dom';
import { Search, HeartPulse, Compass, CalendarPlus, GitBranch, Network, CheckCircle2, ArrowRight } from 'lucide-react';
import { Badge, Button, ProgressBar, cx, masteryTone } from '../ui';

export const SEVERITY = {
  critical: { tone: 'red', label: 'Critical', rank: 0 },
  high: { tone: 'amber', label: 'High', rank: 1 },
  medium: { tone: 'blue', label: 'Medium', rank: 2 },
};
const STATUS = { open: { tone: 'slate', label: 'Open' }, healing: { tone: 'violet', label: 'Healing' }, healed: { tone: 'green', label: 'Healed' } };

const GapCard = forwardRef(function GapCard({ gap, highlighted, onTrace, onHeal, onResources, onPlan, planning, plannedTasks }, ref) {
  const sev = SEVERITY[gap.severity] || SEVERITY.medium;
  const status = STATUS[gap.status] || STATUS.open;
  const tone = masteryTone(gap.mastery ?? 0, 1);
  const healed = gap.status === 'healed';
  return (
    <article ref={ref} aria-labelledby={`gap-${gap.id}-title`} tabIndex={-1}
      className={cx('bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-3xl shadow-sm p-5 space-y-3 outline-none transition-shadow',
        highlighted && 'ring-2 ring-[#3555F5] shadow-lg')}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={`gap-${gap.id}-title`} className="font-bold text-slate-900 dark:text-white break-words">{gap.concept}</h3>
          {gap.subject && <p className="text-xs text-slate-500 dark:text-slate-400">{gap.subject}</p>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone={sev.tone}>{sev.label}</Badge>
          <Badge tone={status.tone}>{status.label}</Badge>
        </div>
      </div>

      <div>
        <div className="flex justify-between text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
          <span>Mastery</span><span>{Math.round(gap.mastery ?? 0)}%</span>
        </div>
        <ProgressBar value={gap.mastery ?? 0} color={tone.color} label={`${gap.concept} mastery`} />
      </div>

      {gap.reason && <p className="text-sm text-slate-600 dark:text-slate-300">{gap.reason}</p>}

      {gap.rootConcept && (
        <p className="text-xs flex flex-wrap items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <GitBranch className="w-3.5 h-3.5 text-rose-500" aria-hidden />
          <span className="font-semibold">Root cause:</span>
          <Badge tone="red">{gap.rootConcept.label} · {Math.round(gap.rootConcept.mastery ?? 0)}%</Badge>
        </p>
      )}

      {gap.prerequisites?.length > 0 && (
        <div className="text-xs">
          <p className="font-semibold text-slate-500 dark:text-slate-400 mb-1">Builds on</p>
          <ul className="flex flex-wrap gap-1.5">
            {gap.prerequisites.map(p => {
              const t = masteryTone(p.mastery ?? 0, 1);
              return (
                <li key={p.id}>
                  <Link to={`/graph?concept=${p.id}`} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200">
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: t.color }} aria-hidden />
                    {p.label} <span className="text-slate-400">{Math.round(p.mastery ?? 0)}%</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {gap.status === 'healing' && (
        <p className="text-xs text-violet-700 dark:text-violet-300">
          Healing: {Math.min(3, gap.correctStreak ?? 0)} of 3 correct{gap.healDays != null ? ` · ${gap.healDays} of 2 days` : ''}
        </p>
      )}

      {plannedTasks && (
        <p className="text-xs flex flex-wrap items-center gap-1.5 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl px-3 py-2">
          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden />
          {plannedTasks.length} remediation task{plannedTasks.length === 1 ? '' : 's'} added to your plan.
          <Link to="/planner" className="font-semibold underline inline-flex items-center gap-0.5">Open planner <ArrowRight className="w-3 h-3" aria-hidden /></Link>
        </p>
      )}

      <div className="flex flex-wrap gap-2 pt-1">
        {!healed && <Button size="sm" icon={Search} onClick={() => onTrace(gap)}>Find the root cause</Button>}
        {!healed && <Button size="sm" variant="secondary" icon={HeartPulse} onClick={() => onHeal(gap)}>Heal</Button>}
        <Button size="sm" variant="secondary" icon={Compass} onClick={() => onResources(gap)}>Find resources</Button>
        {!healed && <Button size="sm" variant="secondary" icon={CalendarPlus} loading={planning} onClick={() => onPlan(gap)}>Plan remediation</Button>}
        <Link to={`/graph?concept=${gap.conceptId}`} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">
          <Network className="w-4 h-4" aria-hidden /> In graph
        </Link>
      </div>
    </article>
  );
});

export default GapCard;
