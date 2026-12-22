import { useState } from 'react';
import type { Operation } from '../../../packages/solver/src/load-dataset';
import {
  scheduleMachines,
  type ClockMode,
  type MachineRow,
  type MachineSettings,
} from '../../../packages/solver/src/schedule-machines';
import { megawatts, number } from './format';

export function ClockSimulator({
  operation,
  row,
  cyclesPerMinute,
  settings,
  mode,
  onUse,
}: {
  operation: Operation;
  row: MachineRow;
  cyclesPerMinute: number;
  settings: MachineSettings;
  mode: ClockMode;
  onUse: (ratio: number) => void;
}) {
  const { clock } = operation;
  const [percent, setPercent] = useState(clock.kind === 'adjustable' ? Math.round(clock.ratio.max * 100) : 100);
  if (clock.kind !== 'adjustable') return null;
  const ratio = percent / 100;
  const result = scheduleMachines(operation, cyclesPerMinute, { ...settings, maxClockRatio: ratio }, mode);
  if (!result.ok) return null;
  const tried = result.row;
  return (
    <details className="clock-simulator">
      <summary>Try another clock</summary>
      <div className="clock-choice">
        <span>Highest clock</span>
        <output>{number(percent)}%</output>
        <input
          type="range"
          aria-label="Highest clock to try"
          min={Math.ceil(clock.ratio.min * 100)}
          max={Math.floor(clock.ratio.max * 100)}
          value={percent}
          onChange={(event) => setPercent(event.target.valueAsNumber)}
        />
      </div>
      <table>
        <thead>
          <tr>
            <td />
            <th scope="col">Now</th>
            <th scope="col">At {number(percent)}%</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Machines</th>
            <td>{number(row.machines)}</td>
            <td>{number(tried.machines)}</td>
          </tr>
          <tr>
            <th scope="row">Power</th>
            <td>{megawatts(row.power)}</td>
            <td>{megawatts(tried.power)}</td>
          </tr>
          <tr>
            <th scope="row">Shards</th>
            <td>{number(row.shards)}</td>
            <td>{number(tried.shards)}</td>
          </tr>
        </tbody>
      </table>
      <button
        className="quiet"
        disabled={ratio === (settings.maxClockRatio ?? clock.withoutShardsMax)}
        onClick={() => onUse(ratio)}
      >
        Use this clock
      </button>
    </details>
  );
}
