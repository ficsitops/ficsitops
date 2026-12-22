import type { PlanDraft } from './game-data.ts';

const STEPS = 100;
const TYPING_MS = 800;

type Last = { fields: string; at: number };
export type DraftHistory = {
  draft: PlanDraft | null;
  past: readonly PlanDraft[];
  future: readonly PlanDraft[];
  last: Last | null;
};
export type DraftAction =
  | { kind: 'open'; draft: PlanDraft }
  | { kind: 'edit'; part: Partial<PlanDraft>; at: number; since?: PlanDraft | null }
  | { kind: 'undo' }
  | { kind: 'redo' };

export const noHistory: DraftHistory = { draft: null, past: [], future: [], last: null };

export function draftHistory(history: DraftHistory, action: DraftAction): DraftHistory {
  const { draft, past, future, last } = history;
  if (action.kind === 'open') return { ...noHistory, draft: action.draft };
  if (!draft) return history;
  if (action.kind === 'undo') {
    const previous = past.at(-1);
    return previous ? { draft: previous, past: past.slice(0, -1), future: [draft, ...future], last: null } : history;
  }
  if (action.kind === 'redo') {
    const [next, ...rest] = future;
    return next ? { draft: next, past: [...past, draft], future: rest, last: null } : history;
  }
  if (action.since !== undefined && action.since !== draft) return history;
  const fields = Object.keys(action.part).sort().join();
  const typing = last?.fields === fields && action.at - last.at < TYPING_MS;
  return {
    draft: { ...draft, ...action.part },
    past: typing ? past : [...past, draft].slice(-STEPS),
    future: [],
    last: { fields, at: action.at },
  };
}
