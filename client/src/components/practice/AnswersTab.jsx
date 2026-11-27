// Written answers: typed or photographed answer graded against the lecturer's material; history of submissions.
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PenLine, Camera, Keyboard, CheckCircle2, XCircle, Lightbulb, ListOrdered, History, ChevronDown, ChevronUp, FileText, X } from 'lucide-react';
import { answers as answersApi } from '../../services/api';
import { useAsync } from '../../hooks/useAsync';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../Toast';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Select, Skeleton, Tabs, Textarea, timeAgo } from '../ui';
import { CitationList, IconList, ScoreRing, aiErrorMessage, intParam } from './shared';

const MAX_IMAGE_MB = 10;

export default function AnswersTab({ options, params }) {
  const { applyXp } = useAuth();
  const toast = useToast();
  const paperQuestionId = intParam(params.get('paperQuestion'));
  const [form, setForm] = useState({
    question: params.get('question') || '',
    marks: intParam(params.get('marks')) || 10,
    conceptId: params.get('concept') || '',
    answerText: '',
  });
  const [mode, setMode] = useState('type');
  const [image, setImage] = useState(null);
  const [preview, setPreview] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const [submission, setSubmission] = useState(null);
  const history = useAsync(() => answersApi.list(), []);

  useEffect(() => {
    if (!image) { setPreview(''); return undefined; }
    const url = URL.createObjectURL(image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  const pickImage = e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast.error('Choose an image file (photo of your answer).'); return; }
    if (file.size > MAX_IMAGE_MB * 1024 * 1024) { toast.error(`The photo is larger than ${MAX_IMAGE_MB} MB.`); return; }
    setImage(file);
  };

  const submit = async e => {
    e.preventDefault();
    const question = form.question.trim();
    const marks = Number(form.marks);
    if (!question) { setError(new Error('Enter the exam question.')); return; }
    if (!Number.isInteger(marks) || marks < 1 || marks > 100) { setError(new Error('Marks must be a whole number between 1 and 100.')); return; }
    if (mode === 'type' && form.answerText.trim().length < 20) { setError(new Error('Write your answer (at least a couple of sentences).')); return; }
    if (mode === 'photo' && !image) { setError(new Error('Add a photo of your handwritten answer.')); return; }
    setPending(true); setError(null);
    try {
      const res = await answersApi.grade({
        question, marks,
        answerText: mode === 'type' ? form.answerText.trim() : undefined,
        image: mode === 'photo' ? image : undefined,
        conceptId: form.conceptId ? Number(form.conceptId) : undefined,
        paperQuestionId,
      });
      setSubmission({ ...res.submission, question });
      applyXp(res.xp);
      history.reload();
    } catch (err) {
      const msg = aiErrorMessage(err, 'Grading written answers');
      setError(new Error(msg)); toast.error(msg);
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2 items-start">
        <Card as="form" onSubmit={submit} className="p-5 space-y-4">
          <div>
            <h2 className="font-bold text-slate-900 dark:text-white flex items-center gap-2"><PenLine className="w-5 h-5 text-[#3555F5]" aria-hidden /> Practise a written answer</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">Graded against your lecturer's material, mark by mark.</p>
          </div>
          {paperQuestionId && (
            <p className="text-xs flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <FileText className="w-3.5 h-3.5" aria-hidden /> From a past paper question · <Link to="/past-papers" className="text-[#3555F5] font-semibold hover:underline">Past papers</Link>
            </p>
          )}
          <Field label="Exam question">
            <Textarea value={form.question} onChange={set('question')} rows={3} maxLength={4000} placeholder="Paste or type the question" required />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Marks">
              <Input type="number" min={1} max={100} value={form.marks} onChange={set('marks')} required />
            </Field>
            <Field label="Concept (optional)">
              <Select value={form.conceptId} onChange={set('conceptId')}>
                <option value="">Detect automatically</option>
                {options.concepts.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
              </Select>
            </Field>
          </div>
          <Tabs value={mode} onChange={setMode} tabs={[{ value: 'type', label: 'Type answer', icon: Keyboard }, { value: 'photo', label: 'Photo of answer', icon: Camera }]} />
          {mode === 'type' ? (
            <Field label="Your answer" hint={`${form.answerText.trim().split(/\s+/).filter(Boolean).length} words`}>
              <Textarea value={form.answerText} onChange={set('answerText')} rows={10} maxLength={20000} placeholder="Write your answer as you would in the exam" />
            </Field>
          ) : (
            <div className="space-y-2">
              <Field label="Photo of your handwritten answer" hint={`JPG or PNG, up to ${MAX_IMAGE_MB} MB. On a phone this opens the camera.`}>
                <input type="file" accept="image/*" capture="environment" onChange={pickImage}
                  className="block w-full text-sm text-slate-600 dark:text-slate-300 file:mr-3 file:px-3 file:py-2 file:rounded-xl file:border-0 file:bg-[#3555F5] file:text-white file:font-semibold file:text-xs" />
              </Field>
              {preview && (
                <div className="relative inline-block">
                  <img src={preview} alt="Preview of your answer photo" className="max-h-64 rounded-2xl border border-slate-200 dark:border-slate-700" />
                  <button type="button" onClick={() => setImage(null)} aria-label="Remove photo"
                    className="absolute top-2 right-2 p-1 rounded-full bg-slate-900/70 text-white hover:bg-slate-900"><X className="w-4 h-4" aria-hidden /></button>
                </div>
              )}
            </div>
          )}
          {error && <ErrorState error={error} />}
          <Button type="submit" loading={pending}>{pending ? 'Grading…' : 'Grade my answer'}</Button>
        </Card>

        {submission ? <GradeResult submission={submission} /> : (
          <Card className="p-6 text-sm text-slate-500 dark:text-slate-400 space-y-2">
            <p className="font-semibold text-slate-700 dark:text-slate-200">What you get back</p>
            <ul className="list-disc pl-5 space-y-1">
              <li>A mark out of the question's total.</li>
              <li>The points you covered and the ones you missed.</li>
              <li>Feedback on structure and presentation.</li>
              <li>A model answer outline with sources from your materials.</li>
            </ul>
          </Card>
        )}
      </div>

      <AnswerHistory state={history} />
    </div>
  );
}

export function GradeResult({ submission }) {
  const fb = submission.feedback || {};
  const marks = Number(submission.marks) || 0;
  const score = Number(submission.score) || 0;
  return (
    <Card className="p-5 space-y-5" aria-live="polite">
      <div className="flex items-center gap-4">
        <ScoreRing value={Math.round(score * 10) / 10} max={marks || 100} label={`Scored ${score} out of ${marks} marks`} />
        <div className="min-w-0">
          <p className="font-bold text-slate-900 dark:text-white">{score} / {marks} marks</p>
          {submission.question && <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">{submission.question}</p>}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <section>
          <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-600 mb-2">Points covered</h3>
          <IconList items={fb.covered} icon={CheckCircle2} iconClass="text-emerald-600" empty="None of the key points yet." />
        </section>
        <section>
          <h3 className="text-xs font-bold uppercase tracking-wide text-rose-600 mb-2">Points missing</h3>
          <IconList items={fb.missing} icon={XCircle} iconClass="text-rose-500" empty="Nothing important missing." />
        </section>
      </div>
      {(fb.structure || fb.presentation) && (
        <div className="grid gap-4 sm:grid-cols-2">
          {fb.structure && <section><h3 className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">Structure</h3><p className="text-sm text-slate-700 dark:text-slate-200">{fb.structure}</p></section>}
          {fb.presentation && <section><h3 className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">Presentation</h3><p className="text-sm text-slate-700 dark:text-slate-200">{fb.presentation}</p></section>}
        </div>
      )}
      {fb.suggestions?.length > 0 && (
        <section>
          <h3 className="text-xs font-bold uppercase tracking-wide text-amber-600 mb-2">How to gain more marks</h3>
          <IconList items={fb.suggestions} icon={Lightbulb} iconClass="text-amber-500" />
        </section>
      )}
      {fb.modelOutline?.length > 0 && (
        <section>
          <h3 className="text-xs font-bold uppercase tracking-wide text-[#3555F5] mb-2 flex items-center gap-1.5"><ListOrdered className="w-4 h-4" aria-hidden /> Model answer outline</h3>
          <ol className="list-decimal pl-5 space-y-1 text-sm text-slate-700 dark:text-slate-200">
            {fb.modelOutline.map((p, i) => <li key={i}>{p}</li>)}
          </ol>
        </section>
      )}
      <CitationList citations={submission.citations || []} title="Marked against" />
    </Card>
  );
}

function AnswerHistory({ state }) {
  const [open, setOpen] = useState(null);
  const list = state.data?.submissions || [];
  return (
    <Card className="p-5">
      <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2 mb-3"><History className="w-4 h-4" aria-hidden /> Previous answers</h3>
      {state.error ? <ErrorState error={state.error} onRetry={state.reload} />
        : state.loading && !state.data ? <div className="space-y-2">{[0, 1].map(i => <Skeleton key={i} className="h-12" />)}</div>
          : !list.length ? <EmptyState icon={PenLine} title="No graded answers yet" description="Graded answers are saved here so you can track improvement." className="py-6" />
            : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {list.map(s => {
                  const isOpen = open === s.id;
                  const ratio = s.marks ? (s.score ?? 0) / s.marks : 0;
                  return (
                    <li key={s.id} className="py-2">
                      <button type="button" onClick={() => setOpen(isOpen ? null : s.id)} aria-expanded={isOpen}
                        className="w-full flex items-center gap-3 text-left rounded-xl px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">{s.question}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">{timeAgo(s.createdAt)}</p>
                        </div>
                        {s.score != null
                          ? <Badge tone={ratio >= 0.7 ? 'green' : ratio >= 0.4 ? 'amber' : 'red'}>{s.score}/{s.marks}</Badge>
                          : <Badge>Not graded</Badge>}
                        {isOpen ? <ChevronUp className="w-4 h-4 text-slate-400" aria-hidden /> : <ChevronDown className="w-4 h-4 text-slate-400" aria-hidden />}
                      </button>
                      {isOpen && (
                        <div className="mt-2">
                          {s.feedback ? <GradeResult submission={s} /> : <p className="text-sm text-slate-500 px-2">No feedback stored for this answer.</p>}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
    </Card>
  );
}
