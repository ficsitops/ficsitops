import type { Operation } from '../../../packages/solver/src/load-dataset';
import type { MachineSettings } from '../../../packages/solver/src/schedule-machines';
import { number } from './format';

export function MachineControls({
  operation,
  settings,
  inherited,
  onChange,
}: {
  operation: Operation;
  settings: MachineSettings;
  inherited: MachineSettings;
  onChange: (settings: MachineSettings) => void;
}) {
  const set = (part: MachineSettings) =>
    onChange(Object.fromEntries(Object.entries({ ...settings, ...part }).filter(([, value]) => value !== undefined)));
  const { clock: limits, amplification } = operation;
  const steps =
    limits.kind === 'adjustable'
      ? Array.from({ length: limits.maxShards + 1 }, (_, shards) =>
          Math.min(limits.ratio.max, limits.withoutShardsMax + shards * limits.incrementPerShard),
        )
      : [];
  const chosen = settings.maxClockRatio;
  return (
    <div className="machine-controls">
      {limits.kind === 'adjustable' && (
        <label>
          Highest clock
          <select
            value={settings.maxClockRatio ?? ''}
            onChange={(event) =>
              set({ maxClockRatio: event.target.value === '' ? undefined : Number(event.target.value) })
            }
          >
            <option value="">Plan setting ({number((inherited.maxClockRatio ?? 1) * 100)}%)</option>
            {chosen !== undefined && !steps.includes(chosen) && <option value={chosen}>{number(chosen * 100)}%</option>}
            {steps.map((ratio, shards) => {
              return (
                <option key={shards} value={ratio}>
                  {number(ratio * 100)}% ({shards} {shards === 1 ? 'shard' : 'shards'})
                </option>
              );
            })}
          </select>
        </label>
      )}
      {amplification.kind === 'output' && (
        <label>
          Somersloops per machine
          <select
            value={settings.somersloops ?? ''}
            onChange={(event) =>
              set({ somersloops: event.target.value === '' ? undefined : Number(event.target.value) })
            }
          >
            <option value="">Plan setting ({inherited.somersloops ?? 0})</option>
            {Array.from({ length: amplification.slots + 1 }, (_, count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
