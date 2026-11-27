import React, { useEffect, useId, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Sparkles, AlertTriangle, BookOpen, Brain, CalendarDays, Bot } from 'lucide-react';
import { auth } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { Button, Field, Input, cx } from '../components/ui';
import { FullScreenLoader } from '../components/ProtectedRoute';

const MODES = [
  { value: 'signin', label: 'Sign in' },
  { value: 'register', label: 'Create account' },
];

const FEATURES = [
  { icon: BookOpen, title: 'Your materials, organised', text: 'Upload lecture slides, PDFs and notes — Learnify maps the concepts inside.' },
  { icon: Bot, title: 'A tutor that cites sources', text: 'Answers come from your own course material, with page references.' },
  { icon: Brain, title: 'Find what you don’t know', text: 'Spaced repetition and quizzes reveal weak spots and their root causes.' },
  { icon: CalendarDays, title: 'A plan to exam day', text: 'Daily tasks sized to the time you actually have.' },
];

/** Where to go after signing in: the page the user was sent away from, if any. */
function fromPath(state) {
  const f = state?.from;
  if (!f) return null;
  const path = typeof f === 'string' ? f : `${f.pathname || ''}${f.search || ''}${f.hash || ''}`;
  return path && path !== '/login' && path.startsWith('/') ? path : null;
}

/** Map zod-style `details` from a 400 response to { field: message }. */
function fieldErrors(err) {
  const out = {};
  const details = Array.isArray(err?.details) ? err.details : [];
  for (const d of details) {
    const path = Array.isArray(d?.path) ? d.path[0] : d?.path || d?.field;
    if (path && d?.message && !out[path]) out[path] = d.message;
  }
  return out;
}

function validate(mode, { name, email, password }) {
  const errs = {};
  if (mode === 'register' && !name.trim()) errs.name = 'Enter your name.';
  if (!email.trim()) errs.email = 'Enter your email address.';
  else if (!/^\S+@\S+\.\S+$/.test(email.trim())) errs.email = 'That doesn’t look like an email address.';
  if (!password) errs.password = 'Enter your password.';
  else if (mode === 'register' && (password.length < 8 || !/[a-z]/i.test(password) || !/\d/.test(password))) {
    errs.password = 'Use at least 8 characters with a letter and a number.';
  }
  return errs;
}

export default function LoginPage() {
  const { user, loading, login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = fromPath(location.state);
  const tabsId = useId();

  const [mode, setMode] = useState('signin');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const firstFieldRef = useRef(null);
  const busy = submitting || demoLoading;

  useEffect(() => { document.title = mode === 'signin' ? 'Sign in · Learnify' : 'Create account · Learnify'; }, [mode]);
  useEffect(() => () => { document.title = 'Learnify'; }, []);

  if (loading) return <FullScreenLoader />;
  if (user && !submitting && !demoLoading) return <Navigate to={redirectTo || '/dashboard'} replace />;

  const set = key => e => {
    setForm(f => ({ ...f, [key]: e.target.value }));
    if (errors[key]) setErrors(x => ({ ...x, [key]: undefined }));
  };

  const switchMode = next => {
    setMode(next);
    setErrors({});
    setFormError('');
    setTimeout(() => firstFieldRef.current?.focus(), 0);
  };

  const onTabKey = e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = mode === 'signin' ? 'register' : 'signin';
    switchMode(next);
    document.getElementById(`${tabsId}-${next}`)?.focus();
  };

  const finish = (res, isNew) => {
    login(res.token, res.user);
    const name = res.user?.name ? `, ${res.user.name.split(' ')[0]}` : '';
    toast.success(isNew ? `Welcome to Learnify${name}!` : `Welcome back${name}!`);
    if (isNew || !res.user?.onboarded) navigate('/onboarding', { replace: true });
    else navigate(redirectTo || '/dashboard', { replace: true });
  };

  const onSubmit = async e => {
    e.preventDefault();
    setFormError('');
    const errs = validate(mode, form);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSubmitting(true);
    try {
      const payload = { email: form.email.trim(), password: form.password };
      const res = mode === 'signin'
        ? await auth.login(payload)
        : await auth.register({ ...payload, name: form.name.trim() });
      finish(res, mode === 'register');
    } catch (err) {
      const fe = fieldErrors(err);
      setErrors(fe);
      setFormError(err.message || 'Something went wrong. Please try again.');
      if (err.status === 0) toast.error(err);
      setSubmitting(false);
    }
  };

  const tryDemo = async () => {
    setFormError('');
    setDemoLoading(true);
    try {
      const res = await auth.demo();
      login(res.token, res.user);
      toast.success('Demo account ready — explore freely, it has its own sample data.');
      navigate(res.user?.onboarded === false ? '/onboarding' : '/dashboard', { replace: true });
    } catch (err) {
      setFormError(err.message || 'Could not start the demo.');
      toast.error(err);
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6FB] dark:bg-slate-950 flex relative overflow-hidden">
      <div className="absolute -top-32 -left-32 w-96 h-96 bg-blue-200/50 dark:bg-blue-900/20 rounded-full blur-3xl pointer-events-none" aria-hidden />
      <div className="absolute -bottom-32 -right-32 w-96 h-96 bg-teal-200/40 dark:bg-teal-900/20 rounded-full blur-3xl pointer-events-none" aria-hidden />
      <div className="absolute top-1/2 left-3/4 w-72 h-72 bg-amber-100/50 dark:bg-amber-900/10 rounded-full blur-3xl pointer-events-none" aria-hidden />

      {/* Product pitch (desktop) */}
      <section className="hidden lg:flex flex-1 flex-col justify-center px-16 xl:px-24 relative z-10" aria-label="About Learnify">
        <div className="max-w-lg">
          <div className="flex items-center gap-3 mb-10">
            <div className="w-11 h-11 rounded-2xl bg-[#3555F5] flex items-center justify-center text-white font-extrabold text-xl shadow-md" aria-hidden>L</div>
            <span className="font-bold text-2xl text-slate-900 dark:text-white tracking-tight">Learnify</span>
          </div>
          <h2 className="text-4xl font-extrabold text-slate-900 dark:text-white leading-tight tracking-tight">
            Study smarter from <span className="text-[#3555F5]">your own</span> course material.
          </h2>
          <ul className="mt-10 space-y-5">
            {FEATURES.map(f => (
              <li key={f.title} className="flex gap-4">
                <span className="w-10 h-10 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 shadow-sm flex items-center justify-center shrink-0">
                  <f.icon className="w-5 h-5 text-[#3555F5]" aria-hidden />
                </span>
                <span>
                  <span className="block font-semibold text-slate-900 dark:text-white">{f.title}</span>
                  <span className="block text-sm text-slate-500 dark:text-slate-400 mt-0.5">{f.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Auth card */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-8 relative z-10">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 shadow-xl border border-slate-100 dark:border-slate-800 animate-fade-in">
          <div className="text-center mb-6">
            <div className="lg:hidden w-12 h-12 rounded-2xl bg-[#3555F5] flex items-center justify-center text-white font-extrabold text-2xl mx-auto shadow-md mb-3" aria-hidden>L</div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              {mode === 'signin' ? 'Welcome back' : 'Create your account'}
            </h1>
            <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">
              {mode === 'signin' ? 'Sign in to continue to Learnify.' : 'Free, and your data stays yours.'}
            </p>
          </div>

          <div role="tablist" aria-label="Account" className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl mb-5 text-sm font-semibold" onKeyDown={onTabKey}>
            {MODES.map(m => (
              <button key={m.value} id={`${tabsId}-${m.value}`} type="button" role="tab" aria-selected={mode === m.value}
                aria-controls={`${tabsId}-panel`} tabIndex={mode === m.value ? 0 : -1} onClick={() => switchMode(m.value)}
                className={cx('flex-1 py-2 rounded-xl transition-colors',
                  mode === m.value ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white')}>
                {m.label}
              </button>
            ))}
          </div>

          <div id={`${tabsId}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-${mode}`}>
            {formError && (
              <div role="alert" className="mb-4 p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-sm rounded-xl flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={onSubmit} noValidate className="space-y-4">
              {mode === 'register' && (
                <Field label="Name" error={errors.name}>
                  {id => (
                    <Input id={id} ref={firstFieldRef} value={form.name} onChange={set('name')} autoComplete="name"
                      placeholder="Alex Turing" aria-invalid={Boolean(errors.name)} required maxLength={100} />
                  )}
                </Field>
              )}
              <Field label="Email" error={errors.email}>
                {id => (
                  <Input id={id} ref={mode === 'signin' ? firstFieldRef : undefined} type="email" value={form.email} onChange={set('email')}
                    autoComplete="email" inputMode="email" placeholder="alex@university.edu" aria-invalid={Boolean(errors.email)} required />
                )}
              </Field>
              <Field label="Password" error={errors.password}
                hint={mode === 'register' ? 'At least 8 characters, including a letter and a number.' : undefined}>
                {id => (
                  <div className="relative">
                    <Input id={id} type={showPassword ? 'text' : 'password'} value={form.password} onChange={set('password')}
                      autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} aria-invalid={Boolean(errors.password)}
                      className="pr-11" required />
                    <button type="button" onClick={() => setShowPassword(s => !s)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white">
                      {showPassword ? <EyeOff className="w-4 h-4" aria-hidden /> : <Eye className="w-4 h-4" aria-hidden />}
                    </button>
                  </div>
                )}
              </Field>

              <Button type="submit" size="lg" className="w-full mt-2" loading={submitting} disabled={busy}>
                {mode === 'signin' ? 'Sign in' : 'Create account'}
              </Button>
            </form>
          </div>

          <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800 text-center">
            <Button variant="secondary" className="w-full" icon={Sparkles} loading={demoLoading} disabled={busy} onClick={tryDemo}>
              Try the demo
            </Button>
            <p className="text-[11px] text-slate-400 mt-2">Creates a private demo account with sample course data.</p>
          </div>
        </div>
      </main>
    </div>
  );
}
