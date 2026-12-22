import { Gauge, Gem, X } from 'lucide-react';
import { useShowMore } from './show-more';
import type { MachineSettings } from '../../../packages/solver/src/schedule-machines.ts';
import { allowedBoosts, plannableRecipes, type Loaded, type PlanDraft } from './game-data.ts';
import { number } from './format.ts';
import { settingsFor, shardsFor, type Speed } from './speed.ts';

const percent = (ratio: number) => `${number(ratio * 100)}%`;

export function ClockInput({
  label,
  value,
  inherited,
  max,
  onChange,
}: {
  label: string;
  value: number | undefined;
  inherited: number;
  max: number;
  onChange: (ratio: number | undefined) => void;
}) {
  return (
    <span className="clock-input">
      <input
        type="number"
        aria-label={label}
        min="1"
        max={max * 100}
        step="any"
        inputMode="decimal"
        list="clock-steps"
        placeholder={number(inherited * 100)}
        value={value === undefined ? '' : Number((value * 100).toFixed(4))}
        onChange={(event) => {
          const typed = event.target.valueAsNumber;
          onChange(
            event.target.value === '' || !Number.isFinite(typed)
              ? undefined
              : Math.min(max, Math.max(0.01, typed / 100)),
          );
        }}
      />
      <span className="unit">%</span>
    </span>
  );
}

export function ClockSteps() {
  return (
    <datalist id="clock-steps">
      {[50, 100, 150, 200, 250].map((step) => (
        <option key={step} value={step} />
      ))}
    </datalist>
  );
}

export function SpeedPanel({
  loaded,
  draft,
  used,
  label,
  onChange,
}: {
  loaded: Loaded;
  draft: PlanDraft;
  used: ReadonlySet<string>;
  label: (id: string) => string;
  onChange: (part: Partial<PlanDraft>) => void;
}) {
  const allowed = allowedBoosts(loaded, draft.completed);
  const canOverclock = !allowed || allowed.has('overclock');
  const canSloop = !allowed || allowed.has('amplification');
  const { speed } = draft;
  const setSpeed = (next: Speed) => onChange({ speed: next });
  const setType = (buildingId: string, part: MachineSettings) => {
    const merged = { ...speed.buildings[buildingId], ...part };
    const clean = Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== undefined));
    const buildings = { ...speed.buildings };
    if (Object.keys(clean).length) buildings[buildingId] = clean;
    else delete buildings[buildingId];
    setSpeed({ ...speed, buildings });
  };
  const types = [
    ...new Map(
      plannableRecipes(loaded)
        .filter(({ recipeId }) => draft.recipeIds.has(recipeId))
        .filter(({ clock, amplification }) => clock.kind === 'adjustable' || amplification.kind === 'output')
        .map((operation) => [operation.buildingId, operation]),
    ).values(),
  ].sort(
    (a, b) =>
      Number(used.has(b.buildingId)) - Number(used.has(a.buildingId)) ||
      label(a.buildingId).localeCompare(label(b.buildingId)),
  );
  const inPlan = types.filter(({ buildingId }) => used.has(buildingId)).length;
  const { shown: shownTypes, more: moreTypes } = useShowMore(types, Math.max(inPlan, 4));
  const own = Object.entries(draft.machines).filter(
    ([, settings]) => settings.maxClockRatio !== undefined || settings.somersloops !== undefined,
  );

  return (
    <div className="speed">
      <ClockSteps />
      <ul className="speed-kinds">
        <li>
          <Gauge size={15} aria-hidden="true" />
          <span>
            <b>Overclocking</b> runs a machine faster with Power Shards, one for each 50% above 100%, up to 250%. Inputs
            rise with output, and power rises faster than speed.
          </span>
        </li>
        <li>
          <Gem size={15} aria-hidden="true" />
          <span>
            <b>Somersloops</b> add output from the same inputs, up to double when every slot is full, for up to 4 times
            the power.
          </span>
        </li>
      </ul>
      {(!canOverclock || !canSloop) && (
        <p className="card-note">
          {!canOverclock &&
            'Clocks are not unlocked in your progress: the Overclock Production research in the MAM unlocks both under- and overclocking. Until then machines run at 100% and stand idle when they have too little to do. '}
          {!canSloop && 'Somersloop slots are not unlocked yet, so they are left empty.'}
        </p>
      )}

      <h3>Every machine</h3>
      <div className="speed-row">
        <span>Highest clock</span>
        <ClockInput
          label="Highest clock for every machine"
          value={speed.all.maxClockRatio}
          inherited={1}
          max={2.5}
          onChange={(maxClockRatio) => setSpeed({ ...speed, all: { ...speed.all, maxClockRatio } })}
        />
      </div>
      <label className="speed-check">
        <input
          type="checkbox"
          checked={speed.all.fillSomersloops ?? false}
          disabled={!canSloop}
          onChange={(event) =>
            setSpeed({ ...speed, all: { ...speed.all, fillSomersloops: event.target.checked || undefined } })
          }
        />
        Fill every Somersloop slot
      </label>

      <h3>By machine type</h3>
      <p className="card-note">Leave a field empty to use the setting above. Types in this plan come first.</p>
      <table className="speed-table">
        <thead>
          <tr>
            <th scope="col">Machine</th>
            <th scope="col">Clock</th>
            <th scope="col">Somersloops</th>
          </tr>
        </thead>
        <tbody>
          {shownTypes.map((operation) => {
            const { buildingId, clock, amplification } = operation;
            const type = speed.buildings[buildingId] ?? {};
            const broad = settingsFor(operation, { ...speed, buildings: {} }, undefined, allowed);
            const effective = settingsFor(operation, speed, undefined, allowed);
            const shards = shardsFor(operation, effective.maxClockRatio ?? 1);
            return (
              <tr key={buildingId} data-used={used.has(buildingId) || undefined}>
                <th scope="row">
                  {label(buildingId)}
                  {shards > 0 && (
                    <small>
                      {shards} {shards === 1 ? 'shard' : 'shards'} each
                    </small>
                  )}
                </th>
                <td>
                  {clock.kind === 'adjustable' ? (
                    <ClockInput
                      label={`${label(buildingId)} clock`}
                      value={type.maxClockRatio}
                      inherited={broad.maxClockRatio ?? 1}
                      max={canOverclock ? clock.ratio.max : clock.withoutShardsMax}
                      onChange={(maxClockRatio) => setType(buildingId, { maxClockRatio })}
                    />
                  ) : (
                    <span className="unit">Fixed</span>
                  )}
                </td>
                <td>
                  {amplification.kind === 'output' ? (
                    <select
                      aria-label={`${label(buildingId)} Somersloops`}
                      disabled={!canSloop}
                      value={type.somersloops ?? ''}
                      onChange={(event) =>
                        setType(buildingId, {
                          somersloops: event.target.value === '' ? undefined : Number(event.target.value),
                        })
                      }
                    >
                      <option value="">Same ({broad.somersloops ?? 0})</option>
                      {Array.from({ length: amplification.slots + 1 }, (_, count) => (
                        <option key={count} value={count}>
                          {count}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="unit">None</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {moreTypes('machine types')}

      <h3>By recipe</h3>
      {own.length === 0 ? (
        <p className="card-note">Select a machine in the graph or build list to set one recipe on its own.</p>
      ) : (
        <ul className="speed-own">
          {own.map(([recipeId, settings]) => (
            <li key={recipeId}>
              <span>{label(recipeId)}</span>
              <span className="unit">
                {[
                  settings.maxClockRatio !== undefined && percent(settings.maxClockRatio),
                  settings.somersloops !== undefined && `${settings.somersloops} Somersloops`,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </span>
              <button
                type="button"
                className="quiet"
                aria-label={`Clear ${label(recipeId)} settings`}
                onClick={() =>
                  onChange({
                    machines: Object.fromEntries(Object.entries(draft.machines).filter(([id]) => id !== recipeId)),
                  })
                }
              >
                <X size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <h3>When a recipe needs part of a machine</h3>
      <select
        aria-label="Machine clocks"
        value={draft.clocks}
        onChange={(event) => onChange({ clocks: event.target.value as PlanDraft['clocks'] })}
      >
        <option value="final">Full speed, last machine slower</option>
        <option value="equal">Same clock on every machine</option>
      </select>
      <p className="card-note">
        {draft.clocks === 'final'
          ? 'Only one machine per recipe needs its clock set.'
          : 'Uses the least power, but every machine needs its clock set.'}
      </p>
    </div>
  );
}
