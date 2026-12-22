import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Operation } from '../../../packages/solver/src/load-dataset.ts';
import { settingsFor, shardsFor, type Speed } from './speed.ts';

const machine = (buildingId: string, slots: number) =>
  ({
    buildingId,
    clock: {
      kind: 'adjustable',
      ratio: { min: 0.01, max: 2.5 },
      withoutShardsMax: 1,
      incrementPerShard: 0.5,
      maxShards: 3,
    },
    amplification: slots ? { kind: 'output', slots, incrementPerSlot: 1 / slots, powerExponent: 2 } : { kind: 'none' },
  }) as unknown as Operation;
const assembler = machine('Assembler', 2),
  packager = machine('Packager', 0);

test('the finest speed setting wins, within what the machine and progress allow', () => {
  const speed: Speed = {
    all: { maxClockRatio: 1.5, fillSomersloops: true },
    buildings: { Assembler: { maxClockRatio: 2 } },
  };
  assert.deepEqual(settingsFor(assembler, speed, undefined, null), { maxClockRatio: 2, somersloops: 2 });
  assert.deepEqual(settingsFor(assembler, speed, { somersloops: 1, maxClockRatio: 0.5 }, null), {
    maxClockRatio: 0.5,
    somersloops: 1,
  });
  assert.deepEqual(settingsFor(packager, speed, undefined, null), { maxClockRatio: 1.5 });
  assert.deepEqual(settingsFor(assembler, speed, undefined, new Set()), { lockedClock: true });
  assert.deepEqual(settingsFor(assembler, speed, { maxClockRatio: 0.5 }, new Set()), { lockedClock: true });
  assert.deepEqual(settingsFor(assembler, speed, undefined, new Set(['amplification'])), {
    lockedClock: true,
    somersloops: 2,
  });
  assert.deepEqual(
    [shardsFor(assembler, 1), shardsFor(assembler, 1.01), shardsFor(assembler, 2), shardsFor(assembler, 2.5)],
    [0, 1, 2, 3],
  );
});
