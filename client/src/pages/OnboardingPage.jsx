import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen, CalendarClock, Clock, Upload, Trash2, Check, ArrowLeft, ArrowRight, FileText, Loader2, LogOut, Sparkles,
} from 'lucide-react';
import {
  me as meApi, subjects as subjectsApi, exams as examsApi, materials as materialsApi, planner as plannerApi,
} from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { Button, Card, Field, Input, Select, ErrorState, Badge, cx } from '../components/ui';
import {
  SUBJECT_COLORS, ColorPicker, ExamFields, PreferencesFields, emptyExam, validateExam, examPayload,
  prefsFromUser, validatePrefs, prefsPayload, formatExamDate,
} from './SettingsPage';

const STEPS = [
  { key: 'subjects', label: 'Subjects', icon: BookOpen, title: 'What are you studying?', text: 'Add the courses you’re taking. You can change these any time in Settings.' },
  { key: 'exam', label: 'Exam', icon: CalendarClock, title: 'When is your next exam?', text: 'Learnify plans your revision day by day up to this date.' },
  { key: 'prefs', label: 'Preferences', icon: Clock, title: 'How do you like to study?', text: 'The planner never schedules more than this, and the focus timer uses your block lengths.' },
  { key: 'material', label: 'Material', icon: Upload, title: 'Add your first material', text: 'Upload lecture notes, slides or your syllabus. Learnify extracts the concepts and builds flashcards from them.' },
];

const ACCEPT = '.pdf,.docx,.pptx,.txt,.md,.markdown,.csv,.html,.htm,.rtf,.tex';
const STATUS_TONE = { ready: 'green', failed: 'red', processing: 'blue', pending: 'slate' };

export default function OnboardingPage() {
  const { user, setUser, logout, applyXp } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const headingRef = useRef(null);
  const fileRef = useRef(null);
  const firstRender = useRef(true);

  const [step, setStep] = useState(0);
  const [loadState, setLoadState] = useState({ loading: true, error: null });
  const [subjects, setSubjects] = useState([]);
  const [existingExams, setExistingExams] = useState([]);

  // step 1 — subjects
  const [subjectName, setSubjectName] = useState('');
  const [subjectColor, setSubjectColor] = useState(SUBJECT_COLORS[0].value);
  const [subjectError, setSubjectError] = useState('');
  const [addingSubject, setAddingSubject] = useState(false);
  const [removingId, setRemovingId] = useState(null);

  // step 2 — exam
  const [exam, setExam] = useState(emptyExam());
  const [examErrors, setExamErrors] = useState({});
  const [createdExam, setCreatedExam] = useState(null);

  // step 3 — preferences
  const [prefs, setPrefs] = useState(() => prefsFromUser(user));
  const [prefErrors, setPrefErrors] = useState({});

  // step 4 — material
  const [kind, setKind] = useState('material');
  const [materialSubject, setMaterialSubject] = useState('');
  const [uploads, setUploads] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const [busy, setBusy] = useState(false); // continue / finish in flight
  const [finishing, setFinishing] = useState(false);

  const load = async () => {
    setLoadState({ loading: true, error: null });
    try {
      const [s, e] = await Promise.all([subjectsApi.list(), examsApi.list()]);
      setSubjects(s.subjects || []);
      setExistingExams(e.exams || []);
      setLoadState({ loading: false, error: null });
    } catch (err) {
      setLoadState({ loading: false, error: err });
    }
  };
  useEffect(() => { load(); }, []);

  useEffect(() => {
    document.title = 'Get started · Learnify';
    return () => { document.title = 'Learnify'; };
  }, []);

  // Move focus to the step heading so screen readers announce the new step
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    headingRef.current?.focus();
  }, [step]);

  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;

  // -------------------------------------------------------------- actions
  /** @returns {Promise<boolean>} whether the subject was created */
  const addSubject = async e => {
    e?.preventDefault();
    if (!subjectName.trim()) { setSubjectError('Enter a subject name.'); return false; }
    setAddingSubject(true);
    try {
      const res = await subjectsApi.create({ name: subjectName.trim(), color: subjectColor });
      setSubjects(list => [...list, res.subject]);
      setSubjectName('');
      setSubjectError('');
      const i = SUBJECT_COLORS.findIndex(c => c.value === subjectColor);
      setSubjectColor(SUBJECT_COLORS[(i + 1) % SUBJECT_COLORS.length].value);
      return true;
    } catch (err) {
      setSubjectError(err.message);
      toast.error(err);
      return false;
    } finally {
      setAddingSubject(false);
    }
  };

  const removeSubject = async s => {
    setRemovingId(s.id);
    try {
      await subjectsApi.remove(s.id);
      setSubjects(list => list.filter(x => x.id !== s.id));
      setExam(x => ({ ...x, subjectIds: x.subjectIds.filter(id => id !== s.id) }));
    } catch (err) {
      toast.error(err);
    } finally {
      setRemovingId(null);
    }
  };

  const uploadFile = async file => {
    if (!file) return;
    setUploading(true);
    try {
      const res = await materialsApi.upload(file, { kind, subjectId: materialSubject || undefined });
      setUploads(list => [...list, res.material]);
      toast.success(`Uploaded “${res.material?.name || file.name}”. Processing continues in the background.`);
    } catch (err) {
      toast.error(err);
    } finally {
      setUploading(false);
    }
  };

  const finish = async () => {
    setFinishing(true);
    setBusy(true);
    try {
      const res = await meApi.update({ onboarded: true });
      if (createdExam) {
        try {
          const plan = await plannerApi.generate({ examId: createdExam.id });
          applyXp(plan?.xp);
          toast.success(typeof plan?.created === 'number'
            ? `Your plan is ready — ${plan.created} task${plan.created === 1 ? '' : 's'} scheduled until ${formatExamDate(createdExam.examDate)}.`
            : 'Your study plan is ready.');
        } catch (err) {
          toast.error(`Couldn’t build your plan yet (${err.message}). You can generate it from the Planner.`);
        }
      } else {
        toast.success('You’re all set!');
      }
      setUser(res.user || { ...user, onboarded: true });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      toast.error(err);
      setFinishing(false);
      setBusy(false);
    }
  };

  const next = () => (isLast ? finish() : setStep(s => s + 1));

  /** Save the current step (if the user filled it in) then advance. */
  const continueStep = async () => {
    if (current.key === 'subjects' && subjectName.trim()) {
      // Typed a subject but didn't press Add — add it for them
      if (await addSubject()) next();
      return;
    }
    if (current.key === 'exam') {
      const empty = !exam.name.trim() && !exam.examDate && !exam.subjectIds.length;
      if (empty) { next(); return; }
      const errs = validateExam(exam, { original: createdExam });
      setExamErrors(errs);
      if (Object.keys(errs).length) return;
      setBusy(true);
      try {
        const res = createdExam
          ? await examsApi.update(createdExam.id, examPayload(exam))
          : await examsApi.create(examPayload(exam));
        setCreatedExam(res.exam);
        next();
      } catch (err) {
        toast.error(err);
      } finally {
        setBusy(false);
      }
      return;
    }
    if (current.key === 'prefs') {
      const errs = validatePrefs(prefs);
      setPrefErrors(errs);
      if (Object.keys(errs).length) return;
      setBusy(true);
      try {
        const res = await meApi.update(prefsPayload(prefs));
        if (res?.user) setUser(res.user);
        next();
      } catch (err) {
        toast.error(err);
      } finally {
        setBusy(false);
      }
      return;
    }
    next();
  };

  const signOut = () => {
    logout();
    navigate('/login', { replace: true });
  };

  // -------------------------------------------------------------- render
  return (
    <div className="min-h-screen bg-[#F4F6FB] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="flex items-center justify-between gap-3 px-4 sm:px-8 py-4">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-[#3555F5] flex items-center justify-center text-white font-bold text-lg shadow-sm" aria-hidden>L</span>
          <span className="font-bold text-lg tracking-tight hidden sm:inline">Learnify</span>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={finish} disabled={busy}>Skip setup</Button>
          <Button variant="ghost" size="sm" icon={LogOut} onClick={signOut} disabled={finishing} aria-label="Sign out">
            <span className="hidden sm:inline">Sign out</span>
          </Button>
        </div>
      </header>

      <main className="flex-1 flex items-start sm:items-center justify-center px-4 pb-10">
        <div className="w-full max-w-2xl">
          {/* Progress dots */}
          <nav aria-label="Setup progress" className="mb-5">
            <ol className="flex items-center justify-center gap-2">
              {STEPS.map((s, i) => (
                <li key={s.key}>
                  <button type="button" onClick={() => !busy && setStep(i)} aria-current={i === step ? 'step' : undefined}
                    aria-label={`Step ${i + 1} of ${STEPS.length}: ${s.label}${i < step ? ' (done)' : ''}`}
                    className={cx('h-2.5 rounded-full transition-all',
                      i === step ? 'w-8 bg-[#3555F5]' : i < step ? 'w-2.5 bg-[#3555F5]/50 hover:bg-[#3555F5]/70' : 'w-2.5 bg-slate-300 dark:bg-slate-700 hover:bg-slate-400')} />
                </li>
              ))}
            </ol>
            <p className="text-center text-xs font-semibold text-slate-400 mt-2">Step {step + 1} of {STEPS.length} · {current.label}</p>
          </nav>

          <Card className="p-5 sm:p-8 animate-fade-in" key={current.key}>
            <div className="flex items-start gap-3 mb-6">
              <span className="w-11 h-11 rounded-2xl bg-[#EEF2FF] dark:bg-[#3555F5]/15 flex items-center justify-center shrink-0">
                <current.icon className="w-5 h-5 text-[#3555F5]" aria-hidden />
              </span>
              <div>
                <h1 ref={headingRef} tabIndex={-1} className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white outline-none">
                  {step === 0 && user?.name ? `Hi ${user.name.split(' ')[0]} — what are you studying?` : current.title}
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{current.text}</p>
              </div>
            </div>

            {loadState.loading ? (
              <div className="py-10 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-[#3555F5]" aria-label="Loading" /></div>
            ) : loadState.error ? (
              <ErrorState error={loadState.error} onRetry={load} />
            ) : (
              <>
                {current.key === 'subjects' && (
                  <div className="space-y-5">
                    <form onSubmit={addSubject} noValidate className="space-y-3">
                      <div className="flex flex-col sm:flex-row gap-2 sm:items-start">
                        <Field label="Subject name" error={subjectError} className="flex-1">
                          <Input value={subjectName} onChange={e => { setSubjectName(e.target.value); setSubjectError(''); }}
                            maxLength={120} placeholder="e.g. Linear Algebra" autoFocus aria-invalid={Boolean(subjectError)} />
                        </Field>
                        <Button type="submit" variant="secondary" loading={addingSubject} className="sm:mt-5">Add</Button>
                      </div>
                      <ColorPicker value={subjectColor} onChange={setSubjectColor} />
                    </form>
                    {subjects.length > 0 ? (
                      <ul className="flex flex-wrap gap-2" aria-label="Your subjects">
                        {subjects.map(s => (
                          <li key={s.id} className="inline-flex items-center gap-2 pl-3 pr-1 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200">
                            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.color }} aria-hidden />
                            {s.name}
                            <button type="button" onClick={() => removeSubject(s)} disabled={removingId === s.id} aria-label={`Remove ${s.name}`}
                              className="p-1 rounded-full text-slate-400 hover:text-rose-600 hover:bg-white dark:hover:bg-slate-700">
                              {removingId === s.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <Trash2 className="w-3.5 h-3.5" aria-hidden />}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-slate-400">No subjects yet. Add at least one to organise your materials — or skip for now.</p>
                    )}
                  </div>
                )}

                {current.key === 'exam' && (
                  <div className="space-y-5">
                    {existingExams.length > 0 && !createdExam && (
                      <div className="rounded-2xl bg-[#F4F6FB] dark:bg-slate-800/60 p-3 text-sm">
                        <p className="font-semibold text-slate-700 dark:text-slate-200 mb-1">Already on your calendar</p>
                        <ul className="text-slate-500 dark:text-slate-400 space-y-0.5">
                          {existingExams.map(x => <li key={x.id}>{x.name} — {formatExamDate(x.examDate)}</li>)}
                        </ul>
                      </div>
                    )}
                    {createdExam && (
                      <p className="text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                        <Check className="w-4 h-4" aria-hidden /> Saved “{createdExam.name}”. Edit below if needed.
                      </p>
                    )}
                    <ExamFields value={exam} onChange={v => { setExam(v); setExamErrors({}); }} subjects={subjects} errors={examErrors} showNotes={false} />
                  </div>
                )}

                {current.key === 'prefs' && (
                  <PreferencesFields value={prefs} onChange={v => { setPrefs(v); setPrefErrors({}); }} errors={prefErrors} />
                )}

                {current.key === 'material' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <Field label="What is it?">
                        <Select value={kind} onChange={e => setKind(e.target.value)}>
                          <option value="material">Course material (notes, slides, book)</option>
                          <option value="syllabus">Syllabus / course outline</option>
                        </Select>
                      </Field>
                      <Field label="Subject (optional)">
                        <Select value={materialSubject} onChange={e => setMaterialSubject(e.target.value)}>
                          <option value="">No subject</option>
                          {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </Select>
                      </Field>
                    </div>

                    <div
                      onDragOver={e => { e.preventDefault(); setDragOver(true); }}
                      onDragLeave={() => setDragOver(false)}
                      onDrop={e => { e.preventDefault(); setDragOver(false); uploadFile(e.dataTransfer.files?.[0]); }}
                      className={cx('rounded-3xl border-2 border-dashed p-6 sm:p-8 text-center transition-colors',
                        dragOver ? 'border-[#3555F5] bg-[#EEF2FF] dark:bg-[#3555F5]/10' : 'border-slate-200 dark:border-slate-700')}>
                      {uploading
                        ? <Loader2 className="w-7 h-7 mx-auto animate-spin text-[#3555F5]" aria-label="Uploading" />
                        : <Upload className="w-7 h-7 mx-auto text-slate-400" aria-hidden />}
                      <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
                        {uploading ? 'Uploading…' : 'Drop a file here or choose one'}
                      </p>
                      <p className="text-xs text-slate-400 mt-1">PDF, Word, PowerPoint, Markdown or plain text</p>
                      <Button variant="secondary" size="sm" className="mt-4" disabled={uploading} onClick={() => fileRef.current?.click()}>
                        Choose file
                      </Button>
                      <input ref={fileRef} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-label="Upload material"
                        onChange={e => { uploadFile(e.target.files?.[0]); e.target.value = ''; }} />
                    </div>

                    {uploads.length > 0 && (
                      <ul className="space-y-2">
                        {uploads.map(m => (
                          <li key={m.id} className="flex items-center gap-3 rounded-2xl bg-[#F4F6FB] dark:bg-slate-800/60 px-3 py-2">
                            <FileText className="w-4 h-4 text-slate-400 shrink-0" aria-hidden />
                            <span className="flex-1 min-w-0 text-sm font-medium truncate">{m.name}</span>
                            <Badge tone={STATUS_TONE[m.ingestStatus] || 'slate'}>{m.ingestStatus === 'ready' ? 'Ready' : 'Processing'}</Badge>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </>
            )}

            <div className="mt-8 flex flex-col-reverse sm:flex-row sm:items-center gap-2">
              {step > 0 && (
                <Button variant="ghost" icon={ArrowLeft} onClick={() => setStep(s => s - 1)} disabled={busy}>Back</Button>
              )}
              <div className="sm:ml-auto flex flex-col-reverse sm:flex-row gap-2">
                {!isLast && (
                  <Button variant="secondary" onClick={next} disabled={busy}>Skip this step</Button>
                )}
                <Button onClick={continueStep} loading={busy || addingSubject} disabled={loadState.loading || uploading}
                  icon={isLast ? Sparkles : undefined}>
                  {isLast ? (createdExam ? 'Finish & build my plan' : 'Finish') : 'Continue'}
                  {!isLast && <ArrowRight className="w-4 h-4" aria-hidden />}
                </Button>
              </div>
            </div>
          </Card>
        </div>
      </main>
    </div>
  );
}
