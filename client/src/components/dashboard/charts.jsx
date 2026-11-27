// Recharts building blocks for the analytics page: theme (light/dark), card shell with table view, tooltips, charts.
import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from 'recharts';
import { Card } from '../ui';
import { parseISO } from '../planner/plannerUtils';

// Validated with the dataviz palette checker against white (light) and slate-900 (dark) card surfaces.
const THEMES = {
  light: {
    surface: '#ffffff', series1: '#3555F5', series2: '#eb6834', grid: '#e2e8f0', axis: '#64748b', cursor: 'rgba(148,163,184,0.16)',
  },
  dark: {
    surface: '#0f172a', series1: '#6d86ff', series2: '#d95926', grid: '#1e293b', axis: '#94a3b8', cursor: 'rgba(148,163,184,0.12)',
  },
};

/** Follows the `dark` class on <html> (Tailwind darkMode: 'class'). */
export function useChartTheme() {
  const read = () => (typeof document !== 'undefined' && document.documentElement.classList.contains('dark') ? 'dark' : 'light');
  const [mode, setMode] = useState(read);
  useEffect(() => {
    const obs = new MutationObserver(() => setMode(read()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);
  return THEMES[mode];
}

// ---------------------------------------------------------------- formatting
export const shortDate = iso => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso)
  ? parseISO(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  : String(iso ?? ''));
export const weekLabel = w => (w && /^\d{4}-\d{2}-\d{2}/.test(w) ? `w/c ${shortDate(w)}` : String(w ?? ''));
export const fmtNumber = v => (v == null ? '–' : Number(v).toLocaleString(undefined, { maximumFractionDigits: 1 }));

// ---------------------------------------------------------------- shell
export function DataTable({ columns, rows, caption }) {
  return (
    <div className="overflow-x-auto max-h-64 overflow-y-auto rounded-xl border border-slate-100 dark:border-slate-800">
      <table className="w-full text-xs">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800">
          <tr>
            {columns.map(c => (
              <th key={c.key} scope="col" className={`px-3 py-1.5 font-semibold text-slate-600 dark:text-slate-300 ${c.numeric ? 'text-right' : 'text-left'}`}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
              {columns.map(c => (
                <td key={c.key} className={`px-3 py-1.5 text-slate-700 dark:text-slate-200 ${c.numeric ? 'text-right tabular-nums' : ''}`}>
                  {c.format ? c.format(r[c.key], r) : r[c.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ChartCard({ title, subtitle, isEmpty, emptyText, table, height = 220, children, footer, className = '' }) {
  return (
    <Card className={`p-4 sm:p-5 flex flex-col min-w-0 ${className}`}>
      <h2 className="font-bold text-slate-900 dark:text-white text-sm">{title}</h2>
      {subtitle && <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
      <div className="mt-3 flex-1">
        {isEmpty ? (
          <div className="flex items-center justify-center text-center text-xs text-slate-400 dark:text-slate-500 px-6 rounded-2xl bg-slate-50 dark:bg-slate-800/40" style={{ height }}>
            {emptyText}
          </div>
        ) : (
          <div style={{ height }} className="w-full min-w-0">{children}</div>
        )}
      </div>
      {footer}
      {table && !isEmpty && (
        <details className="mt-3 group">
          <summary className="text-xs font-semibold text-[#3555F5] cursor-pointer select-none rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50 w-fit">
            View as table
          </summary>
          <div className="mt-2"><DataTable {...table} caption={title} /></div>
        </details>
      )}
    </Card>
  );
}

/** Tooltip rendered as HTML so it follows the app's dark mode. rows(payload) -> [{label, value, color?}] */
function TooltipBox({ active, payload, label, labelFormatter, rows }) {
  if (!active || !payload?.length) return null;
  const items = rows ? rows(payload[0].payload, payload) : payload.map(p => ({ label: p.name, value: p.value, color: p.color }));
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg px-3 py-2 text-xs">
      <p className="font-semibold text-slate-800 dark:text-slate-100 mb-1">{labelFormatter ? labelFormatter(label) : label}</p>
      {items.map(it => (
        <p key={it.label} className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
          {it.color && <span className="w-2 h-2 rounded-full" style={{ backgroundColor: it.color }} aria-hidden />}
          <span>{it.label}</span>
          <span className="ml-auto pl-3 font-semibold text-slate-900 dark:text-white tabular-nums">{it.value}</span>
        </p>
      ))}
    </div>
  );
}

const axisProps = theme => ({
  tick: { fill: theme.axis, fontSize: 11 },
  tickLine: false,
  axisLine: { stroke: theme.grid },
});

// ---------------------------------------------------------------- charts

/** Single-series column chart over dates. */
export function DailyBarChart({ data, xKey = 'date', yKey, name, format = fmtNumber, xFormat = shortDate, allowDecimals = false }) {
  const theme = useChartTheme();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 4, left: -12, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={theme.grid} strokeWidth={1} />
        <XAxis dataKey={xKey} tickFormatter={xFormat} minTickGap={16} {...axisProps(theme)} />
        <YAxis allowDecimals={allowDecimals} width={44} {...axisProps(theme)} axisLine={false} />
        <Tooltip cursor={{ fill: theme.cursor }}
          content={<TooltipBox labelFormatter={xFormat} rows={row => [{ label: name, value: format(row[yKey]), color: theme.series1 }]} />} />
        <Bar dataKey={yKey} name={name} fill={theme.series1} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Weekly quiz accuracy line (0–100 %). */
export function AccuracyLineChart({ data }) {
  const theme = useChartTheme();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke={theme.grid} strokeWidth={1} />
        <XAxis dataKey="week" tickFormatter={weekLabel} minTickGap={16} {...axisProps(theme)} />
        <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={v => `${v}%`} width={44} {...axisProps(theme)} axisLine={false} />
        <Tooltip cursor={{ stroke: theme.axis, strokeWidth: 1 }}
          content={<TooltipBox labelFormatter={weekLabel} rows={row => [
            { label: 'Accuracy', value: `${Math.round(row.accuracy)}%`, color: theme.series1 },
            { label: 'Questions', value: fmtNumber(row.attempts) },
          ]} />} />
        <Line type="monotone" dataKey="accuracy" name="Accuracy" stroke={theme.series1} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"
          dot={{ r: 4, fill: theme.series1, stroke: theme.surface, strokeWidth: 2 }}
          activeDot={{ r: 6, fill: theme.series1, stroke: theme.surface, strokeWidth: 2 }} isAnimationActive={false} connectNulls />
      </LineChart>
    </ResponsiveContainer>
  );
}

/** Horizontal bars: mastery per subject (0–100). */
export function MasteryBarChart({ data }) {
  const theme = useChartTheme();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 36, left: 0, bottom: 0 }}>
        <CartesianGrid horizontal={false} stroke={theme.grid} strokeWidth={1} />
        <XAxis type="number" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={v => `${v}%`} {...axisProps(theme)} />
        <YAxis type="category" dataKey="subject" width={112} {...axisProps(theme)} axisLine={false}
          tickFormatter={s => (String(s).length > 16 ? `${String(s).slice(0, 15)}…` : s)} />
        <Tooltip cursor={{ fill: theme.cursor }}
          content={<TooltipBox rows={row => [
            { label: 'Mastery', value: `${Math.round(row.mastery)}%`, color: theme.series1 },
            { label: 'Concepts', value: fmtNumber(row.concepts) },
          ]} />} />
        <Bar dataKey="mastery" name="Mastery" fill={theme.series1} radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={false}
          label={{ position: 'right', fill: theme.axis, fontSize: 11, formatter: v => `${Math.round(v)}%` }} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Stacked horizontal bars: correct vs wrong for each confidence level. */
export function CalibrationChart({ data }) {
  const theme = useChartTheme();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid horizontal={false} stroke={theme.grid} strokeWidth={1} />
        <XAxis type="number" allowDecimals={false} {...axisProps(theme)} />
        <YAxis type="category" dataKey="level" width={64} {...axisProps(theme)} axisLine={false} />
        <Tooltip cursor={{ fill: theme.cursor }}
          content={<TooltipBox rows={row => {
            const total = row.correct + row.wrong;
            const pct = v => (total ? ` (${Math.round((v / total) * 100)}%)` : '');
            return [
              { label: 'Correct', value: `${row.correct}${pct(row.correct)}`, color: theme.series1 },
              { label: 'Wrong', value: `${row.wrong}${pct(row.wrong)}`, color: theme.series2 },
            ];
          }} />} />
        <Legend verticalAlign="top" align="left" height={28} iconType="circle" iconSize={8}
          formatter={v => <span style={{ color: theme.axis, fontSize: 12 }}>{v}</span>} />
        <Bar dataKey="correct" name="Correct" stackId="a" fill={theme.series1} stroke={theme.surface} strokeWidth={2} maxBarSize={24} isAnimationActive={false} />
        <Bar dataKey="wrong" name="Wrong" stackId="a" fill={theme.series2} stroke={theme.surface} strokeWidth={2} radius={[0, 4, 4, 0]} maxBarSize={24} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}
