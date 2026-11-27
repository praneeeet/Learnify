// Readiness stat cards + confidence calibration insight (from GET /gaps readiness).
import React from 'react';
import { Gauge, Lock, Target, BookOpenCheck, Scale } from 'lucide-react';
import { Card, StatCard } from '../ui';
import { pct } from '../practice/shared';

export default function ReadinessPanel({ readiness }) {
  if (!readiness) return null;
  const { overall, blockedTopics, quizAccuracy, coverage, calibration } = readiness;
  const toneFor = v => (v == null ? 'slate' : v >= 80 ? 'green' : v >= 50 ? 'amber' : 'red');
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Gauge} label="Exam readiness" value={pct(overall)} tone={toneFor(overall)} hint="Weighted by past-paper marks" />
        <StatCard icon={Lock} label="Blocked topics" value={blockedTopics ?? 0} tone={blockedTopics ? 'red' : 'green'} hint="Held back by a weak prerequisite" />
        <StatCard icon={Target} label="Quiz accuracy" value={pct(quizAccuracy)} tone={toneFor(quizAccuracy)} />
        <StatCard icon={BookOpenCheck} label="Coverage" value={pct(coverage)} tone="blue" hint="Concepts with evidence" />
      </div>
      {calibration && <CalibrationInsight calibration={calibration} />}
    </div>
  );
}

function CalibrationInsight({ calibration }) {
  const { sureCorrect = 0, sureWrong = 0, unsureCorrect = 0, unsureWrong = 0 } = calibration;
  const sureTotal = sureCorrect + sureWrong;
  const unsureTotal = unsureCorrect + unsureWrong;
  if (!sureTotal && !unsureTotal) {
    return (
      <Card className="p-4 text-sm text-slate-500 dark:text-slate-400 flex items-center gap-3">
        <Scale className="w-5 h-5 text-slate-400 shrink-0" aria-hidden />
        Rate your confidence when answering questions and cards — we will show how well your confidence matches your results.
      </Card>
    );
  }
  const sureAcc = sureTotal ? Math.round((sureCorrect / sureTotal) * 100) : null;
  const unsureAcc = unsureTotal ? Math.round((unsureCorrect / unsureTotal) * 100) : null;
  let insight;
  if (sureAcc != null && sureAcc < 75 && sureTotal >= 4) {
    insight = `When you feel sure you are right only ${sureAcc}% of the time — you may be overconfident. Treat "sure" answers as review candidates.`;
  } else if (unsureAcc != null && unsureAcc >= 70 && unsureTotal >= 4) {
    insight = `You are right ${unsureAcc}% of the time even when unsure — you know more than you think. Trust your first instinct a bit more.`;
  } else if (sureAcc != null) {
    insight = `When you feel sure you are right ${sureAcc}% of the time${unsureAcc != null ? `, and ${unsureAcc}% when unsure` : ''}. Your confidence is a useful signal.`;
  } else {
    insight = `When unsure you are right ${unsureAcc}% of the time. Mark answers as "Sure" when you are, to calibrate further.`;
  }
  const cells = [
    { label: 'Sure & right', value: sureCorrect, cls: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200' },
    { label: 'Sure & wrong', value: sureWrong, cls: 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200' },
    { label: 'Unsure & right', value: unsureCorrect, cls: 'bg-blue-50 text-blue-800 dark:bg-blue-950/40 dark:text-blue-200' },
    { label: 'Unsure & wrong', value: unsureWrong, cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200' },
  ];
  return (
    <Card className="p-4 flex flex-col md:flex-row md:items-center gap-4">
      <div className="flex items-start gap-3 flex-1">
        <Scale className="w-5 h-5 text-[#3555F5] shrink-0 mt-0.5" aria-hidden />
        <div>
          <p className="font-bold text-sm text-slate-900 dark:text-white">Confidence calibration</p>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">{insight}</p>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-1.5 shrink-0 md:w-64">
        {cells.map(c => (
          <div key={c.label} className={`rounded-xl px-2.5 py-1.5 ${c.cls}`}>
            <dt className="text-[10px] font-semibold opacity-80">{c.label}</dt>
            <dd className="text-sm font-bold">{c.value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
