import type { Operation } from '../../../packages/solver/src/load-dataset.ts';
import { scheduleMachines } from '../../../packages/solver/src/schedule-machines.ts';
import { number } from './format.ts';

const boxes = [...document.querySelectorAll<HTMLInputElement>('.checklist input')];
const progress = document.querySelector<HTMLProgressElement>('#progress')!;
const built = document.querySelector<HTMLOutputElement>('#built')!;

function update() {
  const count = boxes.reduce((sum, box) => (box.checked ? sum + Number(box.value) : sum), 0);
  progress.value = count;
  built.value = count === progress.max ? 'All 14 built' : `${count} of ${progress.max} machines`;
}
for (const box of boxes) box.addEventListener('change', update);
update();

const field = (id: string) => document.querySelector<HTMLInputElement>(`#${id}`)!;
const [clock, machines, power] = ['clock', 'clock-machines', 'clock-power'].map(field);
const show = (id: string, text: string) => {
  document.querySelector(`#${id}`)!.textContent = text;
};

function overclock() {
  show('clock-value', `${clock.value}%`);
  const machine: Operation = {
    recipeId: 'example',
    buildingId: 'example',
    content: 'base',
    variant: 'standard',
    baseCyclesPerMinute: 1,
    inputs: [],
    outputs: [],
    recipeAvailability: { kind: 'always' },
    buildingAvailability: { kind: 'always' },
    requiresCapacityBound: false,
    clock: {
      kind: 'adjustable',
      ratio: { min: 0.01, max: 2.5 },
      withoutShardsMax: 1,
      incrementPerShard: 0.5,
      maxShards: 3,
    },
    amplification: { kind: 'none' },
    power: { kind: 'fixed', baseMw: Math.max(0, power.valueAsNumber || 0), clockExponent: 1.321929 },
  };
  const result = scheduleMachines(
    machine,
    machines.valueAsNumber,
    { maxClockRatio: clock.valueAsNumber / 100 },
    'final',
  );
  show('clock-count', result.ok ? number(result.row.machines) : '–');
  show('clock-shards', result.ok ? number(result.row.shards) : '–');
  show('clock-total', result.ok ? `${number(result.row.power!.maxMw, 1)} MW` : '–');
}
for (const input of [clock, machines, power]) input.addEventListener('input', overclock);
overclock();
