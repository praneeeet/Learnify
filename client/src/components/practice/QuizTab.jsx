// Quiz: filter → load or generate questions → one at a time (graded by the server) → score summary.
import React, { useMemo, useState } from 'react';
import { Sparkles, Play, ListChecks, RotateCcw, CheckCircle2, XCircle, Trophy, AlertTriangle, BookOpen, Globe } from 'lucide-react';
import { quiz } from '../../services/api';
import { useToast } from '../Toast';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, ProgressBar, Select, Tabs } from '../ui';
import QuestionAttempt from './QuestionAttempt';
import { ScoreRing, aiErrorMessage } from './shared';
import { conceptsFor } from './useStudyOptions';

const SOURCES = [
  { value: 'materials', label: 'From my materials', icon: BookOpen },
  { value: 'outside', label: 'Any topic (Outside)', icon: Globe },
];

export default function QuizTab({ options, subjectId, conceptId, materialId }) {
  const toast = useToast();
  const [source, setSource] = useState('materials');
  const [topic, setTopic] = useState('');
  const [filters, setFilters] = useState({
    subjectId: subjectId || '', conceptId: conceptId || '', materialId: materialId || '', weakFirst: true, count: 5,
  });
  const [phase, setPhase] = useState('setup'); // setup | running | done
  const [questions, setQuestions] = useState([]);
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState([]); // {question, result, selectedIndex, confidence}
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState(null);
  const [empty, setEmpty] = useState(false);

  const set = k => e => setFilters(f => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const params = () => ({
    subjectId: filters.subjectId || undefined,
    conceptId: filters.conceptId || undefined,
    materialId: filters.materialId || undefined,
  });

  const begin = qs => {
    setQuestions(qs); setIdx(0); setAnswers([]); setPhase('running'); setEmpty(false); setError(null);
  };

  const start = async () => {
    setLoading(true); setError(null); setEmpty(false);
    try {
      const res = await quiz.questions({ ...params(), limit: Number(filters.count), weakFirst: filters.weakFirst ? 1 : undefined });
      const qs = res.questions || [];
      if (!qs.length) setEmpty(true); else begin(qs);
    } catch (err) {
      setError(err); toast.error(err);
    } finally {
      setLoading(false);
    }
  };

  const generate = async () => {
    if (source === 'outside' && topic.trim().length < 2 && !filters.conceptId && !filters.subjectId) {
      setError(new Error('Enter a topic (at least 2 characters), or select a concept or subject.'));
      return;
    }
    setGenerating(true); setError(null);
    try {
      const body = source === 'outside'
        ? {
            source: 'outside',
            topic: topic.trim() || undefined,
            subjectId: filters.subjectId ? Number(filters.subjectId) : undefined,
            conceptId: filters.conceptId ? Number(filters.conceptId) : undefined,
            count: Number(filters.count),
          }
        : { ...numeric(params()), source: 'materials', count: Number(filters.count) };
      const res = await quiz.generate(body);
      const qs = res.questions || [];
      if (!qs.length) {
        setError(new Error('No questions could be generated for this selection. Try a different topic, subject, concept or material.'));
      } else {
        toast.success(source === 'outside'
          ? `Generated ${qs.length} question${qs.length === 1 ? '' : 's'} on ${topic.trim() || 'your topic'}`
          : `Generated ${qs.length} question${qs.length === 1 ? '' : 's'} from your materials`);
        begin(qs);
      }
    } catch (err) {
      const msg = aiErrorMessage(err, 'Generating questions');
      setError(new Error(msg)); toast.error(msg);
    } finally {
      setGenerating(false);
    }
  };

  const onResult = (result, pick) => {
    setAnswers(a => [...a, { question: questions[idx], result, ...pick }]);
  };
  const next = () => {
    if (idx + 1 < questions.length) setIdx(i => i + 1); else setPhase('done');
  };

  if (phase === 'running') {
    const q = questions[idx];
    return (
      <Card className="p-5 sm:p-6 max-w-3xl mx-auto">
        <QuestionAttempt key={q.id} question={q} context="practice" onResult={onResult} onNext={next}
          nextLabel={idx + 1 < questions.length ? 'Next question' : 'See results'}
          header={
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
                <span>Question {idx + 1} of {questions.length}</span>
                <span className="flex items-center gap-3">
                  <span>{answers.filter(a => a.result.isCorrect).length} correct</span>
                  <button type="button" onClick={() => setPhase(answers.length ? 'done' : 'setup')} className="text-slate-400 hover:text-rose-600 underline">End quiz</button>
                </span>
              </div>
              <ProgressBar value={idx} max={questions.length} label="Quiz progress" />
            </div>
          } />
        <p className="hidden sm:block text-[11px] text-slate-400 mt-4">Shortcuts: 1–4 or A–D choose · G / U / S confidence · Enter checks</p>
      </Card>
    );
  }

  if (phase === 'done') {
    return <QuizSummary answers={answers}
      onNew={() => setPhase('setup')}
      onRetryWrong={() => begin(answers.filter(a => !a.result.isCorrect).map(a => a.question))} />;
  }

  const conceptOptions = conceptsFor(options.concepts, filters.subjectId);
  const materialOptions = filters.subjectId ? options.materials.filter(m => Number(m.subjectId) === Number(filters.subjectId)) : options.materials;

  return (
    <div className="space-y-4 max-w-3xl mx-auto">
      <Card className="p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-slate-900 dark:text-white">Quiz yourself</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {source === 'outside'
                ? 'Generate practice questions on any topic outside your uploaded materials.'
                : 'Questions come from your own materials. Every answer updates your mastery.'}
            </p>
          </div>
          <Tabs tabs={SOURCES} value={source} onChange={v => { setSource(v); setError(null); setEmpty(false); }} />
        </div>

        {source === 'outside' ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Topic to practise" className="sm:col-span-2">
                <Input value={topic} onChange={e => setTopic(e.target.value)} maxLength={200}
                  placeholder="e.g. Bayes’ theorem, Python decorators, TCP vs UDP…" />
              </Field>
              <Field label="Subject (optional)">
                <Select value={filters.subjectId} onChange={e => setFilters(f => ({ ...f, subjectId: e.target.value, conceptId: '', materialId: '' }))}>
                  <option value="">General / No subject</option>
                  {options.subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </Field>
              <Field label="Questions">
                <Select value={filters.count} onChange={set('count')}>
                  {[3, 5, 10].map(n => <option key={n} value={n}>{n}</option>)}
                </Select>
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button icon={Sparkles} onClick={generate} loading={generating}>Generate &amp; start quiz</Button>
            </div>
          </>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Subject">
                <Select value={filters.subjectId} onChange={e => setFilters(f => ({ ...f, subjectId: e.target.value, conceptId: '', materialId: '' }))}>
                  <option value="">All subjects</option>
                  {options.subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </Field>
              <Field label="Concept">
                <Select value={filters.conceptId} onChange={set('conceptId')}>
                  <option value="">Any concept</option>
                  {conceptOptions.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                </Select>
              </Field>
              <Field label="Material">
                <Select value={filters.materialId} onChange={set('materialId')}>
                  <option value="">Any material</option>
                  {materialOptions.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </Select>
              </Field>
              <Field label="Questions">
                <Select value={filters.count} onChange={set('count')}>
                  {[3, 5, 10].map(n => <option key={n} value={n}>{n}</option>)}
                </Select>
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
              <input type="checkbox" checked={filters.weakFirst} onChange={set('weakFirst')} className="rounded accent-[#3555F5]" />
              Weakest concepts first
            </label>
            <div className="flex flex-wrap gap-2">
              <Button icon={Play} onClick={start} loading={loading} disabled={generating}>Start quiz</Button>
              <Button variant="secondary" icon={Sparkles} onClick={generate} loading={generating} disabled={loading}>Generate new questions</Button>
            </div>
          </>
        )}
        {error && <ErrorState error={error} />}
      </Card>

      {empty && (
        <Card>
          <EmptyState icon={ListChecks} title="No questions for this selection yet"
            description="Generate fresh questions from your materials, or widen the filters."
            action={<Button icon={Sparkles} onClick={generate} loading={generating}>Generate questions</Button>} />
        </Card>
      )}
    </div>
  );
}

const numeric = obj => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined).map(([k, v]) => [k, Number(v)]));

function QuizSummary({ answers, onNew, onRetryWrong }) {
  const total = answers.length;
  const correct = answers.filter(a => a.result.isCorrect).length;
  const sureWrong = answers.filter(a => a.confidence === 3 && !a.result.isCorrect).length;
  const misconceptions = answers.filter(a => a.result.misconception).length;

  const byConcept = useMemo(() => {
    const m = new Map();
    for (const a of answers) {
      const key = a.question.conceptLabel || 'Other';
      const row = m.get(key) || { label: key, correct: 0, total: 0 };
      row.total += 1; if (a.result.isCorrect) row.correct += 1;
      m.set(key, row);
    }
    return [...m.values()].sort((x, y) => x.correct / x.total - y.correct / y.total);
  }, [answers]);

  if (!total) {
    return (
      <Card><EmptyState icon={ListChecks} title="No answers recorded" action={<Button onClick={onNew}>Back to quiz setup</Button>} /></Card>
    );
  }

  return (
    <div className="space-y-4 max-w-3xl mx-auto">
      <Card className="p-6 flex flex-col sm:flex-row items-center gap-6">
        <ScoreRing value={Math.round((correct / total) * 100)} sublabel={`${correct}/${total}`} label={`${correct} of ${total} correct`} />
        <div className="flex-1 text-center sm:text-left">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2 justify-center sm:justify-start">
            <Trophy className="w-5 h-5 text-amber-500" aria-hidden /> Quiz complete
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">You answered {correct} of {total} correctly.</p>
          {(sureWrong > 0 || misconceptions > 0) && (
            <p className="text-xs mt-2 text-amber-700 dark:text-amber-300 flex items-center gap-1.5 justify-center sm:justify-start">
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden />
              {sureWrong > 0 && `${sureWrong} confident mistake${sureWrong === 1 ? '' : 's'}`}
              {sureWrong > 0 && misconceptions > 0 && ' · '}
              {misconceptions > 0 && `${misconceptions} possible misconception${misconceptions === 1 ? '' : 's'} flagged`}
            </p>
          )}
          <div className="flex flex-wrap gap-2 mt-4 justify-center sm:justify-start">
            <Button icon={RotateCcw} onClick={onNew}>New quiz</Button>
            {correct < total && <Button variant="secondary" onClick={onRetryWrong}>Retry the {total - correct} I missed</Button>}
          </div>
        </div>
      </Card>

      {byConcept.length > 1 && (
        <Card className="p-5">
          <h3 className="font-bold text-sm text-slate-900 dark:text-white mb-3">By concept</h3>
          <ul className="space-y-2">
            {byConcept.map(c => (
              <li key={c.label} className="flex items-center gap-3 text-sm">
                <span className="w-40 truncate text-slate-700 dark:text-slate-200">{c.label}</span>
                <ProgressBar value={c.correct} max={c.total} className="flex-1" color={c.correct / c.total >= 0.8 ? '#10B981' : c.correct / c.total >= 0.5 ? '#F59E0B' : '#EF4444'} label={`${c.label} accuracy`} />
                <span className="text-xs font-semibold text-slate-500 w-10 text-right">{c.correct}/{c.total}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="p-5">
        <h3 className="font-bold text-sm text-slate-900 dark:text-white mb-3">Your answers</h3>
        <ol className="space-y-2">
          {answers.map((a, i) => (
            <li key={`${a.question.id}-${i}`} className="flex items-start gap-2 text-sm">
              {a.result.isCorrect
                ? <CheckCircle2 className="w-4 h-4 mt-0.5 text-emerald-600 shrink-0" aria-label="Correct" />
                : <XCircle className="w-4 h-4 mt-0.5 text-rose-600 shrink-0" aria-label="Incorrect" />}
              <div className="min-w-0">
                <p className="text-slate-800 dark:text-slate-100 break-words">{a.question.question}</p>
                {!a.result.isCorrect && a.question.options?.[a.result.correctIndex] != null && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-0.5">Answer: {a.question.options[a.result.correctIndex]}</p>
                )}
                <div className="flex gap-1.5 mt-1">
                  {a.question.conceptLabel && <Badge tone="blue">{a.question.conceptLabel}</Badge>}
                  {a.confidence === 3 && !a.result.isCorrect && <Badge tone="amber">Sure but wrong</Badge>}
                </div>
              </div>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}


