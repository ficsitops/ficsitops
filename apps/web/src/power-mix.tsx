import { Plus, X } from 'lucide-react';
import { number } from './format';
import type { PlanDraft } from './game-data';

type Choice = { buildingId: string; fuelItemId: string };
function withClock<T extends { clock?: number }>(row: T, clock: number | undefined): T {
  const copy = { ...row };
  delete copy.clock;
  return clock === undefined ? copy : { ...copy, clock };
}

export function PowerMix({
  power,
  choices,
  clockSteps,
  label,
  onChange,
}: {
  power: PlanDraft['power'];
  choices: readonly Choice[];
  clockSteps: (buildingId: string) => readonly number[];
  label: (id: string) => string;
  onChange: (power: PlanDraft['power']) => void;
}) {
  const key = ({ buildingId, fuelItemId }: Choice) => `${buildingId}|${fuelItemId}`;
  const parse = (value: string) => {
    const [buildingId, fuelItemId] = value.split('|');
    return { buildingId, fuelItemId };
  };
  const options = choices.map((choice) => (
    <option key={key(choice)} value={key(choice)}>
      {label(choice.buildingId)} burning {label(choice.fuelItemId)}
    </option>
  ));
  const also = power?.also ?? [];
  const clockField = (
    buildingId: string,
    clock: number | undefined,
    name: string,
    set: (clock: number | undefined) => void,
  ) => {
    const steps = clockSteps(buildingId);
    if (steps.length < 2) return null;
    return (
      <select
        aria-label={name}
        value={clock ?? 1}
        onChange={(event) => {
          const value = Number(event.target.value);
          set(value === 1 ? undefined : value);
        }}
      >
        {steps.map((ratio, shards) => (
          <option key={ratio} value={ratio}>
            {number(ratio * 100)}%{shards ? ` (${shards} ${shards === 1 ? 'shard' : 'shards'} each)` : ''}
          </option>
        ))}
      </select>
    );
  };
  const setAlso = (next: NonNullable<NonNullable<PlanDraft['power']>['also']>) =>
    power && onChange({ ...power, also: next.length ? next : undefined });
  return (
    <div className="power-mix">
      <label>
        {also.length ? 'Covers the rest' : 'Generator'}
        <select
          aria-label="Power"
          value={power ? key(power) : ''}
          onChange={(event) =>
            onChange(event.target.value ? { ...parse(event.target.value), ...(also.length && { also }) } : null)
          }
        >
          <option value="">Not included</option>
          {options}
        </select>
      </label>
      {power &&
        clockField(power.buildingId, power.clock, 'Generator clock', (clock) => onChange(withClock(power, clock)))}
      {power &&
        also.map((row, index) => (
          <div key={index} className="power-row" role="group" aria-label={`Also build ${index + 1}`}>
            <input
              type="number"
              min={1}
              max={10000}
              step={1}
              aria-label="How many"
              value={row.generators}
              onChange={(event) =>
                setAlso(
                  also.map((other, at) =>
                    at === index
                      ? { ...other, generators: Math.max(1, Math.round(Number(event.target.value) || 1)) }
                      : other,
                  ),
                )
              }
            />
            <span aria-hidden="true">×</span>
            <select
              aria-label="Generator"
              value={key(row)}
              onChange={(event) =>
                setAlso(also.map((other, at) => (at === index ? { ...other, ...parse(event.target.value) } : other)))
              }
            >
              {options}
            </select>
            {clockField(row.buildingId, row.clock, `Also build ${index + 1} clock`, (clock) =>
              setAlso(also.map((other, at) => (at === index ? withClock(other, clock) : other))),
            )}
            <button
              type="button"
              className="quiet"
              aria-label={`Remove also build ${index + 1}`}
              onClick={() => setAlso(also.filter((_, at) => at !== index))}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        ))}
      {power && choices.length > 0 && (
        <button
          type="button"
          className="quiet"
          onClick={() =>
            setAlso([...also, { buildingId: power.buildingId, fuelItemId: power.fuelItemId, generators: 1 }])
          }
        >
          <Plus size={14} aria-hidden="true" /> Also build a set number of another generator
        </button>
      )}
      {power && (
        <p className="card-note">
          {also.length
            ? 'The ones you set are built as they are, and the generator above makes up what is left. The grid shares the load, so every generator runs at the same share of what it can make.'
            : 'Mix in a few of another, such as nuclear plants beside coal, and this one makes up the rest.'}
        </p>
      )}
    </div>
  );
}
