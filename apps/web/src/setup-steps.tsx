import type { MaxRate } from '../../../packages/solver/src/max-rate';
import {
  Flag,
  Gauge,
  ListChecks,
  Mountain,
  PackageOpen,
  Pickaxe,
  PiggyBank,
  Target,
  Waypoints,
  Zap,
} from 'lucide-react';
import type { FactoryResult } from '../../../packages/solver/src/plan-factory';
import type { MachineSettings } from '../../../packages/solver/src/schedule-machines';
import { defaultDraft, draftRequest, labelFor, plannableRecipes, type PlanDraft, type RateRow } from './game-data';
import { number } from './format';
import { RateList } from './rate-list';
import { LogisticsPanel } from './logistics-panel';
import { NodePanel } from './node-panel';
import { nodeCaps } from './map-nodes';
import { SaveReader } from './save-reader';
import type { SaveSummary } from './save-file';
import { RecipeChooser } from './recipe-chooser';
import { groupRecipes } from './recipe-groups';
import { StartFrom } from './start-from';
import type { SetupStep } from './setup-panel';
import { SpeedPanel } from './speed-panel';
import { SpeedChoices } from './speed-choices';
import { speedChoices } from './advice';
import { UnlockPanel } from './unlock-panel';
import { GameModeFields } from './game-mode';
import { PowerMix } from './power-mix';
import { GoalPresets } from './goal-presets';
import { PhasePresets } from './phase-presets';
import type { Workspace } from './startup';

type Optimal = Extract<FactoryResult, { status: 'optimal' }>;

export function planChoices(workspace: Workspace) {
  const { dataset } = workspace.loaded;
  const recipes = plannableRecipes(workspace.loaded);
  const list = (ids: Iterable<string>) =>
    [...ids].map((id) => ({ id, label: labelFor(workspace.names, id) })).sort((a, b) => a.label.localeCompare(b.label));
  return {
    made: list(new Set(recipes.flatMap(({ outputs }) => outputs.map(({ itemId }) => itemId)))),
    items: list(Object.keys(dataset.items)),
    resources: list(Object.keys(dataset.items).filter((id) => dataset.items[id].resource)),
    recipes: list(recipes.map(({ recipeId }) => recipeId)),
    alternates: new Set(recipes.filter(({ variant }) => variant === 'alternate').map(({ recipeId }) => recipeId)),
    standard: defaultDraft(workspace.loaded).recipeIds,
    groups: groupRecipes(
      recipes,
      new Set(recipes.filter(({ variant }) => variant === 'alternate').map(({ recipeId }) => recipeId)),
      (id) => labelFor(workspace.names, id),
    ),
  };
}

export type SetupContext = {
  workspace: Workspace;
  draft: PlanDraft;
  parsed: NonNullable<ReturnType<typeof draftRequest>>;
  choices: ReturnType<typeof planChoices>;
  plan: Optimal | null;
  label: (id: string) => string;
  unitOf: (itemId: string) => string;
  edit: (part: Partial<PlanDraft>) => void;
  setSelection: (id: string | null) => void;
  makeMost: (stock: readonly RateRow[], itemId: string) => Promise<MaxRate>;
  generatorClocks: (buildingId: string) => number[];
  setMachine: (recipeId: string, part: MachineSettings) => void;
  speedRows: ReturnType<typeof speedChoices>;
  powerChoices: readonly { buildingId: string; fuelItemId: string }[];
};

export function setupSteps({
  workspace,
  draft,
  parsed,
  choices,
  plan,
  label,
  unitOf,
  edit,
  setSelection,
  makeMost,
  generatorClocks,
  setMachine,
  speedRows,
  powerChoices,
}: SetupContext): SetupStep[] {
  function applySave(save: SaveSummary) {
    const { dataset } = workspace!.loaded;
    const completed = new Set(save.schematics.filter((id) => Object.hasOwn(dataset.schematics, id)));
    const alternates = choices!.alternates;
    const have = save.recipes.filter((id) => alternates.has(id));
    edit({ completed, recipeIds: new Set([...[...draft!.recipeIds].filter((id) => !alternates.has(id)), ...have]) });
    const hours = Math.floor(save.playSeconds / 3600);
    const played = hours
      ? `${hours} h ${Math.floor((save.playSeconds % 3600) / 60)} min played`
      : `${Math.floor(save.playSeconds / 60)} min played`;
    const unknown = save.schematics.length - completed.size;
    return (
      `Read “${save.session}” (${played}): ${plural(completed.size, 'unlock')} and ${plural(have.length, 'alternate')}.` +
      (unknown
        ? ` ${plural(unknown, 'unlock')} this game data does not have ${unknown === 1 ? 'was' : 'were'} left out.`
        : '')
    );
  }

  function logisticsSummary() {
    const { belt, pipe, all, resources } = draft.logistics;
    const parts = [belt, pipe, all.miner].flatMap((id) => (id ? [label(id)] : []));
    if (all.purity) parts.push(`${all.purity} nodes`);
    if (all.clock !== undefined) parts.push(`${number(all.clock * 100)}%`);
    const own = Object.keys(resources).length;
    if (own) parts.push(`${plural(own, 'resource')} set`);
    return parts.join(', ') || 'Best unlocked';
  }
  function speedSummary() {
    const { all, buildings } = draft!.speed;
    const types = Object.keys(buildings).length;
    const recipes = Object.values(draft!.machines).filter(
      (own) => own.maxClockRatio !== undefined || own.somersloops !== undefined,
    ).length;
    const parts = [
      all.maxClockRatio !== undefined && `${number(all.maxClockRatio * 100)}% clock`,
      all.fillSomersloops && 'Somersloops',
      types > 0 && `${types} ${types === 1 ? 'type' : 'types'}`,
      recipes > 0 && `${recipes} ${recipes === 1 ? 'recipe' : 'recipes'}`,
    ].filter(Boolean);
    return parts.length ? parts.join(', ') : 'Standard speed';
  }
  const describeItem = (itemId: string) => {
    const item = workspace?.loaded.dataset.items[itemId];
    const form = item?.form ?? 'solid';
    return { form, group: item?.resource ? 'Raw resources' : form === 'solid' ? 'Parts' : 'Fluids' };
  };
  const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;
  const goals = draft.targets.filter(({ itemId }) => itemId);
  const alternatesOn = [...draft.recipeIds].filter((id) => choices.alternates.has(id)).length;
  const inputs =
    draft.supplies.filter(({ itemId }) => itemId).length + draft.limits.filter(({ itemId }) => itemId).length;
  const producible = new Set(choices.made.map(({ id }) => id));
  const pick = (targets: readonly RateRow[]) => {
    edit({ targets });
    setSelection(null);
  };
  return [
    {
      id: 'goal',
      title: 'Goal',
      icon: Target,
      ask: 'What do you want to make?',
      summary:
        goals.length === 0
          ? 'Not set'
          : goals.length === 1
            ? `${label(goals[0].itemId)}${goals[0].rate ? `, ${goals[0].rate}/min` : ''}`
            : plural(goals.length, 'item'),
      help: 'Add items and how many a minute, or pick a Space Elevator phase below. You can also start from the ore you have or a milestone.',
      body: (
        <>
          <RateList
            noun="Target"
            choices={choices.made}
            rows={draft.targets}
            problems={parsed.problems}
            unitOf={unitOf}
            describe={describeItem}
            onChange={(targets) => edit({ targets })}
          />
          <PhasePresets
            version={workspace.loaded.dataset.game.version}
            producible={producible}
            label={label}
            onApply={pick}
          />
          <h3 className="or-start">More ways to start</h3>
          <StartFrom
            resources={choices.resources}
            made={choices.made}
            unitOf={unitOf}
            label={label}
            describe={describeItem}
            onMake={makeMost}
          />
          <GoalPresets loaded={workspace.loaded} producible={producible} label={label} onApply={pick} />
        </>
      ),
    },
    ...(Object.keys(workspace.loaded.dataset.schematics).length === 0 && !draft.completed
      ? []
      : [
          {
            id: 'progress',
            wide: true,
            title: 'Progress',
            icon: Flag,
            ask: 'How far into the game are you?',
            summary: draft.completed ? `${plural(draft.completed.size, 'unlock')} marked` : 'Everything unlocked',
            help: 'Mark the milestones and research you have done, and the plan uses only the machines and recipes they unlock.',
            body: (
              <>
                <SaveReader onRead={applySave} />
                <GameModeFields mode={draft.gameMode} onChange={(gameMode) => edit({ gameMode })} />
                <UnlockPanel loaded={workspace.loaded} label={label} draft={draft} onChange={edit} />
              </>
            ),
            wideBody: (
              <>
                <SaveReader onRead={applySave} />
                <GameModeFields mode={draft.gameMode} onChange={(gameMode) => edit({ gameMode })} />
                <UnlockPanel wide loaded={workspace.loaded} label={label} draft={draft} onChange={edit} />
              </>
            ),
          },
        ]),
    {
      id: 'recipes',
      wide: true,
      title: 'Recipes',
      icon: ListChecks,
      ask: 'Which recipes can the plan use?',
      summary: alternatesOn ? `${plural(alternatesOn, 'alternate')} on` : 'Standard recipes',
      help: 'Alternate recipes come from Hard Drives. Switch on the ones you have, and the plan picks between them.',
      body: (
        <>
          <RecipeChooser
            groups={choices.groups}
            chosen={draft.recipeIds}
            standard={choices.standard}
            used={plan ? new Set(plan.operations.map(({ recipeId }) => recipeId)) : undefined}
            label={label}
            unitOf={unitOf}
            onChange={(recipeIds) => edit({ recipeIds })}
          />
        </>
      ),
    },
    {
      id: 'inputs',
      title: 'What you have',
      icon: PackageOpen,
      ask: 'What does the factory start with?',
      summary: inputs ? plural(inputs, 'input') : 'Nothing yet',
      help: 'Supplies are items already arriving, such as from another factory. Limits cap how much of a resource the plan may mine.',
      body: (
        <>
          <h3>
            <PackageOpen size={15} aria-hidden="true" />
            Existing supply
          </h3>
          <RateList
            noun="Supply"
            choices={choices.items}
            rows={draft.supplies}
            problems={parsed.problems}
            unitOf={unitOf}
            describe={describeItem}
            onChange={(supplies) => edit({ supplies })}
          />
          <h3>
            <Pickaxe size={15} aria-hidden="true" />
            Resource limits
          </h3>
          <RateList
            noun="Limit"
            choices={choices.resources}
            rows={draft.limits}
            problems={parsed.problems}
            unitOf={unitOf}
            describe={describeItem}
            onChange={(limits) => edit({ limits })}
          />
        </>
      ),
    },
    {
      id: 'logistics',
      wide: true,
      title: 'Belts and miners',
      icon: Waypoints,
      ask: 'Which belts, pipes and miners do you build with?',
      summary: logisticsSummary(),
      help: 'Sets the tiers used to size lines and count extractors. A tier you have not unlocked is never used.',
      body: (
        <LogisticsPanel
          loaded={workspace.loaded}
          draft={draft}
          used={new Set(plan?.resources.filter(({ perMinute }) => perMinute > 0).map(({ itemId }) => itemId))}
          label={label}
          onChange={(logistics) => edit({ logistics })}
        />
      ),
    },
    {
      id: 'nodes',
      wide: true,
      title: 'Resource nodes',
      icon: Mountain,
      ask: 'Which nodes can you mine?',
      summary:
        draft.nodes.mode === 'off'
          ? 'Unlimited'
          : draft.nodes.mode === 'world'
            ? 'The whole map'
            : plural(
                Object.values(draft.nodes.mine).reduce(
                  (sum, count) => sum + count.impure + count.normal + count.pure,
                  0,
                ),
                'node',
              ),
      help: 'Caps each raw resource at what its nodes give with your miners and belts. The node counts are for the default world.',
      body: (
        <NodePanel
          setting={draft.nodes}
          caps={nodeCaps(workspace.loaded, draft.completed, draft.nodes, draft.logistics)}
          label={label}
          unitOf={unitOf}
          onChange={(nodes) => edit({ nodes })}
        />
      ),
    },
    {
      id: 'machines',
      wide: true,
      title: 'Machines',
      icon: Gauge,
      ask: 'How hard should machines work?',
      summary: speedSummary(),
      help: 'Overclock or add Somersloops for every machine, for one machine type, or for one recipe. The most specific setting wins.',
      body: (
        <>
          <SpeedChoices
            choices={speedRows}
            priority={draft.priority}
            label={label}
            onUse={(recipeId, settings) =>
              setMachine(recipeId, { maxClockRatio: settings.maxClockRatio, somersloops: settings.somersloops })
            }
          />
          <SpeedPanel
            loaded={workspace.loaded}
            draft={draft}
            used={new Set(plan?.machines.map(({ buildingId }) => buildingId))}
            label={label}
            onChange={edit}
          />
        </>
      ),
    },
    {
      id: 'power',
      title: 'Power',
      icon: Zap,
      ask: 'Should the plan power itself?',
      summary: draft.power
        ? [
            label(draft.power.buildingId),
            ...(draft.power.also ?? []).map(({ buildingId, generators }) => `${generators} × ${label(buildingId)}`),
          ].join(' + ')
        : 'Not included',
      help: 'With a generator chosen, the plan also makes its fuel and water, and counts the generators and Water Extractors.',
      body: (
        <PowerMix
          power={draft.power}
          choices={powerChoices}
          clockSteps={generatorClocks}
          label={label}
          onChange={(power) => edit({ power })}
        />
      ),
    },
    {
      id: 'priority',
      title: 'Save on',
      icon: PiggyBank,
      ask: 'When recipes compete, what should the plan save?',
      summary: { resources: 'Raw resources', power: 'Power', machines: 'Machines' }[draft.priority],
      help: 'Most items can be made more than one way. This picks which way, whenever there is a choice.',
      body: (
        <fieldset className="priority-cards">
          <legend className="visually-hidden">What to save</legend>
          {(
            [
              [
                'resources',
                'Raw resources',
                'Use the least ore, oil and water.',
                'Best when nodes run short. Can take more machines and power.',
              ],
              ['power', 'Power', 'Use the least power.', 'Best before your power grows. Can use more ore.'],
              [
                'machines',
                'Machines',
                'Build the fewest machines.',
                'Best for a quick build. Can use more ore and power.',
              ],
            ] as const
          ).map(([value, name, does, when]) => (
            <label key={value} className="priority-card" data-checked={draft.priority === value || undefined}>
              <input
                type="radio"
                name="priority"
                value={value}
                checked={draft.priority === value}
                onChange={() => edit({ priority: value })}
              />
              <span>
                <strong>{name}</strong> {does}
                <small>{when}</small>
              </span>
            </label>
          ))}
          <p className="card-note">
            {
              {
                resources: 'It matters most with alternates switched on. Mining power is not counted.',
                power:
                  "Recipes are compared with machines at full speed. Slower machines use less, so the plan's total can differ.",
                machines:
                  'Recipes are compared before rounding up, so now and then a plan has one more whole machine than it could.',
              }[draft.priority]
            }
          </p>
        </fieldset>
      ),
    },
  ];
}
