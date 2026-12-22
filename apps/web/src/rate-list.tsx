import { Plus, X } from 'lucide-react';
import { newRow, type RateRow } from './game-data';
import { ItemPicker, type Choice, type Describe } from './item-picker';

export function RateList({
  noun,
  choices,
  rows,
  problems,
  unitOf,
  describe,
  onChange,
}: {
  noun: string;
  choices: readonly Choice[];
  rows: readonly RateRow[];
  problems: ReadonlyMap<number, string>;
  unitOf: (itemId: string) => string;
  describe?: Describe;
  onChange: (rows: readonly RateRow[]) => void;
}) {
  const change = (key: number, part: Partial<RateRow>) =>
    onChange(rows.map((row) => (row.key === key ? { key, itemId: row.itemId, rate: row.rate, ...part } : row)));
  return (
    <div className="rate-list">
      {rows.map(({ key, itemId, rate, why }, index) => {
        const name = `${noun} ${index + 1}`;
        const problem = problems.get(key);
        return (
          <div className="rate-row" key={key} role="group" aria-label={name}>
            <ItemPicker
              label={`${name} item`}
              value={itemId}
              choices={choices}
              describe={describe}
              onChange={(id) => change(key, { itemId: id })}
            />
            <input
              aria-label={`${name} rate per minute`}
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              value={rate}
              aria-invalid={problem ? true : undefined}
              aria-describedby={
                [problem && `problem-${key}`, why && `why-${key}`].filter(Boolean).join(' ') || undefined
              }
              onChange={(event) => change(key, { rate: event.target.value })}
            />
            <span className="unit">{itemId ? unitOf(itemId) : '/min'}</span>
            <button
              className="quiet"
              aria-label={`Remove ${name}`}
              onClick={() => onChange(rows.filter((row) => row.key !== key))}
            >
              <X size={15} aria-hidden="true" />
            </button>
            {problem && (
              <p className="problem" id={`problem-${key}`}>
                {problem}
              </p>
            )}
            {why && (
              <p className="why" id={`why-${key}`}>
                {why}
              </p>
            )}
          </div>
        );
      })}
      <button className="add" onClick={() => onChange([...rows, newRow('', '10')])}>
        <Plus size={15} aria-hidden="true" />
        Add {noun.toLowerCase()}
      </button>
    </div>
  );
}
