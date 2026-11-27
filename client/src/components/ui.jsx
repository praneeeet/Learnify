// Shared UI kit. Tailwind only, dark-mode aware. Import from '../components/ui'.
import React, { useEffect, useId, useRef } from 'react';
import { Loader2, X, AlertTriangle, Inbox } from 'lucide-react';

const cx = (...c) => c.filter(Boolean).join(' ');
export { cx };

const BTN = {
  primary: 'bg-[#3555F5] hover:bg-[#2542D0] text-white shadow-sm disabled:bg-[#3555F5]/50',
  secondary: 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-100 dark:border-slate-700',
  ghost: 'bg-transparent hover:bg-slate-100 text-slate-600 dark:hover:bg-slate-800 dark:text-slate-300',
  danger: 'bg-rose-600 hover:bg-rose-700 text-white disabled:bg-rose-600/50',
  success: 'bg-emerald-600 hover:bg-emerald-700 text-white disabled:bg-emerald-600/50',
};
const SIZE = { xs: 'px-2 py-1 text-xs rounded-lg gap-1', sm: 'px-3 py-1.5 text-xs rounded-xl gap-1.5', md: 'px-4 py-2 text-sm rounded-xl gap-2', lg: 'px-5 py-2.5 text-sm rounded-2xl gap-2' };

export const Button = React.forwardRef(function Button(
  { variant = 'primary', size = 'md', loading = false, icon: Icon, className, children, disabled, type = 'button', ...rest }, ref) {
  return (
    <button ref={ref} type={type} disabled={disabled || loading}
      className={cx('inline-flex items-center justify-center font-semibold transition-colors disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50', BTN[variant], SIZE[size], className)}
      {...rest}>
      {loading ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : Icon ? <Icon className="w-4 h-4" aria-hidden /> : null}
      {children}
    </button>
  );
});

export function IconButton({ icon: Icon, label, className, ...rest }) {
  return (
    <button type="button" aria-label={label} title={label}
      className={cx('p-2 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50', className)}
      {...rest}>
      <Icon className="w-4 h-4" aria-hidden />
    </button>
  );
}

export function Card({ className, children, as: Tag = 'div', ...rest }) {
  return (
    <Tag className={cx('bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-3xl shadow-sm', className)} {...rest}>
      {children}
    </Tag>
  );
}

export function PageHeader({ title, subtitle, actions, icon: Icon }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          {Icon && <Icon className="w-6 h-6 text-[#3555F5]" aria-hidden />}
          <span className="truncate">{title}</span>
        </h1>
        {subtitle && <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Spinner({ className, label = 'Loading' }) {
  return <Loader2 className={cx('w-5 h-5 animate-spin text-[#3555F5]', className)} aria-label={label} role="status" />;
}

export function PageLoader({ label = 'Loading…' }) {
  return (
    <div className="py-20 flex flex-col items-center gap-3 text-slate-400 dark:text-slate-500" role="status">
      <Spinner className="w-7 h-7" />
      <span className="text-sm font-medium">{label}</span>
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, description, action, className }) {
  return (
    <div className={cx('py-12 px-6 text-center flex flex-col items-center gap-3', className)}>
      <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
        <Icon className="w-6 h-6 text-slate-400" aria-hidden />
      </div>
      <div>
        <p className="font-semibold text-slate-800 dark:text-slate-100">{title}</p>
        {description && <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }) {
  const msg = error?.message || String(error || 'Something went wrong');
  return (
    <div role="alert" className={cx('rounded-2xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-900 p-4 flex items-start gap-3', className)}>
      <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" aria-hidden />
      <div className="flex-1 text-sm text-rose-800 dark:text-rose-200">{msg}</div>
      {onRetry && <Button size="sm" variant="secondary" onClick={onRetry}>Retry</Button>}
    </div>
  );
}

const TONES = {
  slate: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  blue: 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300',
  green: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
  amber: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  red: 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300',
  violet: 'bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300',
};
export function Badge({ tone = 'slate', className, children }) {
  return <span className={cx('inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold', TONES[tone], className)}>{children}</span>;
}

/** Mastery 0-100 → tone + label (matches server statuses). */
export function masteryTone(mastery, evidence = 1) {
  if (!evidence) return { tone: 'slate', label: 'New', color: '#94A3B8' };
  if (mastery >= 80) return { tone: 'green', label: 'Mastered', color: '#10B981' };
  if (mastery >= 50) return { tone: 'amber', label: 'Learning', color: '#F59E0B' };
  return { tone: 'red', label: 'Weak', color: '#EF4444' };
}

export function ProgressBar({ value = 0, max = 100, className, color = '#3555F5', label }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className={cx('w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden', className)}
      role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={max} aria-label={label}>
      <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
    </div>
  );
}

export function StatCard({ icon: Icon, label, value, hint, tone = 'blue' }) {
  return (
    <Card className="p-4 flex items-center gap-3">
      {Icon && (
        <div className={cx('w-10 h-10 rounded-2xl flex items-center justify-center shrink-0', TONES[tone])}>
          <Icon className="w-5 h-5" aria-hidden />
        </div>
      )}
      <div className="min-w-0">
        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{label}</p>
        <p className="text-xl font-bold text-slate-900 dark:text-white leading-tight">{value}</p>
        {hint && <p className="text-[11px] text-slate-400 truncate">{hint}</p>}
      </div>
    </Card>
  );
}

export function Tabs({ tabs, value, onChange, className }) {
  return (
    <div role="tablist" className={cx('inline-flex flex-wrap gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800', className)}>
      {tabs.map(t => (
        <button key={t.value} role="tab" aria-selected={value === t.value} type="button" onClick={() => onChange(t.value)}
          className={cx('px-3 py-1.5 rounded-xl text-xs sm:text-sm font-semibold transition-colors flex items-center gap-1.5',
            value === t.value ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white')}>
          {t.icon && <t.icon className="w-4 h-4" aria-hidden />}
          {t.label}
          {t.count != null && <span className="ml-0.5 text-[10px] px-1.5 rounded-full bg-slate-200 dark:bg-slate-700">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

const inputCls = 'w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-[#3555F5]/30 focus:border-[#3555F5] transition-colors';

/** <Field label="Title" hint="…">{id => <Input id={id} … />}</Field> or with a plain child (id auto-wired via cloneElement). */
export function Field({ label, hint, error, children, className }) {
  const id = useId();
  const child = typeof children === 'function' ? children(id) : React.isValidElement(children) ? React.cloneElement(children, { id }) : children;
  return (
    <div className={className}>
      {label && <label htmlFor={id} className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">{label}</label>}
      {child}
      {hint && !error && <p className="text-[11px] text-slate-400 mt-1">{hint}</p>}
      {error && <p className="text-[11px] text-rose-600 mt-1">{error}</p>}
    </div>
  );
}
export const Input = React.forwardRef((props, ref) => <input ref={ref} {...props} className={cx(inputCls, props.className)} />);
export const Textarea = React.forwardRef((props, ref) => <textarea ref={ref} rows={4} {...props} className={cx(inputCls, 'resize-y', props.className)} />);
export const Select = React.forwardRef(({ children, ...props }, ref) => <select ref={ref} {...props} className={cx(inputCls, 'pr-8', props.className)}>{children}</select>);

/** Accessible modal: Escape closes, focus moves inside, click on backdrop closes. */
export function Modal({ open, onClose, title, children, footer, size = 'md' }) {
  const ref = useRef(null);
  const titleId = useId();
  // Keep the latest onClose in a ref so re-renders with a new callback don't re-run the focus effect
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    const onKey = e => {
      if (e.key === 'Escape') onCloseRef.current?.();
      if (e.key === 'Tab' && ref.current) {
        const f = ref.current.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0]; const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    setTimeout(() => ref.current?.querySelector('input, textarea, select, button:not([data-close])')?.focus(), 0);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [open]);
  if (!open) return null;
  const width = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }[size];
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" onMouseDown={e => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className={cx('bg-white dark:bg-slate-900 w-full rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col', width)}>
        <div className="flex items-center justify-between gap-3 px-5 pt-5 pb-3 border-b border-slate-100 dark:border-slate-800">
          <h2 id={titleId} className="font-bold text-slate-900 dark:text-white text-lg">{title}</h2>
          <IconButton icon={X} label="Close" onClick={onClose} data-close />
        </div>
        <div className="px-5 py-4 overflow-y-auto">{children}</div>
        {footer && <div className="px-5 pb-5 pt-2 flex justify-end gap-2 flex-wrap">{footer}</div>}
      </div>
    </div>
  );
}

/** Small confirm dialog. */
export function ConfirmDialog({ open, title = 'Are you sure?', message, confirmLabel = 'Delete', onConfirm, onCancel, loading, variant = 'danger' }) {
  return (
    <Modal open={open} onClose={onCancel} title={title} size="sm"
      footer={<>
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button variant={variant} loading={loading} onClick={onConfirm}>{confirmLabel}</Button>
      </>}>
      <p className="text-sm text-slate-600 dark:text-slate-300">{message}</p>
    </Modal>
  );
}

export function Skeleton({ className }) {
  return <div className={cx('animate-pulse rounded-xl bg-slate-200/70 dark:bg-slate-800', className)} />;
}

/** "3 days ago" style relative time. */
export function timeAgo(iso) {
  if (!iso) return '';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60); if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24); if (d < 30) return `${d} day${d === 1 ? '' : 's'} ago`;
  return new Date(iso).toLocaleDateString();
}

/** Local date as YYYY-MM-DD. */
export const isoDate = (d = new Date()) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
