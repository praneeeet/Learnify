// Single place where planner/dashboard talk to the focus timer (TimerContext is owned by another agent).
// useTimerControls() is the non-ticking variant, so pages don't re-render on every clock tick.
import { useCallback } from 'react';
import { useTimerControls } from '../../context/TimerContext';

/** Returns startFocus(task) — starts (or re-targets) a focus block for a Task object. */
export function useStartFocus() {
  const { startFocus } = useTimerControls();
  return useCallback(task => {
    startFocus({
      taskId: task.id ?? null,
      subjectId: task.subjectId ?? null,
      conceptId: task.conceptId ?? null,
      title: task.title ?? null,
    });
  }, [startFocus]);
}
