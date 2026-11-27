// Small accessible dropdown menu: button opens a list of actions; Escape / outside click closes; arrow keys move focus.
import React, { useEffect, useId, useRef, useState } from 'react';
import { cx } from '../ui';

/**
 * <Menu label="More actions" icon={MoreVertical} items={[{label, icon, onClick, danger, disabled}]} />
 * Pass `trigger` (render fn receiving button props) to customise the button.
 */
export default function Menu({ label, icon: Icon, items, align = 'right', className, trigger, buttonClassName }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const listRef = useRef(null);
  const id = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onDown = e => { if (!rootRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    setTimeout(() => listRef.current?.querySelector('[role="menuitem"]:not([disabled])')?.focus(), 0);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('touchstart', onDown); };
  }, [open]);

  const onKeyDown = e => {
    if (!open) return;
    const els = Array.from(listRef.current?.querySelectorAll('[role="menuitem"]:not([disabled])') || []);
    const i = els.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); rootRef.current?.querySelector('button')?.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); els[(i + 1) % els.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); els[(i - 1 + els.length) % els.length]?.focus(); }
    else if (e.key === 'Tab') setOpen(false);
  };

  const buttonProps = {
    type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': open, 'aria-controls': id, 'aria-label': label, title: label,
    onClick: () => setOpen(o => !o),
  };

  return (
    <div ref={rootRef} className={cx('relative inline-block', className)} onKeyDown={onKeyDown}>
      {trigger ? trigger(buttonProps) : (
        <button {...buttonProps}
          className={cx('p-2 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3555F5]/50', buttonClassName)}>
          <Icon className="w-4 h-4" aria-hidden />
        </button>
      )}
      {open && (
        <div ref={listRef} id={id} role="menu" aria-label={label}
          className={cx('absolute z-30 mt-1 min-w-[11rem] py-1 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl',
            align === 'right' ? 'right-0' : 'left-0')}>
          {items.filter(Boolean).map(item => (
            <button key={item.label} type="button" role="menuitem" disabled={item.disabled}
              onClick={() => { setOpen(false); item.onClick?.(); }}
              className={cx('w-full flex items-center gap-2 px-3 py-2 text-sm text-left focus:outline-none disabled:opacity-40',
                item.danger ? 'text-rose-600 hover:bg-rose-50 focus:bg-rose-50 dark:hover:bg-rose-950/50 dark:focus:bg-rose-950/50'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 focus:bg-slate-100 dark:hover:bg-slate-800 dark:focus:bg-slate-800')}>
              {item.icon && <item.icon className="w-4 h-4 shrink-0" aria-hidden />}
              <span className="flex-1">{item.label}</span>
              {item.hint && <span className="text-[10px] text-slate-400">{item.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
