import type { PlanDraft } from './game-data';

const parts = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const power = [0.25, 0.5, 0.75, 1, 2, 5];

export function GameModeFields({
  mode,
  onChange,
}: {
  mode: PlanDraft['gameMode'];
  onChange: (mode: PlanDraft['gameMode']) => void;
}) {
  return (
    <fieldset className="game-mode">
      <legend>Game mode</legend>
      <label>
        Recipe part cost
        <select
          value={mode.partsCost}
          onChange={(event) => onChange({ ...mode, partsCost: Number(event.target.value) })}
        >
          {parts.map((value) => (
            <option key={value} value={value}>
              {value}×
            </option>
          ))}
        </select>
      </label>
      <label>
        Power use
        <select value={mode.power} onChange={(event) => onChange({ ...mode, power: Number(event.target.value) })}>
          {power.map((value) => (
            <option key={value} value={value}>
              {value}×
            </option>
          ))}
        </select>
      </label>
      <p className="card-note">
        As set when the world was made. Part cost scales what recipes take, not what they make; packaging is not scaled.
        Power use scales what buildings draw, not what generators make.
      </p>
    </fieldset>
  );
}
