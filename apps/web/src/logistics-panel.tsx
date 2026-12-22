import type { Loaded, PlanDraft } from './game-data';
import { GameImage } from './game-image';
import {
  extractionSetting,
  minerTiers,
  transportTiers,
  unlockState,
  withResource,
  withSetting,
  type ExtractionSetting,
  type Logistics,
} from './logistics';
import { useShowMore } from './show-more';
import { ClockInput } from './speed-panel';
import { PurityButtons, TierButtons } from './tier-buttons';

const MAX_CLOCK = 2.5;

export function LogisticsPanel({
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
  onChange: (logistics: Logistics) => void;
}) {
  const { logistics } = draft;
  const { unlocked, overclock } = unlockState(loaded, draft.completed);
  const maxClock = overclock ? MAX_CLOCK : 1;
  const setAll = (part: ExtractionSetting) => onChange({ ...logistics, all: withSetting(logistics.all, part) });
  const resources = [...new Set(loaded.extractionSources.map(({ itemId }) => itemId))]
    .map((itemId) => {
      const sources = loaded.extractionSources.filter((source) => source.itemId === itemId);
      return {
        itemId,
        miners: minerTiers(loaded, itemId),
        hasPurity: sources.some(({ placement, purityMultiplier }) => placement === 'node' && purityMultiplier),
      };
    })
    .sort(
      (a, b) =>
        Number(used.has(b.itemId)) - Number(used.has(a.itemId)) || label(a.itemId).localeCompare(label(b.itemId)),
    );
  const { shown, more } = useShowMore(resources, Math.max(used.size, 4));

  return (
    <div className="speed logistics">
      <h3>Belts and pipes</h3>
      {(
        [
          ['belt', 'Fastest belt', '/min'],
          ['pipe', 'Fastest pipe', 'm³/min'],
        ] as const
      ).map(([kind, name, unit]) => (
        <div key={kind} className="tier-row">
          <span>{name}</span>
          <TierButtons
            name={name}
            value={logistics[kind]}
            tiers={transportTiers(loaded, kind)}
            unit={unit}
            unlocked={unlocked}
            label={label}
            onChange={(id) => onChange({ ...logistics, [kind]: id })}
          />
        </div>
      ))}
      <label className="speed-check">
        <input
          type="checkbox"
          checked={logistics.sameTier}
          onChange={(event) => onChange({ ...logistics, sameTier: event.target.checked })}
        />
        Use that tier for every line
      </label>
      <p className="card-note">
        {logistics.sameTier
          ? 'Every line is built at the fastest tier, and splits when it needs more.'
          : 'Each line gets the slowest tier that carries it, and splits when the fastest cannot.'}
      </p>

      <h3>Every miner and extractor</h3>
      <div className="tier-row">
        <span>Fastest miner</span>
        <TierButtons
          name="Fastest miner"
          value={logistics.all.miner}
          tiers={minerTiers(loaded)}
          unit="/min"
          unlocked={unlocked}
          label={label}
          onChange={(id) => setAll({ miner: id ?? undefined })}
        />
      </div>
      <div className="tier-row">
        <span>Node purity</span>
        <PurityButtons
          name="Node purity"
          value={logistics.all.purity}
          onChange={(purity) => setAll({ purity: purity === 'normal' ? undefined : purity })}
        />
      </div>
      <div className="speed-row">
        <span>Clock</span>
        <ClockInput
          label="Clock for every extractor"
          value={logistics.all.clock}
          inherited={1}
          max={maxClock}
          onChange={(clock) => setAll({ clock })}
        />
      </div>
      <p className="card-note">
        These set how many extractors each resource needs, shown in the Resources view. With the clock empty, they are
        counted at 100%, and node caps use the highest clock you have unlocked.
        {!overclock && ' Clocks are not unlocked in your progress yet.'}
      </p>

      <h3>By resource</h3>
      <p className="card-note">Leave a field on Same to use the setting above. Resources in this plan come first.</p>
      <table className="speed-table">
        <thead>
          <tr>
            <th scope="col">Resource</th>
            <th scope="col">Miner</th>
            <th scope="col">Purity</th>
            <th scope="col">Clock</th>
          </tr>
        </thead>
        <tbody>
          {shown.map(({ itemId, miners, hasPurity }) => {
            const own = logistics.resources[itemId] ?? {};
            const broad = extractionSetting({ ...logistics, resources: {} }, itemId);
            const set = (part: ExtractionSetting) => onChange(withResource(logistics, itemId, part));
            return (
              <tr key={itemId} data-used={used.has(itemId) || undefined}>
                <th scope="row">
                  <span className="pictured">
                    <GameImage id={itemId} size={22} />
                    {label(itemId)}
                  </span>
                </th>
                {miners.length > 1 && (
                  <td className="wide-cell">
                    <TierButtons
                      name={`${label(itemId)} miner`}
                      value={own.miner}
                      tiers={miners}
                      unit="/min"
                      inherited={broad.miner ? label(broad.miner) : 'best unlocked'}
                      unlocked={unlocked}
                      label={label}
                      onChange={(id) => set({ miner: id ?? undefined })}
                    />
                  </td>
                )}
                <td className={hasPurity ? 'wide-cell' : undefined}>
                  {hasPurity ? (
                    <PurityButtons
                      name={`${label(itemId)} purity`}
                      value={own.purity}
                      inherited={broad.purity ?? 'normal'}
                      onChange={(purity) => set({ purity })}
                    />
                  ) : (
                    <span className="unit">No purity to set</span>
                  )}
                </td>
                <td>
                  <ClockInput
                    label={`${label(itemId)} clock`}
                    value={own.clock}
                    inherited={broad.clock ?? 1}
                    max={maxClock}
                    onChange={(clock) => set({ clock })}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {more('resources')}
    </div>
  );
}
