import { useCallback, useEffect, useReducer } from 'react';
import { draftHistory, noHistory } from './draft-history';
import type { PlanDraft } from './game-data';

const typingIn = (target: EventTarget | null) =>
  target instanceof HTMLElement && target.closest('input:not([type=checkbox]):not([type=range]), textarea') !== null;

export function useDraft() {
  const [{ draft, past, future }, dispatch] = useReducer(draftHistory, noHistory);
  const openDraft = useCallback((next: PlanDraft) => dispatch({ kind: 'open', draft: next }), []);
  const edit = useCallback(
    (part: Partial<PlanDraft>, since?: PlanDraft | null) =>
      dispatch({ kind: 'edit', part, at: Date.now(), ...(since !== undefined && { since }) }),
    [],
  );
  const undo = useCallback(() => dispatch({ kind: 'undo' }), []);
  const redo = useCallback(() => dispatch({ kind: 'redo' }), []);
  useEffect(() => {
    function follow(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || typingIn(event.target)) return;
      const key = event.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      event.preventDefault();
      if (key === 'y' || event.shiftKey) redo();
      else undo();
    }
    addEventListener('keydown', follow);
    return () => removeEventListener('keydown', follow);
  }, [undo, redo]);
  return { draft, openDraft, edit, undo, redo, canUndo: past.length > 0, canRedo: future.length > 0 };
}
