# Solver

The solver core is in `packages/solver/src`. It has no user interface code and can run in Node or a web worker.

| File                   | Purpose                                                                                                                                      |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `solve-plan.ts`        | `solvePlan` finds recipe rates for a set of targets                                                                                          |
| `planner.ts`           | `createPlanner` runs everything in a worker. This is what the app should call                                                                |
| `planner-worker.ts`    | The worker itself                                                                                                                            |
| `plan-factory.ts`      | `planFactory` solves a plan and sizes its machines in one step                                                                               |
| `run-machine.ts`       | `runMachine` gives the rates and power of one machine at a chosen clock and number of Somersloops                                            |
| `schedule-machines.ts` | `scheduleMachines` turns a rate into whole machines, `totalSchedule` adds up rows, and `amplifyOperation` prepares a recipe with Somersloops |
| `supply-machines.ts`   | `scheduleExtractors`, `scheduleWell` and `scheduleGenerators` size miners, pumps, resource wells and fuel generators                         |
| `linear-program.ts`    | The only file that knows about the LP library                                                                                                |

## Use it from the app

```ts
import PlannerWorker from '../../../packages/solver/src/planner-worker.ts?worker';
import { createPlanner } from '../../../packages/solver/src/planner.ts';

const planner = createPlanner(new PlannerWorker());
const loaded = await planner.load(datasetJson); // { ok, dataset, operations, ... } or { ok: false, diagnostics }
if (!loaded.ok) return showDiagnostics(loaded.diagnostics);

const result = await planner.plan({ targets, recipeIds, buildingIds, resources, machines });
if (result === null) return; // a newer edit replaced this one
switch (result.status) {
  case 'optimal':
    return showPlan(result); // the only status with operations, machines and totals
  case 'infeasible':
    return showUnmet(result.unmet);
  case 'invalid':
    return showDiagnostics(result.diagnostics);
  case 'failed':
    return showMessage(result.message);
}
```

- `plan` returns the recipe rates, resources, supplies, surplus, machine rows and totals together.
- `buildingIds` may list only buildings that run a recipe. To respect progression, keep the unlocked buildings that appear in `loaded.operations`. An extractor or generator in the list is rejected with `plan.building`. Leave it out to allow every building.
- `machines` holds optional settings by recipe: `{ somersloops, maxClockRatio }`.
- Call `plan` on every edit. Only the newest request matters, and replaced ones resolve to `null`.
- HiGHS downloads on the first plan and not before. If that fails, the promise rejects and the next call tries again.

## How a plan is solved

Every item must balance: production, supplies and resources cover consumption and targets. Goals apply in this order, and each one is held at its best value while the next is improved:

1. Lowest weighted resource use. The caller sets the weights.
2. Least surplus. One item counts the same as one m³. This is a planning rule, not something the game defines.
3. Least use of resources with weight 0.
4. Fewest machines, counted at 100% clock without Somersloops.

Things the caller should know:

- **Supplies are free.** The plan uses them before resources, and reports what is left. Goal 3 keeps this true for resources with weight 0, which goal 1 cannot tell apart from a supply.
- **Unlocks.** `recipeIds` and `buildingIds` are separate. A recipe with two stations uses only the ones listed.
- **Surplus is never hidden.** Each unused co-product is listed with whether the AWESOME Sink takes it. The plan still needs an outlet for it.
- **Impossible plans** list each target that falls short and the rate it can reach. When several targets compete, this is one way to split the shortfall.
- **Recipes without inputs** need a limit in `operationCaps`. Without one the plan is rejected with `operation.capacityRequired`.
- **Results are checked.** Every balance is recomputed from the reported rates. If one is short by more than one part in a million of that item's flow, the status is `failed`. Each item is scaled to its own expected flow, so a small target stays accurate beside a huge one.
- **Request order does not matter.** Rows are sorted before solving.

## From rates to machines

1. For each recipe that uses Somersloops, replace its operation with `amplifyOperation(operation, count)`.
2. Solve the plan.
3. Pass each rate to `scheduleMachines` with the **original** operation and the same Somersloop count.
4. Add up the rows with `totalSchedule`.

- **Shared clock.** All machines in a row run at the same clock. For a given number of machines this uses the least power.
- **Whole machines.** Rounding up lowers the clock, so production still matches the plan. `utilization` is below 1 only when a clock cannot go low enough. Those machines stop and start.
- **Power** is the draw while every machine is running. Idle draw has not been measured, so nothing is subtracted for idle time.
- **Unknown power** is listed by recipe and never counted as zero. The average is `null` when any row has no verified average.
- **Machine goal.** The solver's third goal counts machines before rounding and at 100% clock, so another mix could need fewer whole machines.

## Choice of LP library

Tested on 278 recipes from the local 1.2.5.3 bundle: 149 plans, each with one goal.

| Library                      | License   | Compressed size | Result                                                        |
| ---------------------------- | --------- | --------------- | ------------------------------------------------------------- |
| `highs` 1.16.1               | MIT       | 1.4 MB          | Largest balance error 2e-13, slowest plan 3 ms                |
| `javascript-lp-solver` 1.2.0 | Unlicense | 77 kB           | Same optima, error up to 2e-7, slowest plan 193 ms            |
| `yalps` 0.6.4                | MIT       | 3 kB            | Failed on Fused Modular Frame (`cycled`), slowest plan 388 ms |
| `glpk.js` 5.0.0              | GPL-3.0   | not measured    | Not tested because of its license                             |

HiGHS was chosen for accuracy. Its download is large, so load it only when a plan is solved, and in a worker because `solve` blocks the thread. The solver runs HiGHS at a tolerance of 1e-9.

## Not covered yet

- Choosing where to use Somersloops or Power Shards. The player decides, and the solver does not optimize it.
- Turning nuclear waste into the next fuel. `powerItself` plans every fuel and its water, for one generator that covers the rest and any number of `also` generators built in a fixed count, each burning at the grid's shared load, and reports waste as an output for storage. Miners and oil extractors are counted from the request's `mining` estimates (fastest unlocked, normal node, 100%). Resource wells are not counted yet.
- Geothermal output and Alien Power Augmenter boosts.
- The clock steps the game allows. `clockRatio` is exact and may need rounding up for display.
- Belt and pipe limits. The app checks finished plans against them, but the solver does not plan around them.
