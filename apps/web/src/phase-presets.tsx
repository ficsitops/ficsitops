import { useState } from 'react';
import { Box, Layers, Rocket, Satellite, Warehouse, type LucideIcon } from 'lucide-react';
import type { RateRow } from './game-data';
import { goalTargets } from './goal-rates';

const phases: readonly { name: string; icon: LucideIcon; deliveries: readonly (readonly [number, number])[] }[] = [
  { name: 'Distribution Platform', icon: Layers, deliveries: [[1, 50]] },
  {
    name: 'Construction Dock',
    icon: Warehouse,
    deliveries: [
      [1, 1000],
      [2, 1000],
      [3, 100],
    ],
  },
  {
    name: 'Main Body',
    icon: Box,
    deliveries: [
      [2, 2500],
      [4, 500],
      [5, 100],
    ],
  },
  {
    name: 'Propulsion',
    icon: Rocket,
    deliveries: [
      [7, 500],
      [6, 500],
      [8, 250],
      [9, 100],
    ],
  },
  {
    name: 'Assembly',
    icon: Satellite,
    deliveries: [
      [9, 1000],
      [10, 1000],
      [12, 256],
      [11, 200],
    ],
  },
];

const partId = (part: number) => `Desc_SpaceElevatorPart_${part}_C`;

export function PhasePresets({
  version,
  producible,
  label,
  onApply,
}: {
  version: string;
  producible: ReadonlySet<string>;
  label: (itemId: string) => string;
  onApply: (targets: readonly RateRow[]) => void;
}) {
  const [phase, setPhase] = useState<number | null>(null);
  const [hours, setHours] = useState('8');
  const [multiplier, setMultiplier] = useState(1);
  if (version !== '1.2.5.3' || !producible.has(partId(1))) return null;
  const duration = Number(hours) * 60;
  const selected = phase === null ? null : phases[phase];
  const bill = (selected?.deliveries ?? []).map(([part, count]) => ({
    itemId: partId(part),
    count: Math.max(1, Math.round(count * multiplier)),
  }));
  const supported = bill.every(({ itemId }) => producible.has(itemId));
  const valid = supported && Number.isFinite(duration) && duration >= 15 && duration <= 60 * 1000;
  return (
    <section className="phase-presets" aria-labelledby="phase-heading">
      <h3 id="phase-heading" className="or-start">
        Or plan a Space Elevator phase
      </h3>
      <div className="phase-cards">
        {phases.map(({ name, icon: Icon, deliveries }, index) => (
          <button
            key={name}
            className="phase-card"
            aria-pressed={phase === index}
            onClick={() => setPhase(phase === index ? null : index)}
          >
            <Icon size={22} aria-hidden="true" />
            <small>Phase {index + 1}</small>
            <strong>{name}</strong>
            <span className="visually-hidden">
              , {deliveries.length} {deliveries.length === 1 ? 'part' : 'parts'}
            </span>
          </button>
        ))}
      </div>
      {selected && (
        <div className="phase-controls">
          <label>
            Delivery cost
            <select value={multiplier} onChange={(event) => setMultiplier(Number(event.target.value))}>
              {[0.25, 0.5, 0.75, 1, 2, 5, 10, 25, 50, 100].map((value) => (
                <option key={value} value={value}>
                  {value}×
                </option>
              ))}
            </select>
          </label>
          <label>
            Production window in hours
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
            {bill.map(({ itemId, count }) => (
              <li key={itemId}>
                {count.toLocaleString()} × {label(itemId)}
              </li>
            ))}
          </ul>
          {!supported && <p className="hint">Some delivery parts are missing from this dataset.</p>}
          <p className="hint">
            Rates are rounded to simple numbers, so the parts may take a little more or less time. Each target says how
            long.
          </p>
          <button
            disabled={!valid}
            onClick={() => onApply(goalTargets(`Phase ${phase! + 1} · ${selected.name}`, bill, duration))}
          >
            Replace targets with phase rates
          </button>
        </div>
      )}
    </section>
  );
}
