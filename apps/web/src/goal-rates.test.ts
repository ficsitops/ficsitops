import assert from 'node:assert/strict';
import { test } from 'node:test';
import { duration, goalTargets, simpleRate, tidySaved, typedRate } from './goal-rates.ts';

test('rounds to rates a player would type', () => {
  assert.deepEqual([1.0416666666666667, 2.5, 12.49, 0.4166, 0.04].map(simpleRate), [1, 3, 12, 0.4, 0.1]);
  assert.deepEqual([60, 125, 480.2, 0].map(duration), ['1 h', '2 h 5 min', '8 h 1 min', '0 min']);
});

test('says where each goal rate came from and how long it really takes', () => {
  const [plates, rotors] = goalTargets(
    'Phase 2 · Construction Dock',
    [
      { itemId: 'Plate', count: 1000 },
      { itemId: 'Rotor', count: 480 },
    ],
    480,
  );
  assert.equal(plates.rate, '2');
  assert.equal(
    plates.why,
    'Phase 2 · Construction Dock needs 1,000. At 2 a minute, that takes 8 h 20 min. Exactly 8 h would need 2.08 a minute.',
  );
  assert.equal(rotors.rate, '1');
  assert.equal(rotors.why, 'Phase 2 · Construction Dock needs 480. At 1 a minute, that takes 8 h.');
});

test('rates the app fills in look typed', () => {
  assert.deepEqual(
    [
      typedRate(1.0416666666666667),
      typedRate(1.0416666666666667, 'down'),
      typedRate(22.5),
      typedRate(0.001),
      typedRate(4.999, 'down'),
    ],
    [1.04, 1.04, 22.5, 0.01, 4.99],
  );
  assert.equal(typedRate((0.29 * 100) / 100, 'down'), 0.29);
  assert.deepEqual(
    [tidySaved('1.0416666666666667'), tidySaved('1.25'), tidySaved('0.3333'), tidySaved('60')],
    ['1.04', '1.25', '0.3333', '60'],
  );
});
