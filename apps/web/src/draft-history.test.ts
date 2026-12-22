import assert from 'node:assert/strict';
import { test } from 'node:test';
import { draftHistory, noHistory, type DraftAction, type DraftHistory } from './draft-history.ts';
import type { PlanDraft } from './game-data.ts';

const start = { name: 'a', priority: 'resources' } as PlanDraft;
const run = (...actions: DraftAction[]) => actions.reduce<DraftHistory>(draftHistory, noHistory);

test('undo and redo step through edits, and a new edit drops the redo steps', () => {
  const edits: DraftAction[] = [
    { kind: 'open', draft: start },
    { kind: 'edit', part: { name: 'b' }, at: 0 },
    { kind: 'edit', part: { name: 'c' }, at: 5000 },
  ];
  assert.equal(run(...edits, { kind: 'undo' }).draft?.name, 'b');
  assert.equal(run(...edits, { kind: 'undo' }, { kind: 'undo' }, { kind: 'undo' }).draft?.name, 'a');
  assert.equal(run(...edits, { kind: 'undo' }, { kind: 'redo' }).draft?.name, 'c');
  const changed = run(...edits, { kind: 'undo' }, { kind: 'edit', part: { name: 'd' }, at: 9000 }, { kind: 'redo' });
  assert.equal(changed.draft?.name, 'd');
});

test('typing in one field is a single step', () => {
  const typed = run(
    { kind: 'open', draft: start },
    { kind: 'edit', part: { name: 'b' }, at: 0 },
    { kind: 'edit', part: { name: 'bc' }, at: 300 },
    { kind: 'edit', part: { priority: 'machines' }, at: 400 },
  );
  assert.equal(typed.past.length, 2);
});

test('opening a plan clears the history, and a late answer for an older draft is ignored', () => {
  const opened = run({ kind: 'open', draft: start }, { kind: 'edit', part: { name: 'b' }, at: 0 });
  assert.equal(draftHistory(opened, { kind: 'open', draft: start }).past.length, 0);
  assert.equal(draftHistory(opened, { kind: 'edit', part: { name: 'late' }, at: 1, since: start }), opened);
});
