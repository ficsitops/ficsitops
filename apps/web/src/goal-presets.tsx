import { useMemo, useState } from 'react';
import type { Loaded, RateRow } from './game-data';
import { goalTargets } from './goal-rates';
import { COST_NAMES, gameGoals, goalBill, type Goal, type GoalKind } from './game-goals';

const kinds: Record<GoalKind, string> = { milestone: 'Milestone', research: 'Research', building: 'Building' };

export function GoalPresets({
  loaded,
  producible,
  label,
  onApply,
}: {
  loaded: Loaded;
  producible: ReadonlySet<string>;
  label: (id: string) => string;
  onApply: (targets: readonly RateRow[]) => void;
}) {
  const goals = useMemo(() => gameGoals(loaded), [loaded]);
  const available = (Object.keys(kinds) as GoalKind[]).filter((kind) => goals.some((goal) => goal.kind === kind));
  const [chosenKind, setKind] = useState<GoalKind>('milestone');
  const [chosenId, setId] = useState('');
  const [copies, setCopies] = useState('1');
  const [hours, setHours] = useState('2');
  if (!available.length) return null;
  const kind = available.includes(chosenKind) ? chosenKind : available[0];
  const name = (goal: Goal) =>
    goal.whole ? `All of Tier ${goal.tier}` : goal.tier ? `Tier ${goal.tier} · ${label(goal.id)}` : label(goal.id);
  const list = goals
    .filter((goal) => goal.kind === kind)
    .sort(
      (a, b) =>
        (a.tier ?? 0) - (b.tier ?? 0) ||
        Number(b.whole) - Number(a.whole) ||
        label(a.id).localeCompare(label(b.id), 'en', { numeric: true }),
    );
  const goal = list.find(({ id }) => id === chosenId) ?? list[0];
  const count = kind === 'building' ? Number(copies) : 1;
  const countValid = Number.isInteger(count) && count >= 1 && count <= 10000;
  const minutes = Number(hours) * 60;
  const { make, bring } = goalBill(goal, countValid ? count : 1, producible);
  const valid = countValid && make.length > 0 && Number.isFinite(minutes) && minutes >= 15 && minutes <= 60 * 1000;
  return (
    <details>
      <summary>Milestones, research and buildings</summary>
      <div className="phase-controls">
        <label>
          Goal type
          <select
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as GoalKind);
              setId('');
            }}
          >
            {available.map((value) => (
              <option key={value} value={value}>
                {kinds[value]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Goal
          <select value={goal.id} onChange={(event) => setId(event.target.value)}>
            {list.map((option) => (
              <option key={option.id} value={option.id}>
                {name(option)}
              </option>
            ))}
          </select>
        </label>
        {kind === 'building' && (
          <label>
            How many
            <input
              type="number"
              min="1"
              max="10000"
              step="1"
              value={copies}
              onChange={(event) => setCopies(event.target.value)}
            />
          </label>
        )}
        <label>
          Hours to make the parts
          <input
            type="number"
            min="0.25"
            max="1000"
            step="any"
            value={hours}
            onChange={(event) => setHours(event.target.value)}
          />
        </label>
        <ul>
          {make.map((row) => (
            <li key={row.itemId}>
              {row.count.toLocaleString()} × {label(row.itemId)}
            </li>
          ))}
        </ul>
        {bring.length > 0 && (
          <p className="hint">
            Bring these yourself:{' '}
            {bring
              .map((row) => `${row.count.toLocaleString()} × ${COST_NAMES[row.itemId] ?? label(row.itemId)}`)
              .join(', ')}
            .
          </p>
        )}
        {goal.missing > 0 && (
          <p className="hint">This dataset is missing {goal.missing} of the costs, so the list is not complete.</p>
        )}
        <p className="hint">
          Rates are rounded to simple numbers, so the parts may take a little more or less time. Each target says how
          long.
        </p>
        <button
          disabled={!valid}
          onClick={() =>
            onApply(
              goalTargets(
                kind === 'building' ? `${count.toLocaleString()} × ${label(goal.id)}` : name(goal),
                make,
                minutes,
              ),
            )
          }
        >
          Replace targets with goal rates
        </button>
      </div>
    </details>
  );
}
