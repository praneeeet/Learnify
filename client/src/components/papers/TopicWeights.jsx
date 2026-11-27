// Topic weights from past papers: marks share vs your mastery (chart + table), high-weight/low-mastery topics flagged.
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { CalendarRange, Target, Scale } from 'lucide-react';
import { pastPapers } from '../../services/api';
import { useAsync } from '../../hooks/useAsync';
import { Badge, Card, EmptyState, ErrorState, Field, ProgressBar, Select, Skeleton, masteryTone } from '../ui';

// Categorical slots 1–2 of the validated reference palette, stepped per theme.
const SERIES = {
  light: { share: '#2a78d6', mastery: '#eb6834', grid: '#e2e8f0', tick: '#64748b', cursor: 'rgba(148,163,184,0.12)' },
  dark: { share: '#3987e5', mastery: '#d95926', grid: '#1e293b', tick: '#94a3b8', cursor: 'rgba(148,163,184,0.10)' },
};
const MASTERY_FOCUS = 60;
const CHART_TOPICS = 10;

function useIsDark() {
  const get = () => typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  const [dark, setDark] = useState(get);
  useEffect(() => {
    const obs = new MutationObserver(() => setDark(get()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  return dark;
}

export default function TopicWeights({ subjects, exams }) {
  const [subjectId, setSubjectId] = useState('');
  const [examId, setExamId] = useState('');
  const { data, error, loading, reload } = useAsync(
    () => pastPapers.topicWeights({ subjectId: subjectId || undefined, examId: examId || undefined }),
    [subjectId, examId],
  );
  const dark = useIsDark();
  const colors = dark ? SERIES.dark : SERIES.light;

  const rows = useMemo(() => {
    const topics = data?.topics || [];
    const maxShare = Math.max(0, ...topics.map(t => Number(t.share) || 0));
    const scale = maxShare > 0 && maxShare <= 1 ? 100 : 1; // accept 0–1 or 0–100
    const withPct = topics.map(t => ({ ...t, sharePct: (Number(t.share) || 0) * scale, masteryPct: Number(t.mastery) || 0 }));
    const avg = withPct.length ? withPct.reduce((s, t) => s + t.sharePct, 0) / withPct.length : 0;
    return withPct
      .map(t => ({ ...t, focus: t.sharePct >= avg && t.masteryPct < MASTERY_FOCUS, priority: t.sharePct * (1 - t.masteryPct / 100) }))
      .sort((a, b) => b.sharePct - a.sharePct);
  }, [data]);

  const chartRows = rows.slice(0, CHART_TOPICS).map(t => ({
    name: t.label.length > 22 ? `${t.label.slice(0, 21)}…` : t.label,
    full: t.label, share: Math.round(t.sharePct * 10) / 10, mastery: Math.round(t.masteryPct), focus: t.focus,
  }));
  const focusTopics = rows.filter(t => t.focus).sort((a, b) => b.priority - a.priority);

  return (
    <div className="space-y-4">
      <Card className="p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="grid grid-cols-2 gap-3 sm:w-[28rem]">
          <Field label="Subject">
            <Select value={subjectId} onChange={e => setSubjectId(e.target.value)}>
              <option value="">All subjects</option>
              {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <Field label="Exam">
            <Select value={examId} onChange={e => setExamId(e.target.value)}>
              <option value="">Any exam</option>
              {exams.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
          </Field>
        </div>
        <Link to="/planner" className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl bg-[#3555F5] text-white hover:bg-[#2542D0]">
          <CalendarRange className="w-4 h-4" aria-hidden /> Plan by marks
        </Link>
      </Card>

      {error ? <ErrorState error={error} onRetry={reload} />
        : loading && !data ? <Skeleton className="h-80 rounded-3xl" />
          : !rows.length ? (
            <Card>
              <EmptyState icon={Scale} title="No topic weights yet"
                description={data?.paperCount ? 'The papers for this filter have no questions mapped to concepts yet.' : 'Add past papers — we count how many marks each topic carries so you can study what scores.'} />
            </Card>
          ) : (
            <>
              <p className="text-xs text-slate-500 dark:text-slate-400">Based on {data?.paperCount ?? 0} paper{data?.paperCount === 1 ? '' : 's'} · {rows.length} topic{rows.length === 1 ? '' : 's'}</p>

              {focusTopics.length > 0 && (
                <Card className="p-4 border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/30">
                  <p className="font-bold text-sm text-amber-900 dark:text-amber-200 flex items-center gap-2"><Target className="w-4 h-4" aria-hidden /> Focus here first</p>
                  <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">These topics carry an above-average share of marks while your mastery is below {MASTERY_FOCUS}%.</p>
                  <ul className="flex flex-wrap gap-2 mt-2">
                    {focusTopics.slice(0, 6).map(t => (
                      <li key={t.conceptId}>
                        <Link to={`/practice?tab=quiz&concept=${t.conceptId}`} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:border-amber-400">
                          {t.label} <span className="text-slate-400">{Math.round(t.sharePct)}% of marks · {Math.round(t.masteryPct)}% mastery</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}

              <Card className="p-4 sm:p-5">
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">Marks share vs your mastery</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">Top {chartRows.length} topics by share of marks (%).</p>
                <div style={{ height: chartRows.length * 46 + 60 }} role="img"
                  aria-label={`Bar chart comparing marks share and mastery for ${chartRows.length} topics. The table below lists the same data.`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartRows} layout="vertical" margin={{ top: 4, right: 12, bottom: 4, left: 0 }} barGap={2} barCategoryGap="22%">
                      <CartesianGrid horizontal={false} stroke={colors.grid} />
                      <XAxis type="number" domain={[0, 100]} tickFormatter={v => `${v}%`} tick={{ fill: colors.tick, fontSize: 11 }} axisLine={false} tickLine={false} />
                      <YAxis type="category" dataKey="name" width={118} tick={{ fill: colors.tick, fontSize: 11 }} axisLine={false} tickLine={false} />
                      <Tooltip content={<ChartTooltip />} cursor={{ fill: colors.cursor }} />
                      <Legend verticalAlign="top" align="left" iconType="circle" iconSize={8} height={28}
                        formatter={v => <span style={{ color: colors.tick, fontSize: 12 }}>{v}</span>} />
                      <Bar dataKey="share" name="Marks share" fill={colors.share} radius={[0, 4, 4, 0]} maxBarSize={14} />
                      <Bar dataKey="mastery" name="Your mastery" fill={colors.mastery} radius={[0, 4, 4, 0]} maxBarSize={14} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>

              <Card className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <caption className="sr-only">Topic weights: share of past-paper marks and your mastery per topic</caption>
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs text-slate-500 dark:text-slate-400">
                      <tr>
                        <th scope="col" className="text-left font-semibold px-4 py-2.5">Topic</th>
                        <th scope="col" className="text-right font-semibold px-3 py-2.5 hidden sm:table-cell">Appears</th>
                        <th scope="col" className="text-right font-semibold px-3 py-2.5 hidden sm:table-cell">Papers</th>
                        <th scope="col" className="text-right font-semibold px-3 py-2.5 hidden md:table-cell">Marks</th>
                        <th scope="col" className="text-right font-semibold px-3 py-2.5">Share</th>
                        <th scope="col" className="text-left font-semibold px-4 py-2.5 w-32 sm:w-44">Mastery</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {rows.map(t => {
                        const tone = masteryTone(t.masteryPct, 1);
                        return (
                          <tr key={t.conceptId} className={t.focus ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''}>
                            <th scope="row" className="text-left font-normal px-4 py-2.5">
                              <Link to={`/graph?concept=${t.conceptId}`} className="font-semibold text-slate-800 dark:text-slate-100 hover:text-[#3555F5]">{t.label}</Link>
                              <span className="block text-[11px] text-slate-400">{t.subjectName}</span>
                              {t.focus && <Badge tone="amber" className="mt-1"><Target className="w-3 h-3" aria-hidden /> Focus</Badge>}
                            </th>
                            <td className="text-right px-3 py-2.5 hidden sm:table-cell text-slate-600 dark:text-slate-300">{t.appearances ?? '—'}</td>
                            <td className="text-right px-3 py-2.5 hidden sm:table-cell text-slate-600 dark:text-slate-300">{t.papers ?? '—'}</td>
                            <td className="text-right px-3 py-2.5 hidden md:table-cell text-slate-600 dark:text-slate-300">{t.totalMarks != null ? Math.round(t.totalMarks * 10) / 10 : '—'}</td>
                            <td className="text-right px-3 py-2.5 font-semibold text-slate-900 dark:text-white">{Math.round(t.sharePct * 10) / 10}%</td>
                            <td className="px-4 py-2.5">
                              <div className="flex items-center gap-2">
                                <ProgressBar value={t.masteryPct} color={tone.color} className="flex-1" label={`${t.label} mastery`} />
                                <span className="text-xs font-semibold text-slate-500 w-9 text-right">{Math.round(t.masteryPct)}%</span>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}
    </div>
  );
}

function ChartTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg px-3 py-2 text-xs">
      <p className="font-bold text-slate-900 dark:text-white mb-1">{row.full}</p>
      {payload.map(p => (
        <p key={p.dataKey} className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: p.color }} aria-hidden />
          {p.name}: <span className="font-semibold text-slate-900 dark:text-white">{p.value}%</span>
        </p>
      ))}
      {row.focus && <p className="mt-1 font-semibold text-amber-700 dark:text-amber-300">High weight, low mastery</p>}
    </div>
  );
}
