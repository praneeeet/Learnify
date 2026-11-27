// Counts reading seconds per page while the tab is visible, the reader is on screen and the user is active,
// and reports them to the server every 15 s (and when the tab is hidden or the reader closes).
import { useEffect, useRef } from 'react';
import { materials as materialsApi } from '../../services/api';

const FLUSH_MS = 15000;
const IDLE_MS = 2 * 60 * 1000;
const READ_THRESHOLD_S = 8;

/**
 * @param {{materialId:number, page:number|null, inView:boolean, enabled?:boolean, onPageRead?:(page:number)=>void}} opts
 * onPageRead fires once per page when it has been read for READ_THRESHOLD_S seconds in this session.
 */
export default function useReadingTracker({ materialId, page, inView, enabled = true, onPageRead }) {
  const state = useRef({ page, inView, enabled, onPageRead });
  state.current = { page, inView, enabled, onPageRead };
  const pending = useRef(new Map());
  const session = useRef(new Map());
  const lastActivity = useRef(Date.now());

  useEffect(() => {
    pending.current = new Map();
    session.current = new Map();
    const mark = () => { lastActivity.current = Date.now(); };
    const events = ['scroll', 'wheel', 'mousemove', 'keydown', 'touchstart', 'pointerdown'];
    events.forEach(ev => window.addEventListener(ev, mark, { passive: true, capture: true }));

    const flush = () => {
      const entries = [...pending.current.entries()];
      pending.current = new Map();
      for (const [p, seconds] of entries) {
        if (seconds < 1) continue;
        materialsApi.trackReading(materialId, { page: p, seconds: Math.min(600, Math.round(seconds)) }).catch(() => { /* best effort */ });
      }
    };

    const tick = setInterval(() => {
      const s = state.current;
      if (!s.enabled || !s.inView || !s.page) return;
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastActivity.current > IDLE_MS) return;
      pending.current.set(s.page, (pending.current.get(s.page) || 0) + 1);
      const total = (session.current.get(s.page) || 0) + 1;
      session.current.set(s.page, total);
      if (total === READ_THRESHOLD_S) s.onPageRead?.(s.page);
    }, 1000);
    const flusher = setInterval(flush, FLUSH_MS);
    const onVis = () => { if (document.visibilityState === 'hidden') flush(); else mark(); };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      clearInterval(tick);
      clearInterval(flusher);
      document.removeEventListener('visibilitychange', onVis);
      events.forEach(ev => window.removeEventListener(ev, mark, { capture: true }));
      flush();
    };
  }, [materialId]);
}
