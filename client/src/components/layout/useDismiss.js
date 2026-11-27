import { useEffect } from 'react';

/**
 * Close a popover on outside click/tap and on Escape.
 * `refs` are the elements that count as "inside" (usually the trigger button and the panel).
 * On Escape focus goes back to `returnFocusRef` (the trigger) so keyboard users don't get lost.
 */
export function useDismiss(open, onClose, refs, returnFocusRef) {
  useEffect(() => {
    if (!open) return undefined;
    const inside = target => refs.some(r => r.current && r.current.contains(target));
    const onPointer = e => { if (!inside(e.target)) onClose(); };
    const onKey = e => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        returnFocusRef?.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer, { passive: true });
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose]);
}

/** Arrow-key navigation between [role="menuitem"] elements inside a menu container. */
export function menuKeyDown(e) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
  const items = [...e.currentTarget.querySelectorAll('[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled])')];
  if (!items.length) return;
  e.preventDefault();
  const i = items.indexOf(document.activeElement);
  let next = 0;
  if (e.key === 'ArrowDown') next = i < 0 ? 0 : (i + 1) % items.length;
  else if (e.key === 'ArrowUp') next = i < 0 ? items.length - 1 : (i - 1 + items.length) % items.length;
  else if (e.key === 'End') next = items.length - 1;
  items[next].focus();
}
