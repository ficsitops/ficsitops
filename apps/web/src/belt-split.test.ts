import assert from 'node:assert/strict';
import test from 'node:test';
import { balancer, balancerShares, manifold, manifoldFill } from './belt-split.ts';

test('a manifold has a splitter at every machine but the last', () => {
  assert.deepEqual(
    [0, 1, 2, 7].map((n) => manifold(n).splitters),
    [0, 0, 1, 6],
  );
});

test('a balancer splits in twos and threes', () => {
  assert.deepEqual(balancer(1), { levels: [], splitters: 0, loopBack: 0, mergers: 0, load: 1 });
  assert.deepEqual(balancer(2), { levels: [2], splitters: 1, loopBack: 0, mergers: 0, load: 1 });
  assert.deepEqual(balancer(3), { levels: [3], splitters: 1, loopBack: 0, mergers: 0, load: 1 });
  assert.deepEqual(balancer(4), { levels: [2, 2], splitters: 3, loopBack: 0, mergers: 0, load: 1 });
  assert.deepEqual(balancer(6), { levels: [2, 3], splitters: 3, loopBack: 0, mergers: 0, load: 1 });
  assert.deepEqual(balancer(9), { levels: [3, 3], splitters: 4, loopBack: 0, mergers: 0, load: 1 });
});

test('other counts loop the spare outputs back', () => {
  assert.deepEqual(balancer(5), { levels: [2, 3], splitters: 3, loopBack: 1, mergers: 1, load: 6 / 5 });
  assert.deepEqual(balancer(7), { levels: [2, 2, 2], splitters: 7, loopBack: 1, mergers: 1, load: 8 / 7 });
  assert.deepEqual(balancer(11), { levels: [2, 2, 3], splitters: 7, loopBack: 1, mergers: 1, load: 12 / 11 });
});

test('a manifold of two machines runs at once: the splitter gives each half', () => {
  assert.deepEqual(manifoldFill(2, 30, 100), { starts: [0, 0], full: 0 });
});

test('a manifold of three smelters waits for the first to hold a stack', () => {
  const fill = manifoldFill(3, 30, 100);
  assert.deepEqual(fill.starts.slice(0, 1), [0]);
  assert.ok(Math.abs(fill.full - 100 / 15) < 1e-9);
});

test('four nuclear plants on a manifold take twelve and a half hours to all run', () => {
  const fill = manifoldFill(4, 0.2, 50);
  assert.ok(Math.abs(fill.full - 750) < 1e-6, String(fill.full));
  assert.deepEqual(
    fill.starts.map((m) => Math.round(m)),
    [0, 0, 750, 750],
  );
});

test('a balancer halves at each split', () => {
  assert.deepEqual(balancerShares([2, 2]), [0.5, 0.25]);
  assert.deepEqual(balancerShares([2, 3]), [0.5, 1 / 6]);
});

test('a balancer splits out the 2s and 3s before building for a spare count', () => {
  assert.deepEqual(balancer(15), { levels: [2, 3, 3], splitters: 8, loopBack: 1, mergers: 1, load: 6 / 5 });
  assert.deepEqual(balancer(10), { levels: [2, 2, 3], splitters: 7, loopBack: 2, mergers: 2, load: 1 });
});
