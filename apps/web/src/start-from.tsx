import { useState } from 'react';
import type { MaxRate } from '../../../packages/solver/src/max-rate';
import { newRow, type RateRow } from './game-data';
import { ItemPicker, type Choice, type Describe } from './item-picker';
import { RateList } from './rate-list';

export function StartFrom({
  resources,
  made,
  unitOf,
  label,
  describe,
  onMake,
}: {
  resources: readonly Choice[];
  made: readonly Choice[];
  unitOf: (itemId: string) => string;
  label: (id: string) => string;
  describe?: Describe;
  onMake: (stock: readonly RateRow[], itemId: string) => Promise<MaxRate>;
}) {
  const [stock, setStock] = useState<readonly RateRow[]>(() => [newRow('', '480')]);
  const [itemId, setItemId] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const filled = stock.filter((row) => row.itemId);
  const valid =
    filled.length > 0 &&
    filled.every(({ rate }) => rate.trim() !== '' && Number(rate) >= 0) &&
    new Set(filled.map((row) => row.itemId)).size === filled.length;
  async function make() {
    setWorking(true);
    setAnswer(null);
    const result = await onMake(filled, itemId).catch((error: unknown): MaxRate => ({
      status: 'failed',
      message: String(error),
    }));
    setWorking(false);
    setAnswer(
      {
        found: null,
        unlimited: `${label(itemId)} does not need any of these, so nothing limits it.`,
        none: `${label(itemId)} cannot be made from this.`,
        blocked: 'This cannot be worked out with the other targets.',
        failed: 'The highest rate could not be worked out.',
      }[result.status],
    );
  }
  return (
    <details>
      <summary>Start from what you have</summary>
      <div className="phase-controls">
        <RateList
          noun="Resource"
          choices={resources}
          rows={stock}
          problems={new Map()}
          unitOf={unitOf}
          describe={describe}
          onChange={setStock}
        />
        <div className="picker-field">
          <span>Make as much as possible of</span>
          <ItemPicker
            label="Make as much as possible of"
            value={itemId}
            choices={made}
            describe={describe}
            onChange={setItemId}
          />
        </div>
        <p className="hint">Resources you leave out are not limited.</p>
        <button disabled={!valid || !itemId || working} onClick={() => void make()}>
          {working ? 'Working it out' : 'Plan the most I can make'}
        </button>
        {answer && (
          <p className="hint" role="status">
            {answer}
          </p>
        )}
      </div>
    </details>
  );
}
