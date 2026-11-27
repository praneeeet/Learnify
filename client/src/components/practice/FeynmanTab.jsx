// "Explain it" (Feynman technique): write an explanation, the server grades it against your materials.
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lightbulb, CheckCircle2, AlertCircle, HelpCircle, MessageSquare, Send } from 'lucide-react';
import { practice } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../Toast';
import { Button, Card, ErrorState, Field, Input, Select, Textarea } from '../ui';
import { CitationList, IconList, ScoreRing, aiErrorMessage } from './shared';

const MIN_CHARS = 40;

export default function FeynmanTab({ options, conceptId }) {
  const { applyXp } = useAuth();
  const toast = useToast();
  const initialConcept = conceptId ? options.concepts.find(c => Number(c.id) === Number(conceptId)) : null;
  const [form, setForm] = useState({ conceptId: conceptId ? String(conceptId) : '', topic: initialConcept?.label || '', explanation: '' });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const [evaluation, setEvaluation] = useState(null);
  const [evaluatedTopic, setEvaluatedTopic] = useState('');

  // Concept options may arrive after the first render: fill the topic once they do.
  const prefilled = useRef(Boolean(initialConcept));
  useEffect(() => {
    if (prefilled.current || !conceptId) return;
    const c = options.concepts.find(x => Number(x.id) === Number(conceptId));
    if (c) {
      prefilled.current = true;
      setForm(f => (f.topic ? f : { ...f, topic: c.label }));
    }
  }, [options.concepts, conceptId]);

  const pickConcept = e => {
    const id = e.target.value;
    const c = options.concepts.find(x => String(x.id) === id);
    setForm(f => ({ ...f, conceptId: id, topic: c ? c.label : f.topic }));
  };

  const submit = async e => {
    e.preventDefault();
    const topic = form.topic.trim();
    const explanation = form.explanation.trim();
    if (!topic) { setError(new Error('Choose a concept or type a topic.')); return; }
    if (explanation.length < MIN_CHARS) { setError(new Error(`Write at least ${MIN_CHARS} characters so there is something to evaluate.`)); return; }
    setPending(true); setError(null);
    try {
      const res = await practice.feynman({ topic, explanation, conceptId: form.conceptId ? Number(form.conceptId) : undefined });
      setEvaluation(res.evaluation);
      setEvaluatedTopic(topic);
      applyXp(res.xp);
    } catch (err) {
      const msg = aiErrorMessage(err, 'Evaluating explanations');
      setError(new Error(msg)); toast.error(msg);
    } finally {
      setPending(false);
    }
  };

  const chars = form.explanation.trim().length;

  return (
    <div className="grid gap-4 lg:grid-cols-2 items-start">
      <Card as="form" onSubmit={submit} className="p-5 space-y-4">
        <div>
          <h2 className="font-bold text-slate-900 dark:text-white flex items-center gap-2"><Lightbulb className="w-5 h-5 text-amber-500" aria-hidden /> Explain it simply</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">Explain the idea as if teaching a friend. You get feedback grounded in your materials.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Concept">
            <Select value={form.conceptId} onChange={pickConcept}>
              <option value="">Type my own topic</option>
              {options.concepts.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
            </Select>
          </Field>
          <Field label="Topic">
            <Input value={form.topic} onChange={e => setForm(f => ({ ...f, topic: e.target.value }))} placeholder="e.g. Raft leader election" maxLength={200} required />
          </Field>
        </div>
        <Field label="Your explanation" hint={`${chars} characters${chars < MIN_CHARS ? ` · at least ${MIN_CHARS}` : ''}`}>
          <Textarea value={form.explanation} onChange={e => setForm(f => ({ ...f, explanation: e.target.value }))} rows={10} maxLength={8000}
            placeholder="Start with the big idea, then why it works, then an example…" />
        </Field>
        {error && <ErrorState error={error} />}
        <Button type="submit" icon={Send} loading={pending}>{evaluation ? 'Evaluate again' : 'Evaluate my explanation'}</Button>
      </Card>

      {evaluation ? <Evaluation evaluation={evaluation} topic={evaluatedTopic} conceptId={form.conceptId} /> : (
        <Card className="p-6 text-sm text-slate-500 dark:text-slate-400 space-y-2">
          <p className="font-semibold text-slate-700 dark:text-slate-200">How it works</p>
          <ol className="list-decimal pl-5 space-y-1">
            <li>Pick a concept (or type any topic).</li>
            <li>Explain it in plain words, without copying your notes.</li>
            <li>See what you got right, what is missing, and questions to test yourself.</li>
          </ol>
        </Card>
      )}
    </div>
  );
}

function Evaluation({ evaluation, topic, conceptId }) {
  const { score = 0, verdict, strengths = [], gaps = [], followUpQuestions = [], citations = [] } = evaluation;
  const chatLink = q => `/chat?q=${encodeURIComponent(q)}${conceptId ? `&concept=${conceptId}` : ''}`;
  return (
    <Card className="p-5 space-y-5" aria-live="polite">
      <div className="flex items-center gap-4">
        <ScoreRing value={Math.round(score)} label={`Explanation score ${Math.round(score)} out of 100`} />
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-400 truncate">{topic}</p>
          <p className="font-bold text-slate-900 dark:text-white">{verdict || 'Evaluation'}</p>
        </div>
      </div>
      <section>
        <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-600 mb-2">What you explained well</h3>
        <IconList items={strengths} icon={CheckCircle2} iconClass="text-emerald-600" empty="Nothing stood out yet." />
      </section>
      <section>
        <h3 className="text-xs font-bold uppercase tracking-wide text-amber-600 mb-2">Gaps in the explanation</h3>
        <IconList items={gaps} icon={AlertCircle} iconClass="text-amber-500" empty="No gaps found." />
      </section>
      {followUpQuestions.length > 0 && (
        <section>
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-2">Test yourself next</h3>
          <ul className="space-y-2">
            {followUpQuestions.map((q, i) => (
              <li key={i} className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
                <HelpCircle className="w-4 h-4 mt-0.5 text-[#3555F5] shrink-0" aria-hidden />
                <span className="flex-1">{q}</span>
                <Link to={chatLink(q)} className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-[#3555F5] hover:underline">
                  <MessageSquare className="w-3.5 h-3.5" aria-hidden /> Ask tutor
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <CitationList citations={citations} title="Checked against" />
    </Card>
  );
}
