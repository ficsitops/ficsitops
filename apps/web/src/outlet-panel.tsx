import { EXPLORATION_SINK, explorationCoupons } from './exploration-sink';
import { useEffect, useRef, useState } from 'react';
import type { FactoryRequest, FactoryResult } from '../../../packages/solver/src/plan-factory';
import { usageOf, type Plan } from './advice';
import { UsageCells, UsageHeads } from './advice-panel';
import { number } from './format';
import type { Loaded } from './game-data';
import { largerAttempt, outletsFrom, outletsToTry, rankOutlets, type Outlet } from './outlets';

export function OutletPanel({
  loaded,
  request,
  plan,
  unlocked,
  label,
  rate,
  ask,
  onUse,
}: {
  loaded: Loaded;
  request: FactoryRequest;
  plan: Plan;
  unlocked: ReadonlySet<string> | null;
  label: (id: string) => string;
  rate: (itemId: string, perMinute: number) => string;
  ask: (request: FactoryRequest) => Promise<FactoryResult>;
  onUse: (outlet: Outlet) => void;
}) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outlets, setOutlets] = useState<Outlet[] | null>(null);
  const [problem, setProblem] = useState(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const now = usageOf(plan, request);

  async function find() {
    const tries = outletsToTry(loaded, request, plan, unlocked);
    const found: Outlet[] = [];
    setProblem(false);
    try {
      for (const [done, attempt] of tries.entries()) {
        if (!active.current) return;
        setProgress({ done, total: tries.length });
        const result = await ask(attempt.request);
        const larger = largerAttempt(plan, attempt, request, result);
        found.push(
          ...(larger ? outletsFrom(plan, larger, await ask(larger.request)) : outletsFrom(plan, attempt, result)),
        );
      }
      if (active.current) setOutlets(found);
    } catch {
      if (active.current) setProblem(true);
    }
    if (active.current) setProgress(null);
  }

  return (
    <section>
      <h3>By-products that need an outlet</h3>
      <p>A machine stops when a by-product has nowhere to go. Storage only delays that, because it fills up.</p>
      {!outlets && (
        <button className="button primary" disabled={progress !== null} onClick={() => void find()}>
          {progress ? `Trying ${progress.done + 1} of ${progress.total}` : 'Find a use for them'}
        </button>
      )}
      {problem && <p role="alert">The search stopped because of a problem. Try again.</p>}
      {plan.surplus.map(({ itemId, perMinute }) => {
        const { form, sink } = loaded.dataset.items[itemId];
        const best = outlets && rankOutlets(outlets, itemId).slice(0, 5);
        return (
          <div key={itemId}>
            <h4>
              {label(itemId)}, {rate(itemId, perMinute)}
            </h4>
            <p>
              {itemId in EXPLORATION_SINK
                ? `The AWESOME Sink takes it for ${number(EXPLORATION_SINK[itemId] * perMinute, 0)} points a minute on its separate DNA track, which pays ${number(explorationCoupons(EXPLORATION_SINK[itemId] * perMinute * 60), 0)} Coupons in the first hour. Each three Coupons there cost 1,000 points more than the last three.`
                : sink.kind === 'allowed'
                  ? `The AWESOME Sink takes it for ${number(sink.points * perMinute, 0)} points a minute.`
                  : form !== 'solid'
                    ? 'The AWESOME Sink takes no liquids or gases. Use it in a recipe, or package it first.'
                    : sink.kind === 'blocked'
                      ? 'The AWESOME Sink does not take it.'
                      : 'It is not known whether the AWESOME Sink takes it.'}
            </p>
            {best &&
              (best.length === 0 ? (
                <p>No single recipe {unlocked ? 'you have unlocked ' : ''}uses all of it.</p>
              ) : (
                <div className="table-scroll" role="region" aria-label={`Uses for ${label(itemId)}`} tabIndex={0}>
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Recipe</th>
                        <th scope="col">What you get</th>
                        <UsageHeads />
                        <th scope="col">
                          <span className="visually-hidden">Action</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {best.map((outlet) => {
                        const { recipeId, makes, leaves, usage, extraResources } = outlet;
                        const points = makes && loaded.dataset.items[makes.itemId].sink;
                        return (
                          <tr key={`${recipeId}/${makes?.itemId}`}>
                            <th scope="row">
                              {label(recipeId)}
                              {extraResources.length > 0 && (
                                <small className="change">also needs {extraResources.map(label).join(', ')}</small>
                              )}
                              {leaves.length > 0 && (
                                <small className="change">
                                  leaves{' '}
                                  {leaves
                                    .map((row) => `${label(row.itemId)}, ${rate(row.itemId, row.perMinute)}`)
                                    .join('; ')}
                                </small>
                              )}
                            </th>
                            <td>
                              {makes ? (
                                <>
                                  {label(makes.itemId)}, {rate(makes.itemId, makes.perMinute)}
                                  {points?.kind === 'allowed' && (
                                    <small className="change">the AWESOME Sink takes it</small>
                                  )}
                                </>
                              ) : (
                                'Used inside this plan'
                              )}
                            </td>
                            <UsageCells now={now} usage={usage} />
                            <td>
                              <button
                                className="quiet"
                                aria-label={`Use ${label(recipeId)} for ${label(itemId)}`}
                                onClick={() => onUse(outlet)}
                              >
                                Use
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ))}
          </div>
        );
      })}
    </section>
  );
}
