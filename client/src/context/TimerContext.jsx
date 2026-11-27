import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { sessions as sessionsApi, getToken } from '../services/api';
import { useAuth } from './AuthContext';
import { useToast } from '../components/Toast';

/*
 * Pomodoro focus timer shared by the whole app.
 *
 * State lives in localStorage as wall-clock timestamps (`endsAt`), so a reload or a second tab shows the same countdown.
 * A finished focus block is saved with POST /sessions (the server computes minutes and awards XP), then a break starts.
 * Other pages call `startFocus({ taskId, subjectId, conceptId, title })` from `useTimerControls()` to time a specific task.
 */

const STORAGE_KEY = 'studyos_timer';
const PENDING_KEY = 'studyos_timer_pending'; // focus sessions that could not be saved (offline / server error)
const SOUND_KEY = 'studyos_timer_sound';
const MIN_SESSION_MS = 60 * 1000; // the API rejects sessions under one minute
const TICK_MS = 500;

const TimerControlsContext = createContext(null); // changes only on phase/status transitions
const TimerClockContext = createContext(null);    // changes every tick

const read = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch { return fallback; }
};
const write = (key, value) => {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* private mode / quota */ }
};

const newBlockId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const minutesOr = (v, fallback) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : fallback);

function idleState(phase, durationMs, { userId = null, link = null } = {}) {
  return { v: 1, userId, blockId: newBlockId(), phase, status: 'idle', durationMs, remainingMs: durationMs, endsAt: null, startedAt: null, link };
}

function isValidState(s) {
  return s && s.v === 1 && (s.phase === 'focus' || s.phase === 'break')
    && ['idle', 'running', 'paused'].includes(s.status) && Number.isFinite(s.durationMs);
}

const remainingOf = (s, now) => (s.status === 'running' ? Math.max(0, s.endsAt - now) : s.remainingMs);

export function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- sound (WebAudio, no asset files)
let audioCtx = null;
function getAudio() {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!audioCtx) {
    try { audioCtx = new AC(); } catch { return null; }
  }
  return audioCtx;
}
/** Must run inside a user gesture at least once so later beeps are allowed to play. */
function unlockAudio() {
  const ctx = getAudio();
  if (ctx?.state === 'suspended') ctx.resume().catch(() => {});
}
function beep() {
  const ctx = getAudio();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const t0 = ctx.currentTime + 0.05;
    [[0, 880], [0.22, 880], [0.44, 1174.7]].forEach(([offset, freq]) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0 + offset);
      gain.gain.exponentialRampToValueAtTime(0.2, t0 + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0 + offset);
      osc.stop(t0 + offset + 0.2);
    });
  } catch { /* audio not available */ }
}

// ---------------------------------------------------------------- provider
export function TimerProvider({ children }) {
  const { user, loading: authLoading, applyXp } = useAuth();
  const toast = useToast();

  const focusMs = minutesOr(user?.focusMinutes, 25) * 60000;
  const breakMs = minutesOr(user?.breakMinutes, 5) * 60000;
  const durations = useRef({ focus: focusMs, break: breakMs });
  durations.current = { focus: focusMs, break: breakMs };

  const [state, setState] = useState(() => {
    const saved = read(STORAGE_KEY, null);
    return isValidState(saved) ? saved : idleState('focus', 25 * 60000);
  });
  const stateRef = useRef(state);
  const [now, setNow] = useState(() => Date.now());
  const [saving, setSaving] = useState(false);
  const [sound, setSoundState] = useState(() => read(SOUND_KEY, true) !== false);
  const soundRef = useRef(sound);
  soundRef.current = sound;

  const userId = user?.id ?? null;
  const ready = Boolean(userId) && state.userId === userId;

  const commit = useCallback(next => {
    stateRef.current = next;
    setState(next);
    setNow(Date.now());
    write(STORAGE_KEY, next);
  }, []);

  // ---- saving focus sessions (with retry for offline / 5xx failures)
  const postSession = useCallback(async payload => {
    const res = await sessionsApi.create(payload);
    if (res?.xp) applyXp(res.xp);
    return res;
  }, [applyXp]);

  const flushPending = useCallback(async () => {
    const pending = read(PENDING_KEY, []);
    if (!Array.isArray(pending) || !pending.length) return;
    const keep = [];
    for (const item of pending) {
      if (item.userId !== stateRef.current.userId) continue; // belongs to another account — drop
      try {
        await postSession(item.payload);
      } catch (err) {
        if (!err?.status || err.status >= 500 || err.status === 429) keep.push(item);
      }
    }
    write(PENDING_KEY, keep.length ? keep : null);
  }, [postSession]);

  const saveFocus = useCallback(async (startedAtMs, endedAtMs, link, ownerId) => {
    if (endedAtMs - startedAtMs < MIN_SESSION_MS) return;
    const payload = { kind: 'focus', startedAt: new Date(startedAtMs).toISOString(), endedAt: new Date(endedAtMs).toISOString() };
    if (link?.taskId) payload.taskId = link.taskId;
    if (link?.subjectId) payload.subjectId = link.subjectId;
    if (link?.conceptId) payload.conceptId = link.conceptId;
    setSaving(true);
    try {
      await postSession(payload);
      flushPending();
    } catch (err) {
      const retryable = !err?.status || err.status >= 500 || err.status === 429;
      if (retryable) {
        write(PENDING_KEY, [...read(PENDING_KEY, []), { userId: ownerId, payload }]);
        toast.error("Couldn't save your focus session — it will be retried automatically.");
      } else {
        toast.error(`Couldn't save your focus session: ${err.message}`);
      }
    } finally {
      setSaving(false);
    }
  }, [postSession, flushPending, toast]);

  // ---- account changes: bind the timer to the signed-in user, wipe it on sign-out
  useEffect(() => {
    if (authLoading) return;
    const s = stateRef.current;
    if (!userId) {
      // Only a real sign-out (token gone) wipes the timer — not a failed session check while offline
      if (!getToken() && (s.userId || s.status !== 'idle')) {
        commit(idleState('focus', durations.current.focus));
        write(PENDING_KEY, null);
      }
      return;
    }
    if (s.userId !== userId) {
      commit(s.userId == null && s.status === 'idle'
        ? { ...s, userId }
        : idleState('focus', durations.current.focus, { userId }));
    }
  }, [userId, authLoading, commit]);

  useEffect(() => { if (ready) flushPending(); }, [ready, flushPending]);

  // ---- idle timers follow the user's settings
  useEffect(() => {
    const s = stateRef.current;
    if (s.status !== 'idle') return;
    const d = s.phase === 'focus' ? focusMs : breakMs;
    if (s.durationMs !== d) commit({ ...s, durationMs: d, remainingMs: d });
  }, [focusMs, breakMs, commit]);

  // ---- other tabs
  useEffect(() => {
    const onStorage = e => {
      if (e.key !== STORAGE_KEY) return;
      let next = null;
      try { next = e.newValue ? JSON.parse(e.newValue) : null; } catch { /* ignore */ }
      const s = isValidState(next) ? next : idleState('focus', durations.current.focus, { userId: stateRef.current.userId });
      stateRef.current = s;
      setState(s);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // ---- ticking
  useEffect(() => {
    if (state.status !== 'running') return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), TICK_MS);
    const onVisible = () => { if (!document.hidden) setNow(Date.now()); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
  }, [state.status, state.blockId]);

  // ---- phase transitions
  const finishFocus = useCallback((s, endedAtMs, { natural }) => {
    const focusedMs = natural ? s.durationMs : s.durationMs - remainingOf(s, endedAtMs);
    const startedAtMs = endedAtMs - focusedMs;
    const t = Date.now();
    const brk = durations.current.break;
    // If the break would already be over (tab was closed), go straight back to an idle focus block
    const breakOver = natural && t >= endedAtMs + brk;
    const next = breakOver
      ? idleState('focus', durations.current.focus, { userId: s.userId, link: s.link })
      : { ...idleState('break', brk, { userId: s.userId, link: s.link }), status: 'running', endsAt: (natural ? endedAtMs : t) + brk, startedAt: natural ? endedAtMs : t };
    commit(next);
    saveFocus(startedAtMs, endedAtMs, s.link, s.userId);
    return { focusedMs, breakOver };
  }, [commit, saveFocus]);

  const completeRunning = useCallback(() => {
    const s = stateRef.current;
    // Another tab may already have completed this block
    const stored = read(STORAGE_KEY, null);
    if (isValidState(stored) && (stored.blockId !== s.blockId || stored.status !== 'running')) {
      stateRef.current = stored;
      setState(stored);
      return;
    }
    if (soundRef.current) beep();
    if (s.phase === 'focus') {
      const { breakOver } = finishFocus(s, s.endsAt, { natural: true });
      toast.success(breakOver
        ? 'Focus block complete and saved.'
        : `Focus block complete. Take a ${Math.round(durations.current.break / 60000)}-minute break.`);
    } else {
      commit(idleState('focus', durations.current.focus, { userId: s.userId, link: s.link }));
      toast.info('Break over — ready for the next focus block?');
    }
  }, [commit, finishFocus, toast]);

  const remainingMs = remainingOf(state, now);
  useEffect(() => {
    if (ready && state.status === 'running' && remainingMs <= 0) completeRunning();
  }, [ready, state.status, remainingMs, completeRunning]);

  // ---- document title
  const savedTitle = useRef(null); // the page's own title, restored when the timer stops
  const lastSetTitle = useRef(null);
  const display = formatClock(remainingMs);
  useEffect(() => {
    if (state.status === 'running') {
      // A page that set its own title since our last tick becomes the title to restore
      if (savedTitle.current == null || document.title !== lastSetTitle.current) savedTitle.current = document.title;
      const title = `${display} ${state.phase === 'focus' ? 'Focus' : 'Break'} · Learnify`;
      document.title = title;
      lastSetTitle.current = title;
    } else if (savedTitle.current != null) {
      if (document.title === lastSetTitle.current) document.title = savedTitle.current;
      savedTitle.current = null;
      lastSetTitle.current = null;
    }
  }, [state.status, state.phase, display]);

  // ---- actions
  const start = useCallback(() => {
    unlockAudio();
    const s = stateRef.current;
    if (s.status === 'running') return;
    const t = Date.now();
    commit({ ...s, userId: s.userId ?? userId, status: 'running', endsAt: t + s.remainingMs, startedAt: s.startedAt ?? t });
  }, [commit, userId]);

  const pause = useCallback(() => {
    const s = stateRef.current;
    if (s.status !== 'running') return;
    commit({ ...s, status: 'paused', remainingMs: Math.max(0, s.endsAt - Date.now()), endsAt: null });
  }, [commit]);

  const toggle = useCallback(() => {
    if (stateRef.current.status === 'running') pause(); else start();
  }, [pause, start]);

  /** Abandon the current block (nothing is saved) and go back to a fresh focus block. */
  const reset = useCallback(() => {
    const s = stateRef.current;
    commit(idleState('focus', durations.current.focus, { userId: s.userId ?? userId, link: s.link }));
  }, [commit, userId]);

  /** End the current phase early. Skipping a focus block saves the time already focused (if ≥ 1 min) and starts the break. */
  const skip = useCallback(() => {
    unlockAudio();
    const s = stateRef.current;
    if (s.phase === 'focus') {
      if (s.status === 'idle') {
        commit({ ...idleState('break', durations.current.break, { userId: s.userId ?? userId, link: s.link }), status: 'running', endsAt: Date.now() + durations.current.break, startedAt: Date.now() });
        return;
      }
      const { focusedMs } = finishFocus(s, Date.now(), { natural: false });
      if (focusedMs < MIN_SESSION_MS) toast.info('Focus block skipped (under a minute, not saved).');
    } else {
      commit(idleState('focus', durations.current.focus, { userId: s.userId ?? userId, link: s.link }));
    }
  }, [commit, finishFocus, toast, userId]);

  /** Start (or re-target) a focus block for a task/subject/concept. */
  const startFocus = useCallback(({ taskId = null, subjectId = null, conceptId = null, title = null } = {}) => {
    unlockAudio();
    const link = { taskId, subjectId, conceptId, title };
    const s = stateRef.current;
    const t = Date.now();
    if (s.phase === 'focus' && s.status !== 'idle') {
      // Keep the time already focused; just attach the new target (and resume if paused)
      commit(s.status === 'running' ? { ...s, link } : { ...s, link, status: 'running', endsAt: t + s.remainingMs });
    } else {
      const d = durations.current.focus;
      commit({ ...idleState('focus', d, { userId: s.userId ?? userId, link }), status: 'running', endsAt: t + d, startedAt: t });
    }
    toast.info(title ? `Focusing on “${title}”` : 'Focus block started');
  }, [commit, toast, userId]);

  const clearLink = useCallback(() => commit({ ...stateRef.current, link: null }), [commit]);

  const setSound = useCallback(on => {
    setSoundState(on);
    write(SOUND_KEY, on);
    if (on) { unlockAudio(); beep(); }
  }, []);

  const controls = useMemo(() => ({
    phase: state.phase,
    status: state.status,
    isRunning: state.status === 'running',
    isPaused: state.status === 'paused',
    isIdle: state.status === 'idle',
    link: state.link,
    focusMinutes: focusMs / 60000,
    breakMinutes: breakMs / 60000,
    saving,
    sound,
    start, pause, toggle, reset, skip, startFocus, clearLink, setSound,
  }), [state.phase, state.status, state.link, focusMs, breakMs, saving, sound, start, pause, toggle, reset, skip, startFocus, clearLink, setSound]);

  const clock = useMemo(() => ({
    remainingMs,
    durationMs: state.durationMs,
    progress: state.durationMs ? Math.min(1, Math.max(0, 1 - remainingMs / state.durationMs)) : 0,
    display,
  }), [remainingMs, state.durationMs, display]);

  return (
    <TimerControlsContext.Provider value={controls}>
      <TimerClockContext.Provider value={clock}>{children}</TimerClockContext.Provider>
    </TimerControlsContext.Provider>
  );
}

/**
 * Timer state and actions without the ticking clock — use this in pages so they don't re-render every second.
 * useTimerControls() -> { phase, status, isRunning, isPaused, isIdle, link, focusMinutes, breakMinutes, saving, sound,
 *                         start, pause, toggle, reset, skip, startFocus({taskId, subjectId, conceptId, title}), clearLink, setSound }
 */
export function useTimerControls() {
  const ctx = useContext(TimerControlsContext);
  if (!ctx) throw new Error('useTimerControls must be used inside TimerProvider');
  return ctx;
}

/** Everything in useTimerControls() plus the live clock: { remainingMs, durationMs, progress (0-1), display ('mm:ss') }. */
export function useTimer() {
  const controls = useTimerControls();
  const clock = useContext(TimerClockContext);
  return { ...controls, ...clock };
}
