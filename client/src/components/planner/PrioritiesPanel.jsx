import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { TrendingUp, CalendarPlus, PenLine } from 'lucide-react';
import { planner as plannerApi, tasks as tasksApi } from '../../services/api';
import { useAsync } from '../../hooks/useAsync';
import { Card, Button, Skeleton, ErrorState, EmptyState, ProgressBar, masteryTone, Badge } from '../ui';
import { useToast } from '../Toast';
import { addDays, todayISO, fmtDate, fmtMinutes } from './plannerUtils';

const pct = v => (v == null ? null : Math.round(Number(v) <= 1 ? Number(v) * 100 : Number(v)));
const num = (v, d = 1) => (v == null || Number.isNaN(Number(v)) ? '–' : Number(v).toFixed(d));

/** Ranked "what to study next" list from /planner/priorities. onTaskCreated(task) */
export default function PrioritiesPanel({ examId, subjects = [], onTaskCreated }) {
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => plannerApi.priorities({ examId: examId || undefined }), [examId]);
  const [adding, setAdding] = useState(null);
  const topics = data?.topics || [];

  const addTask = async topic => {
    setAdding(topic.conceptId);
    try {
      const minutes = Math.max(15, Math.min(120, Math.round(Number(topic.minutes) || 30)));
      const from = todayISO();
      const { days = [] } = await plannerApi.get({ from, to: addDays(from, 27) });
      const free = d => (d.isBusy ? 0 : (d.capacityMinutes || 0) - (d.plannedMinutes || 0));
      const day = days.find(d => free(d) >= minutes) || days.find(d => free(d) >= 15);
      if (!day) {
        toast.error('No free study time in the next 4 weeks. Raise your daily hours in Settings or move some tasks.');
        return;
      }
      const subject = subjects.find(s => s.name === topic.subjectName);
      const { task } = await tasksApi.create({
        title: `Study: ${topic.label}`,
        minutes: Math.min(minutes, free(day)),
        kind: 'practice',
        priority: 1,
        conceptId: topic.conceptId,
        subjectId: subject?.id,
        examId: examId || undefined,
        scheduledDate: day.date,
      });
      toast.success(`Added "${task.title}" on ${fmtDate(day.date)}`);
      onTaskCreated?.(task);
    } catch (err) {
      toast.error(err);
    } finally {
      setAdding(null);
    }
  };

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#3555F5]" aria-hidden /> Study priorities
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Topics ranked by expected marks per hour of study.</p>
        </div>
        {data && <Button size="xs" variant="ghost" onClick={reload} loading={loading}>Refresh</Button>}
      </div>
      {loading && !data ? (
        <div className="space-y-2">{[0, 1, 2].map(i => <Skeleton key={i} className="h-16" />)}</div>
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : topics.length === 0 ? (
        <EmptyState icon={TrendingUp} title="No topics to rank yet"
          description="Upload course materials so Learnify can build your concept map, then add an exam to weight topics by past-paper marks."
          action={<Link to="/materials" className="text-sm font-semibold text-[#3555F5] hover:underline">Upload materials</Link>} />
      ) : (
        <ol className="space-y-2">
          {topics.map((t, i) => {
            const tone = masteryTone(t.mastery ?? 0, 1);
            const weight = pct(t.examWeight);
            return (
              <li key={t.conceptId} className="rounded-2xl border border-slate-100 dark:border-slate-800 p-3 flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <span className="w-7 h-7 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Link to={`/graph?concept=${t.conceptId}`} className="text-sm font-semibold text-slate-800 dark:text-slate-100 hover:text-[#3555F5] hover:underline truncate">
                        {t.label}
                      </Link>
                      {t.subjectName && <span className="text-[11px] text-slate-400">{t.subjectName}</span>}
                    </div>
                    {t.reason && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t.reason}</p>}
                    <div className="mt-2 grid grid-cols-[auto_1fr] sm:grid-cols-[auto_minmax(0,10rem)] items-center gap-x-2">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 w-24">Mastery {Math.round(t.mastery ?? 0)}%</span>
                      <ProgressBar value={t.mastery ?? 0} color={tone.color} label={`Mastery of ${t.label}`} />
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {weight != null && <Badge tone="blue">Exam weight {weight}%</Badge>}
                      <Badge tone="green">{num(t.marksPerHour)} marks/hour</Badge>
                      {t.minutes != null && <Badge tone="slate"><span className="sr-only">Estimated time </span>~{fmtMinutes(t.minutes)}</Badge>}
                      {t.expectedGain != null && <Badge tone="violet">+{num(t.expectedGain)} pts expected</Badge>}
                    </div>
                  </div>
                </div>
                <div className="flex sm:flex-col gap-2 shrink-0">
                  <Button size="sm" icon={CalendarPlus} loading={adding === t.conceptId} disabled={adding != null && adding !== t.conceptId}
                    onClick={() => addTask(t)} aria-label={`Add a study task for ${t.label} on the first day with free time`}>
                    Add study task
                  </Button>
                  <Link to={`/practice?tab=quiz&concept=${t.conceptId}`}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">
                    <PenLine className="w-4 h-4" aria-hidden />Practise
                  </Link>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
