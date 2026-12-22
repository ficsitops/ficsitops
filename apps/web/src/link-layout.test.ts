import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linkCurves, placeBadges, type Box } from './link-layout.ts';

const box = (x: number, y: number): Box => ({ x, y, width: 200, height: 80 });
const boxes = new Map([
  ['left', box(0, 0)],
  ['right', box(240, 0)],
  ['end', box(120, 160)],
]);
const links = [
  { id: 'b', from: 'right', to: 'end' },
  { id: 'a', from: 'left', to: 'end' },
];

test('links that meet at one node arrive side by side, in the order of their sources', () => {
  const curves = linkCurves(links, boxes, 'down', () => true);
  assert.ok(curves.get('a')![3][0] < curves.get('b')![3][0]);
  const plain = linkCurves(links, boxes, 'down', () => false);
  assert.equal(plain.get('a')![3][0], plain.get('b')![3][0]);
});

test('badges keep clear of nodes and each other, and only kept ones may overlap', () => {
  const curves = linkCurves(links, boxes, 'down', () => true);
  const badge = { width: 90, height: 20, keep: false };
  const spots = placeBadges(
    links.map(({ id }) => ({ id, ...badge })),
    curves,
    [...boxes.values()],
  );
  const [a, b] = [spots.get('a')!, spots.get('b')!];
  assert.ok(Math.abs(a[0] - b[0]) >= 90 || Math.abs(a[1] - b[1]) >= 20);
  const blocked = [{ x: -1000, y: -1000, width: 3000, height: 3000 }];
  assert.equal(placeBadges([{ id: 'a', ...badge }], curves, blocked).size, 0);
  assert.equal(placeBadges([{ id: 'a', ...badge, keep: true }], curves, blocked).size, 1);
});
