import type { MachineSettings } from '../../../packages/solver/src/schedule-machines.ts';
import { SLOOP_PICKS, type SpeedChoice, type SpeedWay } from './advice';
import { amount } from './format';
import { useShowMore } from './show-more';

const names = {
  plain: 'More machines',
  overclocked: 'Overclocked',
  amplified: 'Somersloops',
  underslooped: 'Somersloops at 50%',
} as const;
const why = {
  resources: `Somersloops, on the ${SLOOP_PICKS} recipes where each one saves the most raw resources.`,
  power: 'More machines at 100% use the least power.',
  machines: 'Overclocking needs the fewest machines.',
} as const;

export function SpeedChoices({
  choices,
  priority,
  label,
  onUse,
}: {
  choices: readonly SpeedChoice[];
  priority: 'resources' | 'power' | 'machines';
  label: (id: string) => string;
  onUse: (recipeId: string, settings: MachineSettings) => void;
}) {
  const ordered = [...choices].sort(
    (a, b) => Number(b.suggest !== null) - Number(a.suggest !== null) || b.now.machines - a.now.machines,
  );
  const { shown, more } = useShowMore(ordered, 6);
  if (choices.length === 0) return null;
  const mw = (way: SpeedWay) => (way.mw === null ? '' : ` · ${amount(way.mw)} MW`);
  const machines = (count: number) => `${count} ${count === 1 ? 'machine' : 'machines'}`;
  return (
    <section className="speed-choices" aria-labelledby="speed-choices-heading">
      <h3 id="speed-choices-heading">More machines, overclocking or Somersloops?</h3>
      <p className="card-note">
        For the same output: more machines at 100% use the least power. Overclocking to 250% needs 40% of the machines
        for about a third more power. Somersloops double what each machine makes from the same inputs, so everything
        upstream needs half as much, for twice the power. At 50% clock, the same machines with full slots make what they
        did from half the inputs, for 1.6 times the power and no shards. Suggested for this plan’s priority:{' '}
        {why[priority]}
      </p>
      <div className="table-scroll" role="region" aria-label="Ways to run each recipe" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">Recipe</th>
              <th scope="col">Now</th>
              {(Object.keys(names) as (keyof typeof names)[]).map((key) => (
                <th key={key} scope="col">
                  {names[key]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((choice) => (
              <tr key={choice.recipeId}>
                <th scope="row">{label(choice.recipeId)}</th>
                <td>
                  {machines(choice.now.machines)}
                  {mw(choice.now)}
                </td>
                {(Object.keys(names) as (keyof typeof names)[]).map((key) => {
                  const way = choice[key];
                  if (!way)
                    return (
                      <td key={key} className="muted">
                        Not available
                      </td>
                    );
                  const current =
                    way.machines === choice.now.machines &&
                    way.shards === choice.now.shards &&
                    way.somersloops === choice.now.somersloops;
                  return (
                    <td key={key} data-suggested={choice.suggest === key}>
                      {machines(way.machines)}
                      {mw(way)}
                      {key === 'overclocked' && (
                        <small>
                          {way.shards} Power {way.shards === 1 ? 'Shard' : 'Shards'}
                        </small>
                      )}
                      {(key === 'amplified' || key === 'underslooped') && (
                        <small>
                          {way.somersloops} {way.somersloops === 1 ? 'Somersloop' : 'Somersloops'}
                          {way.raw < choice.now.raw * 0.999 &&
                            ` · saves about ${amount(choice.now.raw - way.raw)} raw resources/min`}
                        </small>
                      )}
                      {choice.suggest === key && <small className="suggested">Suggested</small>}
                      {!current && (
                        <button
                          type="button"
                          className="quiet"
                          aria-label={`Use ${names[key].toLowerCase()} for ${label(choice.recipeId)}`}
                          onClick={() => onUse(choice.recipeId, way.settings)}
                        >
                          Use
                        </button>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more('recipes')}
    </section>
  );
}
