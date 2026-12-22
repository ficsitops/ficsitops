import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchScore } from './item-match.ts';

test('finds items by the start of a name, a word, initials or anywhere inside', () => {
  const name = 'Reinforced Iron Plate';
  assert.deepEqual(
    ['rein', 'iron', 'rip', 'forced', 'plate iron', 'steel'].map((query) => matchScore(name, query)),
    [0, 1, 2, 3, 4, null],
  );
  assert.equal(matchScore(name, '  '), 0);
});
