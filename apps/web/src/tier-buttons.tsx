import { useId } from 'react';
import { number } from './format';
import { purities, type Purity, type Tier } from './logistics';

type Option = { value: string; name: string; full: string; note?: string; locked?: boolean; wide?: boolean };

const shortName = (name: string) => /Mk\.\s?\d+$/.exec(name)?.[0] ?? name;
const purityName = (purity: Purity) => purity[0].toUpperCase() + purity.slice(1);

function OptionButtons({
  name,
  value,
  options,
  compact,
  onChange,
}: {
  name: string;
  value: string;
  options: readonly Option[];
  compact?: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="option-buttons" role="radiogroup" aria-label={name} data-compact={compact || undefined}>
      {options.map((option) => (
        <label key={option.value} data-wide={option.wide || undefined} title={option.full}>
          <input
            className="visually-hidden"
            type="radio"
            name={id}
            aria-label={option.full}
            checked={option.value === value}
            disabled={option.locked}
            onChange={() => onChange(option.value)}
          />
          <b>{option.name}</b>
          {!compact && option.note && <small>{option.note}</small>}
        </label>
      ))}
    </div>
  );
}

export function TierButtons({
  name,
  value,
  tiers,
  unit,
  inherited,
  unlocked,
  label,
  onChange,
}: {
  name: string;
  value: string | null | undefined;
  tiers: readonly Tier[];
  unit: string;
  inherited?: string;
  unlocked: (id: string) => boolean;
  label: (id: string) => string;
  onChange: (id: string | null) => void;
}) {
  const best = tiers.filter(({ buildingId }) => unlocked(buildingId)).at(-1);
  const automatic: Option = inherited
    ? { value: '', name: 'Same', full: `Same (${inherited})` }
    : {
        value: '',
        name: 'Best unlocked',
        full: 'Best unlocked',
        note: best ? `Now ${shortName(label(best.buildingId))}` : 'None yet',
        wide: tiers.length % 3 === 0,
      };
  return (
    <OptionButtons
      name={name}
      compact={Boolean(inherited)}
      value={tiers.some(({ buildingId }) => buildingId === value) ? value! : ''}
      options={[
        automatic,
        ...tiers.map(({ buildingId, perMinute }): Option => {
          const locked = !unlocked(buildingId) && buildingId !== value;
          const pace = `${number(perMinute)} ${unit}`;
          return {
            value: buildingId,
            name: shortName(label(buildingId)),
            full: `${label(buildingId)}, ${pace}${locked ? ', not unlocked' : ''}`,
            note: locked ? 'Locked' : pace,
            locked,
          };
        }),
      ]}
      onChange={(id) => onChange(id || null)}
    />
  );
}

export function PurityButtons({
  name,
  value,
  inherited,
  onChange,
}: {
  name: string;
  value: Purity | undefined;
  inherited?: Purity;
  onChange: (purity: Purity | undefined) => void;
}) {
  return (
    <OptionButtons
      name={name}
      compact={Boolean(inherited)}
      value={value ?? (inherited ? '' : 'normal')}
      options={[
        ...(inherited ? [{ value: '', name: 'Same', full: `Same (${inherited})` }] : []),
        ...purities.map((purity) => ({ value: purity, name: purityName(purity), full: purityName(purity) })),
      ]}
      onChange={(chosen) => onChange(purities.find((purity) => purity === chosen))}
    />
  );
}
