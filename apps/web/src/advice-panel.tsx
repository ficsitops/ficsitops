import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useShowMore } from './show-more';
import type { FactoryRequest, FactoryResult } from '../../../packages/solver/src/plan-factory';
import {
  alternatesToTry,
  better,
  extraResources,
  recipesToAmplify,
  shardChoices,
  usageOf,
  withAlternate,
  withSomersloops,
  type Option,
  type Plan,
  type Usage,
} from './advice';
import { number } from './format';
import type { Have, Loaded } from './game-data';

type Results = { alternates: Option[]; somersloops: Option[] };

export function AdvicePanel({
  loaded,
  request,
  plan,
  unlocked,
  have,
  label,
  ask,
  onUseRecipe,
  onSomersloops,
  onClock,
  onHave,
  children,
}: {
  loaded: Loaded;
  request: FactoryRequest;
  plan: Plan;
  have: Have;
  onHave: (have: Have) => void;
  unlocked: ReadonlySet<string> | null;
  label: (id: string) => string;
  ask: (request: FactoryRequest) => Promise<FactoryResult>;
  onUseRecipe: (recipeId: string) => void;
  onSomersloops: (recipeId: string, count: number) => void;
  onClock: (recipeId: string, ratio: number) => void;
  children?: ReactNode;
}) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [results, setResults] = useState<Results | null>(null);
  const [problem, setProblem] = useState(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const now = usageOf(plan, request);
  const priority = request.priority ?? 'resources';
  const slotsOf = new Map(recipesToAmplify(loaded, request, plan).map(({ recipeId, slots }) => [recipeId, slots]));
  const shards = shardChoices(loaded, request, plan).slice(0, 8);

  async function compare() {
    const tries = [
      ...alternatesToTry(loaded, request, plan).map((recipeId) => ({
        kind: 'alternates' as const,
        recipeId,
        request: withAlternate(request, recipeId),
      })),
      ...[...slotsOf].map(([recipeId, slots]) => ({
        kind: 'somersloops' as const,
        recipeId,
        request: withSomersloops(request, recipeId, slots),
      })),
    ];
    const found: Results = { alternates: [], somersloops: [] };
    setProblem(false);
    try {
      for (const [done, { kind, recipeId, request: changed }] of tries.entries()) {
        if (!active.current) return;
        setProgress({ done, total: tries.length });
        const result = await ask(changed);
        if (result.status === 'optimal') {
          found[kind].push({
            recipeId,
            usage: usageOf(result, changed),
            somersloops: result.totals.somersloops - plan.totals.somersloops,
            extraResources: extraResources(plan, result),
          });
        }
      }
      if (active.current) setResults(found);
    } catch {
      if (active.current) setProblem(true);
    }
    if (active.current) setProgress(null);
  }

  const alternates = results && better(results.alternates, now, priority);
  const saving = ({ usage }: Option) => now.resources - usage.resources;
  const amplified =
    results &&
    better(
      results.somersloops.filter(({ somersloops }) => somersloops > 0),
      now,
      'resources',
    )
      .sort((a, b) => saving(b) / b.somersloops - saving(a) / a.somersloops)
      .slice(0, 8);
  const { shown: someAlternates, more: moreAlternates } = useShowMore(alternates ?? [], 8);
  const { shown: someShards, more: moreShards } = useShowMore(shards, 8);
  const short = (kind: keyof Have, count: number) => {
    const owned = have[kind];
    const over = owned === null ? 0 : count - (owned - plan.totals[kind]);
    return over > 0 ? <small className="change">{number(over)} more than you have</small> : null;
  };
  return (
    <div className="advice">
      <fieldset className="have">
        <legend>What you have to spend</legend>
        <p>Leave a box empty for no limit. Suggestions that need more say so.</p>
        {(['shards', 'somersloops'] as const).map((kind) => (
          <label key={kind}>
            {kind === 'shards' ? 'Power Shards' : 'Somersloops'}
            <input
              type="number"
              min={0}
              max={100_000}
              step={1}
              inputMode="numeric"
              placeholder="No limit"
              value={have[kind] ?? ''}
              onChange={(event) => {
                const value = event.target.valueAsNumber;
                onHave({
                  ...have,
                  [kind]: Number.isFinite(value) && value >= 0 ? Math.min(100_000, Math.floor(value)) : null,
                });
              }}
            />
            {have[kind] !== null && (
              <small>{number(Math.max(0, have[kind] - plan.totals[kind]))} left after this plan</small>
            )}
          </label>
        ))}
      </fieldset>
      {children}
      <section>
        <h3>Alternate recipes</h3>
        <p>
          What the whole factory would use with one more alternate switched on. Best first for{' '}
          {{ resources: 'raw resources', power: 'power', machines: 'machines' }[priority]}.
        </p>
        {!results && (
          <button className="button primary" disabled={progress !== null} onClick={() => void compare()}>
            {progress ? `Comparing ${progress.done + 1} of ${progress.total}` : 'Compare recipes and Somersloops'}
          </button>
        )}
        {problem && <p role="alert">The comparison stopped because of a problem. Try again.</p>}
        {alternates &&
          (alternates.length === 0 ? (
            <p>No other alternate improves this plan by itself.</p>
          ) : (
            <div className="table-scroll" role="region" aria-label="Alternate recipes" tabIndex={0}>
              <table>
                <thead>
                  <tr>
                    <th scope="col">Alternate</th>
                    <UsageHeads />
                    <th scope="col">
                      <span className="visually-hidden">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {someAlternates.map(({ recipeId, usage, extraResources: extra }) => (
                    <tr key={recipeId}>
                      <th scope="row">
                        {label(recipeId)}
                        {extra.length > 0 && <small className="change">also needs {extra.map(label).join(', ')}</small>}
                      </th>
                      <UsageCells now={now} usage={usage} />
                      <td>
                        {unlocked && !unlocked.has(recipeId) ? (
                          <small>Not unlocked</small>
                        ) : (
                          <button
                            className="quiet"
                            aria-label={`Switch on ${label(recipeId)}`}
                            onClick={() => onUseRecipe(recipeId)}
                          >
                            Switch on
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {moreAlternates('alternates')}
            </div>
          ))}
      </section>
      {amplified && (
        <section>
          <h3>Where Somersloops help most</h3>
          <p>Raw resources saved by filling every slot on one recipe. Best saving for each Somersloop first.</p>
          {amplified.length === 0 ? (
            <p>Somersloops would not save raw resources in this plan.</p>
          ) : (
            <div className="table-scroll" role="region" aria-label="Somersloops" tabIndex={0}>
              <table>
                <thead>
                  <tr>
                    <th scope="col">Recipe</th>
                    <th scope="col">Somersloops</th>
                    <UsageHeads />
                    <th scope="col">
                      <span className="visually-hidden">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {amplified.map(({ recipeId, usage, somersloops }) => (
                    <tr key={recipeId}>
                      <th scope="row">{label(recipeId)}</th>
                      <td>
                        {number(somersloops)}
                        {short('somersloops', somersloops)}
                      </td>
                      <UsageCells now={now} usage={usage} />
                      <td>
                        <button
                          className="quiet"
                          aria-label={`Add Somersloops to ${label(recipeId)}`}
                          onClick={() => onSomersloops(recipeId, slotsOf.get(recipeId)!)}
                        >
                          Add
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      <section>
        <h3>Where Power Shards help most</h3>
        <p>
          Machines you would not have to build by overclocking one recipe to its limit. Most machines for each shard
          first.
        </p>
        {shards.length === 0 ? (
          <p>Overclocking would not remove any machines from this plan.</p>
        ) : (
          <div className="table-scroll" role="region" aria-label="Power Shards" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th scope="col">Recipe</th>
                  <th scope="col">Fewer machines</th>
                  <th scope="col">Shards</th>
                  <th scope="col">Extra power</th>
                  <th scope="col">
                    <span className="visually-hidden">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {someShards.map(({ recipeId, saved, shards: count, extraMw, max }) => (
                  <tr key={recipeId}>
                    <th scope="row">{label(recipeId)}</th>
                    <td>{number(saved)}</td>
                    <td>
                      {number(count)}
                      {short('shards', count)}
                    </td>
                    <td>{extraMw === null ? 'Unknown' : `${number(extraMw, 1)} MW`}</td>
                    <td>
                      <button
                        className="quiet"
                        aria-label={`Overclock ${label(recipeId)}`}
                        onClick={() => onClock(recipeId, max)}
                      >
                        Overclock
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {moreShards('recipes')}
          </div>
        )}
      </section>
    </div>
  );
}

export const UsageHeads = () => (
  <>
    <th scope="col">Raw resources</th>
    <th scope="col">Power</th>
    <th scope="col">Machines</th>
  </>
);
export function UsageCells({ now, usage }: { now: Usage; usage: Usage }) {
  return (
    <>
      <Change from={now.resources} to={usage.resources} unit=" /min" />
      <Change from={now.power} to={usage.power} unit=" MW" />
      <Change from={now.machines} to={usage.machines} unit="" />
    </>
  );
}
function Change({ from, to, unit }: { from: number | null; to: number | null; unit: string }) {
  if (from === null || to === null) return <td>Unknown</td>;
  const share = from ? ((to - from) / from) * 100 : 0;
  const same = Math.abs(share) < 0.05;
  return (
    <td>
      {number(to, 1)}
      {unit}
      <small className="change" data-better={same ? undefined : share < 0}>
        {same ? 'same' : `${share < 0 ? '−' : '+'}${number(Math.abs(share), 1)}%`}
      </small>
    </td>
  );
}
