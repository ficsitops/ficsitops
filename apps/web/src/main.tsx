import {
  Cable,
  Crosshair,
  Factory,
  Flag,
  FolderOpen,
  Gauge,
  Gem,
  Lightbulb,
  ListChecks,
  Mountain,
  MousePointerClick,
  Orbit,
  PackageOpen,
  Pickaxe,
  PiggyBank,
  Recycle,
  Rows3,
  Target,
  Trash2,
  TriangleAlert,
  Workflow,
  X,
  Zap,
} from 'lucide-react';
import { StrictMode, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { createRoot } from 'react-dom/client';
import type { Operation } from '../../../packages/solver/src/load-dataset';
import { maxRate } from '../../../packages/solver/src/max-rate';
import type { FactoryRequest, FactoryResult } from '../../../packages/solver/src/plan-factory';
import PlannerWorker from '../../../packages/solver/src/planner-worker?worker';
import { createPlanner } from '../../../packages/solver/src/planner';
import type { MachineRow, MachineSettings } from '../../../packages/solver/src/schedule-machines';
import { EmptyPlan, Wordmark } from './brand';
import { buildProgress, remainingMaterials, unplacedCounts, withBuilt } from './build-progress';
import {
  allowedBoosts,
  defaultDraft,
  draftRequest,
  labelFor,
  namesSchema,
  newRow,
  plannableRecipes,
  readFiles,
  type Loaded,
  type Names,
  type PlanDraft,
  type RateRow,
} from './game-data';
import { AdvicePanel } from './advice-panel';
import { OutletPanel } from './outlet-panel';
import type { Outlet } from './outlets';
import { ClockSimulator } from './clock-simulator';
import { amount, number } from './format';
import { GraphView } from './graph-view';
import { GitHubIcon, ItemIcon, MachineIcon } from './icons';
import { MachineCard } from './machine-card';
import { planGraph, recipeNode, traceNode, type NodeKind, type PlanNode } from './plan-graph';
import { RateList } from './rate-list';
import { SharePanel } from './share-panel';
import { ExportPanel } from './export-panel';
import { toPng } from 'html-to-image';
import { flushSync } from 'react-dom';
import { NodePanel } from './node-panel';
import { nodeCaps } from './map-nodes';
import { SaveReader } from './save-reader';
import type { SaveSummary } from './save-file';
import { BeltsView } from './belts-view';
import { FloorView } from './floor-view';
import { BeltSplitPanel } from './belt-split-panel';
import { keptFactories, suggestFactories, type FactoryGroup, type KeptFactory } from './factory-groups';
import { RecipeChooser } from './recipe-chooser';
import { groupRecipes } from './recipe-groups';
import { PlansMenu, planTitle } from './plans-menu';
import { fromPlanFile, planFileSchema, toPlanFile, type PlanFile } from './saved-plan';
import { fromShareHash, hasSharedPlan, toShareHash } from './share-link';
import { readSaved, removePlan, save, type Saved } from './store';
import { StartFrom } from './start-from';
import { buildStages } from './stages';
import { BuildTable } from './build-table';
import { machineKey } from './machines';
import { availableCarriers, linesFor, overloadedMachines } from './transport';
import { transition } from './motion';
import { typedRate } from './goal-rates';
import { ResizeHandle, usePanelWidths } from './panel-resize';
import { SetupPanel, type SetupStep } from './setup-panel';
import { SpeedPanel } from './speed-panel';
import { SpeedChoices } from './speed-choices';
import { speedChoices } from './advice';
import { settingsFor } from './speed';
import { UnlockPanel } from './unlock-panel';
import { unlockedParts } from './unlocks';
import { GameModeFields } from './game-mode';
import { PowerMix } from './power-mix';
import { storageAdvice } from './power-storage';
import { ShipPanel } from './ship-panel';
import { EXPLORATION_SINK } from './exploration-sink';
import { GoalPresets } from './goal-presets';
import { PhasePresets } from './phase-presets';
import sampleText from './sample/dataset.json?raw';
import { fetchSiteData, isSiteData, siteDataId } from './site-data';
import './styles.css';

type Workspace = { loaded: Loaded; names: Names | null; sample: boolean; id: string };
type Shown = { loaded: Loaded; requestKey: string; result: FactoryResult };

const planner = createPlanner(new PlannerWorker());
const startup = openLast().then(openShared);

type Recovery = { reason: string; plan: unknown };
type Startup = {
  workspace: Workspace;
  draft: PlanDraft;
  planId: string;
  problem: string | null;
  recovery: Recovery | null;
};

async function openLast(): Promise<Startup> {
  let recovery: Recovery | null = null;
  let problem: string | null = null;
  const nothing: Saved = { game: undefined, plan: undefined, gameId: undefined, planId: undefined };
  const {
    game,
    plan,
    gameId,
    planId: storedId,
  } = await readSaved().catch((error: unknown) => {
    recovery = { reason: `Saved work could not be read. ${message(error)}`, plan: undefined };
    return nothing;
  });
  const saved = typeof game === 'object' && game !== null && 'dataset' in game ? game : undefined;
  const outdated = siteDataId !== null && isSiteData(gameId) && gameId !== siteDataId;
  let loaded = saved && (await planner.load(saved.dataset));
  let names = saved && 'names' in saved ? (namesSchema.safeParse(saved.names).data ?? null) : null;
  let id = typeof gameId === 'string' ? gameId : newId();
  if (!outdated && (saved ? !loaded?.ok : game != null))
    recovery = { reason: 'The saved game data does not work with this version of the app.', plan };
  let leaveSample = false;
  if (siteDataId !== null && (!loaded?.ok || outdated)) {
    try {
      const site = await fetchSiteData();
      const result = await planner.load(site.dataset);
      if (!result.ok) throw new Error(result.diagnostics[0].message);
      leaveSample = game === null;
      loaded = result;
      names = site.names.datasetId === result.dataset.datasetId ? site.names : null;
      id = siteDataId;
    } catch (error) {
      problem = `The game data on this site could not be loaded. ${message(error)}`;
      if (saved) loaded = await planner.load(saved.dataset);
    }
  }
  const sample = !loaded?.ok;
  if (!loaded?.ok) {
    loaded = await planner.load(JSON.parse(sampleText));
    if (recovery || game != null) id = newId();
  }
  if (!loaded.ok) throw new Error('The sample data could not be read.');
  const workspace = { loaded, names: sample ? null : names, sample, id };
  const planId = typeof storedId === 'string' && !leaveSample ? storedId : newId();
  const file = plan === undefined || recovery || leaveSample ? null : planFileSchema.safeParse(plan);
  const opened = file?.success ? fromPlanFile(loaded, file.data) : null;
  if (opened?.ok) {
    return {
      workspace,
      planId,
      draft: opened.draft,
      recovery,
      problem:
        problem ??
        (opened.sameData
          ? null
          : 'The game data changed after this plan was saved. It was solved again, so check the results.'),
    };
  }
  if (file) recovery = { reason: 'The saved plan could not be opened with the saved game data.', plan };
  return {
    workspace,
    planId,
    recovery,
    problem,
    draft: sample ? sampleDraft(loaded) : emptyDraft(loaded),
  };
}
async function openShared(last: Startup): Promise<Startup> {
  const { hash } = location;
  if (!hasSharedPlan(hash)) return last;
  history.replaceState(null, '', location.pathname + location.search);
  const { workspace } = last;
  const file = await fromShareHash(workspace.loaded, hash);
  if (!file)
    return {
      ...last,
      problem: 'The shared link is damaged or from a newer version of the app, so your last plan is open instead.',
    };
  try {
    const { draft, note } = openPlan(workspace, file);
    return {
      ...last,
      draft,
      planId: last.recovery ? last.planId : newId(),
      problem: ['This is a shared plan. Your own plans are still in the plan menu.', note].filter(Boolean).join(' '),
    };
  } catch (error) {
    return { ...last, problem: message(error) };
  }
}
function openPlan(
  { loaded, names }: Pick<Workspace, 'loaded' | 'names'>,
  file: PlanFile,
): { draft: PlanDraft; note: string | null } {
  const result = fromPlanFile(loaded, file);
  if (!result.ok) {
    const [first, ...rest] = result.missing.map((id) => labelFor(names, id));
    throw new Error(
      `The plan needs game data for ${file.gameVersion}. Missing here: ${first}${rest.length ? ` and ${rest.length} more` : ''}. Nothing was changed.`,
    );
  }
  return {
    draft: result.draft,
    note: result.sameData
      ? null
      : `This plan was made with other game data (${file.gameVersion}). It was solved again, so check the results.`,
  };
}
const sampleDraft = (loaded: Loaded): PlanDraft => ({
  ...defaultDraft(loaded),
  targets: [newRow('Desc_SynthPlate_C', '60'), newRow('Desc_SynthMash_C', '10')],
  supplies: [newRow('Desc_SynthPlate_C', '5')],
});
const newId = () => `${Date.now()}-${Math.random()}`;
function download(content: unknown) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([`${JSON.stringify(content, null, 2)}\n`], { type: 'application/json' }));
  link.download = 'ficsitops-plan.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
const emptyDraft = (loaded: Loaded): PlanDraft => ({ ...defaultDraft(loaded), targets: [newRow('', '10')] });
const kindLabel: Record<NodeKind, string> = {
  resource: 'Resource',
  supply: 'Supply',
  recipe: 'Recipe',
  target: 'Target',
  surplus: 'Needs an outlet',
  power: 'Power plant',
};
const noFactories: readonly KeptFactory[] = [];
const views = {
  graph: 'Graph',
  belts: 'Belts',
  floor: 'Factory floor',
  build: 'Build list',
  resources: 'Resources',
  flows: 'Flow table',
  advice: 'Advice',
} as const;
const imageViews = [
  { key: 'graph', selector: '.graph' },
  { key: 'floor', selector: '.floor' },
  { key: 'belts', selector: '.belts-view' },
] as const;
const viewIcons = {
  graph: Workflow,
  belts: Cable,
  floor: Factory,
  build: ListChecks,
  resources: Mountain,
  flows: Rows3,
  advice: Lightbulb,
};
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

function App() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [draft, setDraft] = useState<PlanDraft | null>(null);
  const [planId, setPlanId] = useState('');
  const [shown, setShown] = useState<Shown | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [wasteProblem, setWasteProblem] = useState<string | null>(null);
  const [selection, setSelection] = useState<string | null>(null);
  const [view, setView] = useState<keyof typeof views>('graph');
  const panelsRef = useRef<HTMLDivElement>(null);
  const panelWidths = usePanelWidths();
  const [saved, setSaved] = useState(true);
  const [recovery, setRecovery] = useState<Recovery | null>(null);

  useEffect(() => {
    let current = true;
    startup
      .then((opened) => {
        if (!current) return;
        setWorkspace(opened.workspace);
        setDraft(opened.draft);
        setPlanId(opened.planId);
        setProblem(opened.problem);
        setRecovery(opened.recovery);
      })
      .catch((error: unknown) => {
        if (current) setProblem(message(error));
      });
    const follow = () => {
      if (hasSharedPlan(location.hash)) location.reload();
    };
    addEventListener('hashchange', follow);
    return () => {
      current = false;
      removeEventListener('hashchange', follow);
    };
  }, []);

  useEffect(() => {
    if (!workspace || !draft || recovery) return;
    const { loaded, names, sample, id } = workspace;
    const plan = toPlanFile(loaded, draft);
    const untouched = [emptyDraft, ...(sample ? [sampleDraft] : [])].some(
      (start) => JSON.stringify(toPlanFile(loaded, start(loaded))) === JSON.stringify(plan),
    );
    save({ game: sample ? null : { dataset: loaded.dataset, names }, plan, gameId: id, planId }, !untouched).then(
      () => setSaved(true),
      () => setSaved(false),
    );
  }, [workspace, draft, planId, recovery]);

  const parsed = useMemo(() => workspace && draft && draftRequest(workspace.loaded, draft), [workspace, draft]);
  const loaded = workspace?.loaded;
  const requestKey = useMemo(() => (parsed?.request ? JSON.stringify(parsed.request) : null), [parsed]);
  useEffect(() => {
    if (!loaded || !requestKey) return;
    let current = true;
    const show = (result: FactoryResult) => {
      if (current) setShown({ loaded, requestKey, result });
    };
    planner.plan(JSON.parse(requestKey) as FactoryRequest).then(
      (result) => {
        if (result) show(result);
      },
      (error: unknown) => show({ status: 'failed', message: message(error) }),
    );
    return () => {
      current = false;
    };
  }, [loaded, requestKey, attempt]);

  const opening = useRef(Promise.resolve());
  const latest = useRef(workspace);
  useEffect(() => {
    latest.current = workspace;
  }, [workspace]);
  function chooseFiles({ target }: ChangeEvent<HTMLInputElement>) {
    const files = [...(target.files ?? [])];
    target.value = '';
    opening.current = opening.current.then(() => openFiles(files));
  }
  function show(draft: PlanDraft, id: string) {
    setDraft(draft);
    setPlanId(id);
    setSelection(null);
  }
  async function makeMost(stock: readonly RateRow[], itemId: string) {
    const start = { ...draft!, limits: stock, targets: [newRow(itemId, '1')] };
    const { request } = draftRequest(workspace!.loaded, start);
    if (!request) return { status: 'none' } as const;
    const most = await maxRate(planner.ask, request, itemId);
    if (most.status === 'found') {
      const rate = most.perMinute < 0.01 ? Number(most.perMinute.toPrecision(2)) : typedRate(most.perMinute, 'down');
      const why = `The most that ${stock.map((row) => `${row.rate} ${label(row.itemId)}`).join(' and ')} a minute can make.`;
      setDraft((previous) =>
        previous === draft ? { ...start, targets: [newRow(itemId, String(rate), why)] } : previous,
      );
      setSelection(null);
    }
    return most;
  }
  async function planFromWaste(itemId: string, perMinute: number, buildingId: string) {
    const loaded = workspace!.loaded;
    const source = loaded.powerSources.find((entry) => entry.buildingId === buildingId);
    if (source?.kind !== 'fuel') return;
    const stock = [newRow(itemId, String(typedRate(perMinute, 'down')))];
    const base: PlanDraft = {
      ...draft!,
      name: `${label(itemId)} into fuel`,
      supplies: stock,
      power: null,
      built: {},
      factories: [],
    };
    for (const { fuelItemId } of source.fuelModes) {
      const start = { ...base, targets: [newRow(fuelItemId, '1')] };
      const { request } = draftRequest(loaded, start);
      if (!request) continue;
      const without = draftRequest(loaded, { ...start, supplies: [] }).request;
      if (!without || (await maxRate(planner.ask, without, fuelItemId)).status !== 'none') continue;
      const most = await maxRate(planner.ask, request, fuelItemId);
      if (most.status !== 'found') continue;
      const made = most.perMinute < 0.01 ? Number(most.perMinute.toPrecision(2)) : typedRate(most.perMinute, 'down');
      show(
        {
          ...start,
          targets: [
            newRow(fuelItemId, String(made), `The most that ${stock[0].rate} ${label(itemId)} a minute can make.`),
          ],
        },
        newId(),
      );
      return;
    }
    setWasteProblem(`Nothing this plan can use turns ${label(itemId)} into fuel. Check the alternates and unlocks.`);
  }
  const generatorClocks = (buildingId: string): number[] => {
    const limits = workspace?.loaded.dataset.buildings[buildingId]?.clock;
    const allowed = workspace && draft && allowedBoosts(workspace.loaded, draft.completed);
    if (limits?.kind !== 'adjustable' || (allowed && !allowed.has('overclock'))) return [];
    return Array.from({ length: limits.maxShards + 1 }, (_, shards) =>
      Math.min(limits.ratio.max, limits.withoutShardsMax + shards * limits.incrementPerShard),
    );
  };
  const setMachine = (recipeId: string, part: MachineSettings) =>
    edit({ machines: { ...draft!.machines, [recipeId]: { ...draft!.machines[recipeId], ...part } } });
  async function saveImages(keys: readonly string[]) {
    const before = view;
    const name =
      (draft?.name || 'ficsitops-plan')
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-|-$/g, '')
        .toLowerCase() || 'ficsitops-plan';
    try {
      for (const key of keys) {
        const target = imageViews.find((entry) => entry.key === key)!;
        flushSync(() => setView(target.key));
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const element = document.querySelector<HTMLElement>(target.selector);
        if (!element) throw new Error(`Nothing to draw for ${key}`);
        const [width, height] = [element.scrollWidth, element.scrollHeight];
        const pixelRatio = Math.min(2, 16_000 / Math.max(width, height));
        const url = await toPng(element, {
          width,
          height,
          pixelRatio,
          backgroundColor: '#10151a',
          style: {
            transform: 'none',
            overflow: 'visible',
            height: `${height}px`,
            width: `${width}px`,
            maxHeight: 'none',
          },
        });
        const link = document.createElement('a');
        link.href = url;
        link.download = `${name}-${views[target.key].toLowerCase().replaceAll(' ', '-')}.png`;
        link.click();
      }
    } finally {
      flushSync(() => setView(before));
    }
  }
  async function openFiles(files: readonly File[]) {
    const workspace = latest.current;
    try {
      const { dataset, names, plan: planFile } = await readFiles(files);
      if (dataset === undefined && !names && planFile === undefined) return;
      const file = planFile === undefined ? null : planFileSchema.safeParse(planFile);
      if (file && !file.success)
        throw new Error('The plan file is damaged or from a newer version of the app. Nothing was changed.');
      const loaded = dataset === undefined ? workspace?.loaded : await planner.load(dataset);
      if (!loaded) return;
      if (!loaded.ok) {
        setAttempt((previous) => previous + 1);
        const [first] = loaded.diagnostics;
        const more = loaded.diagnostics.length - 1;
        throw new Error(
          `This game data was rejected. ${first.path}: ${first.message}${more ? ` (and ${more} more)` : ''}`,
        );
      }
      const notes: string[] = [];
      const matches = names?.datasetId === loaded.dataset.datasetId;
      if (names && !matches) notes.push('The names file belongs to different game data, so it was not used.');
      const usedNames = matches ? names! : dataset === undefined ? (workspace?.names ?? null) : null;
      let opened: PlanDraft | null = dataset === undefined ? null : emptyDraft(loaded);
      if (file) {
        try {
          const { draft, note } = openPlan({ loaded, names: usedNames }, file.data);
          opened = draft;
          if (note) notes.push(note);
        } catch (error) {
          if (dataset !== undefined && workspace) {
            await planner.load(workspace.loaded.dataset);
            setAttempt((previous) => previous + 1);
          }
          throw error;
        }
      }
      if (dataset !== undefined || matches) {
        latest.current = {
          loaded,
          names: usedNames,
          sample: dataset === undefined ? workspace!.sample : false,
          id: newId(),
        };
        setWorkspace(latest.current);
      }
      if (opened) show(opened, newId());
      setProblem(notes.join(' ') || null);
    } catch (error) {
      setProblem(message(error));
    }
  }

  const answered = shown !== null && shown.loaded === loaded && shown.requestKey === requestKey;
  const updating = requestKey !== null && !answered;
  const plan =
    shown && requestKey !== null && shown.loaded === loaded && shown.result.status === 'optimal' ? shown.result : null;
  const graph = useMemo(
    () =>
      shown?.result.status === 'optimal'
        ? planGraph(shown.result, JSON.parse(shown.requestKey) as FactoryRequest, shown.loaded.operations)
        : null,
    [shown],
  );
  const stages = useMemo(() => (graph ? buildStages(graph) : []), [graph]);
  const kept = draft?.factories ?? noFactories;
  const factories = useMemo(() => {
    if (!graph || shown?.result.status !== 'optimal') return [];
    const machinesOf = new Map(shown.result.machines.map((row) => [recipeNode(row), row.machines]));
    return kept.length
      ? keptFactories(graph, machinesOf, kept)
      : suggestFactories(graph, machinesOf, (itemId) => shown.loaded.dataset.items[itemId]?.unit !== 'm3');
  }, [graph, shown, kept]);
  const completed = draft?.completed ?? null;
  const carriers = useMemo(() => (loaded ? availableCarriers(loaded, completed) : null), [loaded, completed]);
  const overloaded = useMemo(
    () =>
      shown?.result.status === 'optimal' && shown.loaded === loaded && carriers
        ? overloadedMachines(shown.result, JSON.parse(shown.requestKey) as FactoryRequest, shown.loaded, carriers)
        : [],
    [shown, loaded, carriers],
  );
  const speedRows = useMemo(() => {
    if (shown?.result.status !== 'optimal' || shown.loaded !== loaded) return [];
    const allowed = allowedBoosts(shown.loaded, completed);
    return speedChoices(shown.loaded, JSON.parse(shown.requestKey) as FactoryRequest, shown.result, {
      overclock: !allowed || allowed.has('overclock'),
      amplification: !allowed || allowed.has('amplification'),
    });
  }, [shown, loaded, completed]);
  const selected = plan && graph ? graph.nodes.find(({ id }) => id === selection) : undefined;
  const trace = useMemo(() => (selected && graph ? traceNode(graph.flows, selected.id) : null), [graph, selected]);
  const choices = useMemo(() => {
    if (!workspace) return null;
    const { dataset } = workspace.loaded;
    const recipes = plannableRecipes(workspace.loaded);
    const list = (ids: Iterable<string>) =>
      [...ids]
        .map((id) => ({ id, label: labelFor(workspace.names, id) }))
        .sort((a, b) => a.label.localeCompare(b.label));
    return {
      made: list(new Set(recipes.flatMap(({ outputs }) => outputs.map(({ itemId }) => itemId)))),
      items: list(Object.keys(dataset.items)),
      resources: list(Object.keys(dataset.items).filter((id) => dataset.items[id].resource)),
      recipes: list(recipes.map(({ recipeId }) => recipeId)),
      alternates: new Set(recipes.filter(({ variant }) => variant === 'alternate').map(({ recipeId }) => recipeId)),
      groups: groupRecipes(
        recipes,
        new Set(recipes.filter(({ variant }) => variant === 'alternate').map(({ recipeId }) => recipeId)),
        (id) => labelFor(workspace.names, id),
      ),
    };
  }, [workspace]);

  function keepFactories(groups: readonly FactoryGroup[]) {
    const recipeOf = new Map(
      graph?.nodes.filter(({ kind }) => kind === 'recipe').map((node) => [node.id, node.entityId]),
    );
    edit({
      factories: groups
        .map((group) => ({
          name: group.name ?? label(group.itemId),
          recipes: group.nodes.flatMap((id) => (recipeOf.has(id) ? [recipeOf.get(id)!] : [])),
        }))
        .filter(({ recipes }) => recipes.length > 0),
    });
  }
  function moveRecipe(recipeId: string, to: string) {
    const moved = factories.map((group) => ({
      ...group,
      nodes: group.nodes.filter((id) => graph?.nodes.find((node) => node.id === id)?.entityId !== recipeId),
    }));
    const node = graph!.nodes.find((each) => each.kind === 'recipe' && each.entityId === recipeId)!;
    if (to === 'new')
      moved.push({
        id: 'new',
        itemId: '',
        name: label(recipeId).replace(/^Alternate: /, ''),
        nodes: [node.id],
        machines: 0,
        imports: [],
        exports: [],
      });
    else moved.find((group) => group.id === to)?.nodes.push(node.id);
    keepFactories(moved);
  }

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
  function setupSteps(): SetupStep[] {
    if (!workspace || !draft || !parsed || !choices) return [];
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
            caps={nodeCaps(workspace.loaded, draft.completed, draft.nodes)}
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

  const leftovers = plan ? plan.surplus.filter(({ perMinute }) => perMinute >= 0.01) : [];
  const progress = plan && draft && buildProgress(plan.machines, draft.built);
  const unplaced = draft ? unplacedCounts(draft.built) : [];
  const materials =
    plan && draft && workspace && remainingMaterials(plan.machines, draft.built, workspace.loaded.dataset);
  function setBuilt(row: MachineRow, count: number) {
    edit({ built: withBuilt(draft!.built, row, Math.max(0, Math.floor(count) || 0)) });
  }

  const label = (id: string) => labelFor(workspace?.names ?? null, id);
  const unitOf = (itemId: string) => (workspace?.loaded.dataset.items[itemId]?.unit === 'm3' ? 'm³/min' : '/min');
  const rate = (itemId: string, perMinute: number) => `${amount(perMinute)} ${unitOf(itemId)}`;
  function carriedBy(itemId: string, perMinute: number) {
    const line = linesFor(carriers![loaded!.dataset.items[itemId].unit], perMinute);
    if (!line) return completed ? 'None unlocked' : 'Unknown';
    return line.lines === 1 ? label(line.buildingId) : `${number(line.lines)} × ${label(line.buildingId)}`;
  }
  const select = (id: string) => setSelection((previous) => (previous === id ? null : id));
  const edit = (part: Partial<PlanDraft>) => setDraft((previous) => previous && { ...previous, ...part });
  function applyOutlet({ itemId: leftover, recipeId, makes }: Outlet) {
    const listed = makes && draft!.targets.find(({ itemId }) => itemId === makes.itemId);
    const targets = !makes
      ? draft!.targets
      : listed
        ? draft!.targets.map((row) =>
            row === listed ? { ...row, rate: String(typedRate(Number(row.rate) + makes.perMinute, 'down')) } : row,
          )
        : [
            ...draft!.targets,
            newRow(
              makes.itemId,
              String(typedRate(makes.perMinute, 'down')),
              `Uses up the leftover ${label(leftover)}, so it has somewhere to go. Rounded down to two decimals, which can leave a trace of it.`,
            ),
          ];
    edit({ recipeIds: new Set([...draft!.recipeIds, recipeId]), targets });
  }
  const machineRow = (nodeId: string) => plan!.machines.find((row) => recipeNode(row) === nodeId)!;
  function describe({ kind, entityId, id }: PlanNode) {
    if (kind === 'recipe') {
      const { machines, buildingId } = machineRow(id);
      return { label: label(entityId), kind: kindLabel.recipe, detail: `${number(machines)} × ${label(buildingId)}` };
    }
    const total = graph!.flows.reduce(
      (sum, { from, to, perMinute }) => (from === id || to === id ? sum + perMinute : sum),
      0,
    );
    if (kind === 'power')
      return { label: label(entityId), kind: kindLabel.power, detail: `${number(generatorsOf(entityId))} generators` };
    return { label: label(entityId), kind: kindLabel[kind], detail: rate(entityId, total) };
  }
  const formOf = (itemId: string) => shown!.loaded.dataset.items[itemId].form;
  const generatorsOf = (buildingId: string) =>
    (plan?.plant?.sources ?? [])
      .filter((source) => source.buildingId === buildingId)
      .reduce((sum, { generators }) => sum + generators, 0);
  const nodeIcon = ({ kind, entityId, buildingId }: PlanNode) =>
    kind === 'recipe' || kind === 'power' ? (
      <MachineIcon buildingId={buildingId ?? entityId} />
    ) : (
      <ItemIcon form={formOf(entityId)} surplus={kind === 'surplus'} />
    );
  const powerChoices = workspace
    ? workspace.loaded.powerSources
        .flatMap((source) =>
          source.kind !== 'fuel'
            ? []
            : source.fuelModes.map(({ fuelItemId }) => ({ buildingId: source.buildingId, fuelItemId })),
        )
        .filter(({ buildingId }) => !completed || unlockedParts(workspace.loaded, completed).buildings.has(buildingId))
    : [];
  const highestClock = (recipeId: string) => parsed?.request?.machines?.[recipeId]?.maxClockRatio ?? 1;
  function headline(node: PlanNode) {
    if (node.kind !== 'recipe') return describe(node).detail;
    const { itemId } = shown!.loaded.operations.find((operation) => recipeNode(operation) === node.id)!.outputs[0];
    return rate(
      itemId,
      graph!.flows.reduce(
        (sum, flow) => (flow.from === node.id && flow.itemId === itemId ? sum + flow.perMinute : sum),
        0,
      ),
    );
  }
  const nodeName = (id: string) => {
    const node = graph!.nodes.find((candidate) => candidate.id === id)!;
    return node.kind === 'recipe'
      ? label(node.entityId)
      : `${label(node.entityId)} (${kindLabel[node.kind].toLowerCase()})`;
  };

  return (
    <>
      <a href="#workspace" className="skip-link">
        Skip to workspace
      </a>
      <header className="masthead">
        <Wordmark />
        <div className="plan-title">
          <h1 className="visually-hidden">Production plan</h1>
          {workspace && draft && !recovery && (
            <PlansMenu
              planId={planId}
              name={draft.name}
              title={planTitle(draft.name, draft.targets, label)}
              gameVersion={workspace.loaded.dataset.game.version}
              label={label}
              onRename={(name) => edit({ name })}
              onNew={() => {
                show(emptyDraft(workspace.loaded), newId());
                setProblem(null);
              }}
              onDelete={() => {
                void removePlan(planId).catch(() => undefined);
                show(emptyDraft(workspace.loaded), newId());
              }}
              onOpen={(id, file) => {
                try {
                  const { draft, note } = openPlan(workspace, file);
                  show(draft, id);
                  setProblem(note);
                } catch (error) {
                  setProblem(message(error));
                }
              }}
            />
          )}
          {workspace && (
            <span className="data-label" data-sample={workspace.sample}>
              {workspace.sample ? 'Sample data' : `Satisfactory ${workspace.loaded.dataset.game.version}`}
            </span>
          )}
        </div>
        <div className="plan-actions">
          <label className="button primary">
            <FolderOpen size={16} aria-hidden="true" />
            Import plan
            <input
              className="visually-hidden"
              type="file"
              accept=".json,application/json"
              multiple
              onChange={chooseFiles}
            />
          </label>
          {workspace && draft && (
            <>
              <SharePanel
                makeLink={async () =>
                  location.origin + location.pathname + (await toShareHash(workspace.loaded, draft))
                }
              />
              <ExportPanel
                views={graph ? imageViews.map(({ key }) => ({ key, label: views[key] })) : []}
                onPlanFile={() => download(toPlanFile(workspace.loaded, draft))}
                onImages={saveImages}
              />
              <button
                className="button"
                onClick={() => {
                  edit(emptyDraft(workspace.loaded));
                  setSelection(null);
                }}
              >
                <Trash2 size={16} aria-hidden="true" />
                Clear plan
              </button>
            </>
          )}
        </div>
      </header>
      <main id="workspace" className="workspace">
        {problem && (
          <p className="notice" role="alert">
            {problem}
          </p>
        )}
        {recovery && (
          <div className="notice" role="alert">
            <p>{recovery.reason} Changes are not being saved in this browser, so nothing is saved over it.</p>
            <div className="plan-actions">
              {recovery.plan !== undefined && (
                <button className="quiet" onClick={() => download(recovery.plan)}>
                  Export the saved plan
                </button>
              )}
              <button className="quiet" onClick={() => setRecovery(null)}>
                Replace it with this plan
              </button>
            </div>
          </div>
        )}
        {!recovery && !saved && (
          <p className="notice" role="status">
            Changes are not being saved in this browser. Export the plan to keep it.
          </p>
        )}
        {workspace && !workspace.sample && !workspace.names && (
          <p className="notice">Showing internal IDs. Open the matching names.json to see item names.</p>
        )}
        {workspace && draft && parsed && choices && (
          <div className="panels" ref={panelsRef} style={panelWidths.style}>
            <aside className="panel plan" aria-labelledby="setup-heading">
              <SetupPanel steps={setupSteps()} />
            </aside>
            <ResizeHandle
              side="setup"
              label="Resize plan setup"
              width={panelWidths.widths.setup}
              grid={panelsRef}
              onResize={(width) => panelWidths.save('setup', width)}
            />
            <section className="panel visual" aria-labelledby="flow-heading">
              <div className="panel-heading">
                <h2 id="flow-heading">
                  Result{' '}
                  <span className="updating" role="status">
                    {updating && (plan ? 'Updating. This is the previous plan.' : 'Working out the plan.')}
                  </span>
                </h2>
                <div className="view-switch" role="group" aria-label="Result view">
                  {(Object.keys(views) as (keyof typeof views)[]).map((key) => {
                    const Icon = viewIcons[key];
                    return (
                      <button key={key} aria-pressed={view === key} onClick={() => transition(() => setView(key))}>
                        <Icon size={15} aria-hidden="true" />
                        {views[key]}
                      </button>
                    );
                  })}
                </div>
              </div>
              {!parsed.request &&
                (parsed.problems.size ? (
                  <p className="hint">Fix the highlighted rates to update the plan.</p>
                ) : (
                  <EmptyPlan />
                ))}
              {answered && shown.result.status !== 'optimal' && (
                <div className="notice" role="status">
                  {shown.result.status === 'infeasible' ? (
                    <>
                      <p>
                        This plan is not possible with the current recipes, unlocks, supplies, limits and resource
                        nodes.
                      </p>
                      <ul>
                        {shown.result.unmet.map(({ itemId, requestedPerMinute, achievablePerMinute }) => (
                          <li key={itemId}>
                            {label(itemId)}: {rate(itemId, achievablePerMinute)} of {rate(itemId, requestedPerMinute)}
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <p>
                      {shown.result.status === 'invalid'
                        ? shown.result.diagnostics[0].message
                        : `The plan could not be solved. ${shown.result.message}`}
                    </p>
                  )}
                </div>
              )}
              {parsed.request && plan && graph && (
                <div className="result" aria-busy={updating}>
                  <dl className="totals">
                    <div>
                      <dt>
                        <Factory size={15} aria-hidden="true" />
                        Machines
                      </dt>
                      <dd>{number(plan.totals.machines)}</dd>
                    </div>
                    <div>
                      <dt>
                        <Zap size={15} aria-hidden="true" />
                        Power, all running
                      </dt>
                      <dd>
                        {plan.totals.averageMw === null
                          ? `up to ${number(plan.totals.maxMw, 1)}`
                          : number(plan.totals.averageMw, 1)}{' '}
                        MW
                      </dd>
                    </div>
                    {(
                      [
                        ['shards', 'Power Shards', Gem],
                        ['somersloops', 'Somersloops', Orbit],
                      ] as const
                    ).map(([kind, name, Icon]) => {
                      const owned = draft.have[kind];
                      return (
                        <div key={kind} data-over={owned !== null && plan.totals[kind] > owned ? '' : undefined}>
                          <dt>
                            <Icon size={15} aria-hidden="true" />
                            {name}
                          </dt>
                          <dd>
                            {number(plan.totals[kind])}
                            {owned !== null && <small> of {number(owned)}</small>}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                  {(['shards', 'somersloops'] as const).some(
                    (kind) => draft.have[kind] !== null && plan.totals[kind] > draft.have[kind]!,
                  ) && (
                    <p className="notice">
                      <Gem size={16} aria-hidden="true" />
                      <span>
                        This plan needs{' '}
                        {(['shards', 'somersloops'] as const)
                          .filter((kind) => draft.have[kind] !== null && plan.totals[kind] > draft.have[kind]!)
                          .map(
                            (kind) =>
                              `${number(plan.totals[kind] - draft.have[kind]!)} more ${kind === 'shards' ? 'Power Shards' : 'Somersloops'}`,
                          )
                          .join(' and ')}{' '}
                        than you have.
                      </span>
                    </p>
                  )}
                  {plan.plant && (
                    <p className="notice">
                      <Zap size={16} aria-hidden="true" />
                      <span>
                        {plan.plant.sources
                          .filter(({ generators }) => generators > 0)
                          .map(
                            (source) =>
                              `${number(source.generators)} × ${label(source.buildingId)}${source.clock === 1 ? '' : ` at ${number(source.clock * 100)}%`} burning ${label(source.fuelItemId)}`,
                          )
                          .join(' and ') || 'No generators'}{' '}
                        make {number(plan.plant.capacityMw, 1)} MW for a peak of {number(plan.plant.peakMw, 1)} MW,
                        burning{' '}
                        {plan.plant.burns
                          .map(({ itemId, perMinute }) => `${rate(itemId, perMinute)} of ${label(itemId)}`)
                          .join(' and ')}
                        .
                        {(plan.plant.waterExtractors > 0 || plan.plant.mining.length > 0) &&
                          ` The peak includes ${[
                            ...(plan.plant.waterExtractors > 0
                              ? [
                                  `${number(plan.plant.waterExtractors)} Water Extractor${plan.plant.waterExtractors === 1 ? '' : 's'}`,
                                ]
                              : []),
                            ...[...new Set(plan.plant.mining.map(({ buildingId }) => buildingId))].map((buildingId) => {
                              const rows = plan.plant!.mining.filter((row) => row.buildingId === buildingId);
                              const count = rows.reduce((sum, row) => sum + row.count, 0);
                              return `${number(count)} × ${label(buildingId)} (${number(
                                rows.reduce((sum, row) => sum + row.mw, 0),
                                1,
                              )} MW)`;
                            }),
                          ].join(', ')}, counted on normal nodes at 100%.`}
                        {plan.plant.leftOut.length > 0 && ` Not counted: ${plan.plant.leftOut.map(label).join(', ')}.`}
                        {plan.plant.waste
                          .map(
                            ({ itemId, perMinute }) =>
                              ` The plants leave ${rate(itemId, perMinute)} of ${label(itemId)}, ${number(perMinute * 60, 0)} an hour. It cannot be sunk or trashed, so it needs storage, or a plan that turns it into the next fuel.`,
                          )
                          .join('')}
                        {plan.plant.sources.flatMap(({ buildingId, waste }) =>
                          waste.map(({ itemId, perMinute }) => (
                            <button
                              key={itemId}
                              type="button"
                              className="quiet"
                              onClick={() => {
                                setWasteProblem(null);
                                void planFromWaste(itemId, perMinute, buildingId);
                              }}
                            >
                              Plan the next fuel from {label(itemId)}
                            </button>
                          )),
                        )}
                        {wasteProblem && <span role="alert"> {wasteProblem}</span>}
                        {(() => {
                          const storage = storageAdvice(shown!.loaded, plan);
                          return (
                            storage &&
                            ` Machines with changing power bring the average down to ${number(storage.averageMw, 1)} MW. With ${number(storage.storages)} Power Storage to cover their swings, ${number(storage.generatorsForAverage)} × ${label(plan.plant!.buildingId)} would do instead of ${number(storage.generatorsForPeak)}.`
                          );
                        })()}
                      </span>
                    </p>
                  )}
                  {plan.totals.unknownPower.length > 0 && (
                    <p className="notice">
                      Power is not known for {plan.totals.unknownPower.map(label).join(', ')}, so the total leaves it
                      out.
                    </p>
                  )}
                  {leftovers.length > 0 && (
                    <details className="notice">
                      <summary>
                        <Recycle size={16} aria-hidden="true" />
                        <span>These by-products need an outlet, or production will stop</span>
                        <b>{leftovers.length}</b>
                      </summary>
                      <ul>
                        {leftovers.map(({ itemId, perMinute, sink }) => (
                          <li key={itemId}>
                            {label(itemId)}: {rate(itemId, perMinute)}
                            {itemId in EXPLORATION_SINK
                              ? ', accepted by the AWESOME Sink on its DNA track'
                              : sink === 'allowed'
                                ? ', accepted by the AWESOME Sink'
                                : sink === 'blocked'
                                  ? ', not accepted by the AWESOME Sink'
                                  : ''}
                          </li>
                        ))}
                      </ul>
                      <button className="quiet" onClick={() => transition(() => setView('advice'))}>
                        Find a use for them
                      </button>
                    </details>
                  )}
                  {overloaded.length > 0 && (
                    <details className="notice">
                      <summary>
                        <TriangleAlert size={16} aria-hidden="true" />
                        <span>
                          Single machines here move more of an item than one available belt or pipe is rated for
                        </span>
                        <b>{overloaded.length}</b>
                      </summary>
                      <p>They may need parallel connections or a lower clock:</p>
                      <ul>
                        {overloaded.map(({ recipeId, buildingId, itemId, side, perMinute, carrierId }) => (
                          <li key={`${recipeId}/${buildingId}/${side}/${itemId}`}>
                            {label(recipeId)}: each {label(buildingId)} {side === 'inputs' ? 'takes' : 'makes'}{' '}
                            {rate(itemId, perMinute)} of {label(itemId)}, more than one {label(carrierId)} is rated for
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {view === 'graph' && (
                    <GraphView
                      graph={graph}
                      trace={trace}
                      selection={selected?.id ?? null}
                      describe={describe}
                      icon={nodeIcon}
                      formOf={formOf}
                      machineName={label}
                      factories={factories}
                      kept={kept.length > 0}
                      itemName={label}
                      rate={({ perMinute }) => amount(perMinute)}
                      onKeep={() => keepFactories(factories)}
                      onSuggest={() => edit({ factories: [] })}
                      onRename={(id, name) =>
                        keepFactories(factories.map((group) => (group.id === id ? { ...group, name } : group)))
                      }
                      onSelect={select}
                    />
                  )}
                  {view === 'build' && progress && materials && (
                    <>
                      <div className="build-head">
                        <h3>Factory construction</h3>
                        <strong>{Math.floor((progress.builtMachines / progress.machines) * 100)}%</strong>
                        {progress.builtMachines > 0 && (
                          <button
                            className="quiet"
                            onClick={() => {
                              if (confirm('Clear everything marked as built in this plan?')) edit({ built: {} });
                            }}
                          >
                            Reset
                          </button>
                        )}
                      </div>
                      <progress
                        className="build-bar"
                        aria-label="Machines built"
                        max={progress.machines}
                        value={progress.builtMachines}
                      />
                      <dl className="totals" aria-label="Build progress">
                        <div>
                          <dt>Recipes finished</dt>
                          <dd>
                            {number(progress.finishedRows)} of {number(progress.rows)}
                          </dd>
                        </div>
                        <div>
                          <dt>Machines built</dt>
                          <dd>
                            {number(progress.builtMachines)} of {number(progress.machines)}
                          </dd>
                        </div>
                      </dl>
                      {unplaced.length > 0 && (
                        <div className="notice">
                          <p>
                            This plan was saved without the building for these counts, so they are not used. Enter them
                            again to count them:
                          </p>
                          <ul>
                            {unplaced.map(([recipeId, count]) => (
                              <li key={recipeId}>
                                {label(recipeId)}: {number(count)}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <BuildTable
                        stages={stages.map(({ stage, title, nodes }) => ({
                          stage,
                          title,
                          rows: nodes.map(({ id }) => machineRow(id)),
                        }))}
                        factories={factories.map((group) => ({
                          key: group.id,
                          title: `${group.name ?? label(group.itemId)} · ${number(group.machines)} machines`,
                          rows: group.nodes
                            .filter((id) => graph.nodes.some((node) => node.id === id && node.kind === 'recipe'))
                            .map((id) => machineRow(id)),
                        }))}
                        exact={(row) =>
                          plan.operations.find((operation) => recipeNode(operation) === recipeNode(row))!
                            .machineEquivalents / highestClock(row.recipeId)
                        }
                        highest={(row) => highestClock(row.recipeId)}
                        built={draft.built}
                        traced={(row) => trace?.nodes.has(recipeNode(row))}
                        label={label}
                        onSelect={(row) => select(recipeNode(row))}
                        onBuilt={setBuilt}
                      />
                      <section className="materials" aria-labelledby="materials-heading">
                        <h3 id="materials-heading">Materials for the machines left to build</h3>
                        {materials.items.length > 0 ? (
                          <ul>
                            {materials.items
                              .map((item) => ({ ...item, name: label(item.itemId) }))
                              .sort((a, b) => a.name.localeCompare(b.name))
                              .map(({ itemId, name, amount: count }) => (
                                <li key={itemId}>
                                  {name}
                                  <span>{number(count)}</span>
                                </li>
                              ))}
                          </ul>
                        ) : (
                          materials.unknown.length === 0 && <p>Everything is built.</p>
                        )}
                        {materials.unknown.length > 0 && (
                          <p>
                            Not included, because the cost is not certain: {materials.unknown.map(label).join(', ')}.
                          </p>
                        )}
                        <p>Belts, pipes, power lines, miners and generators are not included.</p>
                      </section>
                    </>
                  )}
                  {view === 'floor' && carriers && (
                    <FloorView
                      factories={factories}
                      nodes={graph.nodes}
                      flows={graph.flows}
                      machinesOf={(id) => machineRow(id).machines}
                      exactOf={(id) =>
                        plan!.operations.find((row) => recipeNode(row) === id)!.machineEquivalents /
                        highestClock(graph.nodes.find((node) => node.id === id)!.entityId)
                      }
                      belts={carriers.item}
                      pipes={carriers.m3}
                      isSolid={(itemId) => shown!.loaded.dataset.items[itemId]?.unit !== 'm3'}
                      isGas={(itemId) => shown!.loaded.dataset.items[itemId]?.form === 'gas'}
                      stackOf={(itemId) => shown!.loaded.dataset.items[itemId]?.stackSize}
                      label={label}
                      onSelect={select}
                    />
                  )}
                  {view === 'belts' && carriers && (
                    <BeltsView
                      stages={stages}
                      flows={graph.flows}
                      plants={graph.nodes
                        .filter(({ kind }) => kind === 'power')
                        .map((node) => ({ node, generators: generatorsOf(node.entityId) }))}
                      machinesOf={(id) => machineRow(id).machines}
                      exactOf={(id) =>
                        plan!.operations.find((row) => recipeNode(row) === id)!.machineEquivalents /
                        highestClock(graph.nodes.find((node) => node.id === id)!.entityId)
                      }
                      belts={carriers.item}
                      pipes={carriers.m3}
                      isSolid={(itemId) => shown!.loaded.dataset.items[itemId]?.unit !== 'm3'}
                      isGas={(itemId) => shown!.loaded.dataset.items[itemId]?.form === 'gas'}
                      stackOf={(itemId) => shown!.loaded.dataset.items[itemId]?.stackSize}
                      label={label}
                      onSelect={select}
                    />
                  )}
                  {view === 'resources' && (
                    <div className="table-scroll" role="region" aria-label="Resources" tabIndex={0}>
                      <table>
                        <caption className="visually-hidden">Raw resources and supplies the plan uses</caption>
                        <thead>
                          <tr>
                            <th scope="col">Resource</th>
                            <th scope="col">Needed</th>
                            <th scope="col">Belt or pipe</th>
                            <th scope="col">Goes to</th>
                          </tr>
                        </thead>
                        <tbody>
                          {graph.nodes
                            .filter(({ kind }) => kind === 'resource' || kind === 'supply')
                            .map((node) => {
                              const flows = graph.flows.filter(({ from }) => from === node.id);
                              const total = flows.reduce((sum, { perMinute }) => sum + perMinute, 0);
                              return (
                                <tr key={node.id} data-traced={trace?.nodes.has(node.id)}>
                                  <th scope="row">
                                    <button className="link" onClick={() => select(node.id)}>
                                      {nodeName(node.id)}
                                    </button>
                                  </th>
                                  <td>{rate(node.entityId, total)}</td>
                                  <td>{carriedBy(node.entityId, total)}</td>
                                  <td>
                                    <ul className="allocation">
                                      {flows.map((flow) => (
                                        <li key={flow.id}>
                                          <span>{nodeName(flow.to)}</span>
                                          <span>{rate(flow.itemId, flow.perMinute)}</span>
                                          <i style={{ inlineSize: `${(flow.perMinute / total) * 100}%` }} />
                                        </li>
                                      ))}
                                    </ul>
                                  </td>
                                </tr>
                              );
                            })}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {view === 'advice' && (
                    <AdvicePanel
                      key={shown!.requestKey}
                      loaded={shown!.loaded}
                      request={JSON.parse(shown!.requestKey) as FactoryRequest}
                      plan={plan}
                      unlocked={completed && unlockedParts(shown!.loaded, completed).recipes}
                      label={label}
                      ask={planner.ask}
                      onUseRecipe={(id) => edit({ recipeIds: new Set([...draft.recipeIds, id]) })}
                      onSomersloops={(id, somersloops) => setMachine(id, { somersloops })}
                      onClock={(id, maxClockRatio) => setMachine(id, { maxClockRatio })}
                      have={draft.have}
                      onHave={(have) => edit({ have })}
                    >
                      {leftovers.length > 0 && (
                        <OutletPanel
                          loaded={shown!.loaded}
                          request={JSON.parse(shown!.requestKey) as FactoryRequest}
                          plan={{ ...plan, surplus: leftovers }}
                          unlocked={completed && unlockedParts(shown!.loaded, completed).recipes}
                          label={label}
                          rate={rate}
                          ask={planner.ask}
                          onUse={applyOutlet}
                        />
                      )}
                    </AdvicePanel>
                  )}
                  {view === 'flows' && (
                    <div className="table-scroll" role="region" aria-label="Flow table" tabIndex={0}>
                      <table className="flow-table">
                        <caption className="visually-hidden">Material flows in the plan</caption>
                        <thead>
                          <tr>
                            <th scope="col">From</th>
                            <th scope="col">To</th>
                            <th scope="col">Item</th>
                            <th scope="col">Rate</th>
                            <th scope="col">Belt or pipe</th>
                          </tr>
                        </thead>
                        <tbody>
                          {graph.flows.map((flow) => (
                            <tr key={flow.id} data-traced={trace?.flows.has(flow.id)}>
                              <th scope="row">{nodeName(flow.from)}</th>
                              <td>{nodeName(flow.to)}</td>
                              <td>{label(flow.itemId)}</td>
                              <td>{rate(flow.itemId, flow.perMinute)}</td>
                              <td>{carriedBy(flow.itemId, flow.perMinute)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <p className="hint">
                        Each row is sized as if it had its own belt or pipe at full speed. Flows that share one need
                        more.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </section>
            <ResizeHandle
              side="inspector"
              label="Resize inspector"
              width={panelWidths.widths.inspector}
              grid={panelsRef}
              onResize={(width) => panelWidths.save('inspector', width)}
            />
            <aside className="panel inspector" data-empty={!selected} aria-labelledby="inspector-heading">
              <div className="panel-heading">
                <h2 id="inspector-heading">
                  <Crosshair size={16} aria-hidden="true" />
                  Inspector
                </h2>
                {selected && (
                  <button className="clear" onClick={() => setSelection(null)}>
                    <X size={14} aria-hidden="true" />
                    Clear
                  </button>
                )}
              </div>
              <div className="inspector-content" key={selected?.id ?? 'none'}>
                {selected && graph ? (
                  <>
                    <div
                      className="inspector-title"
                      data-kind={selected.kind}
                      data-machine={selected.buildingId && machineKey(selected.buildingId)}
                    >
                      <span className="node-icon">{nodeIcon(selected)}</span>
                      <div>
                        <h3>{label(selected.entityId)}</h3>
                        <p>
                          {selected.kind === 'recipe'
                            ? `${label(selected.buildingId!)} · ${choices.alternates.has(selected.entityId) ? 'Alternate' : 'Standard'} recipe`
                            : kindLabel[selected.kind]}
                        </p>
                      </div>
                      <strong>{headline(selected)}</strong>
                    </div>
                    {selected.kind === 'recipe' && (
                      <MachineCard
                        row={machineRow(selected.id)}
                        highest={highestClock(selected.entityId)}
                        exact={
                          plan!.operations.find((row) => recipeNode(row) === selected.id)!.machineEquivalents /
                          highestClock(selected.entityId)
                        }
                      />
                    )}
                    {selected.kind === 'recipe' && (factories.length > 1 || kept.length > 0) && (
                      <div className="machine-controls factory-pick">
                        <label htmlFor="factory-pick">Factory</label>
                        <select
                          id="factory-pick"
                          value={factories.find(({ nodes }) => nodes.includes(selected.id))?.id ?? ''}
                          onChange={(event) => moveRecipe(selected.entityId, event.target.value)}
                        >
                          {factories.map((group) => (
                            <option key={group.id} value={group.id}>
                              {group.name ?? label(group.itemId)}
                            </option>
                          ))}
                          <option value="new">New factory</option>
                        </select>
                      </div>
                    )}
                    {selected.kind === 'recipe' && (
                      <MachineControls
                        operation={workspace.loaded.operations.find(
                          (operation) => recipeNode(operation) === selected.id,
                        )!}
                        settings={draft.machines[selected.entityId] ?? {}}
                        inherited={settingsFor(
                          workspace.loaded.operations.find((operation) => recipeNode(operation) === selected.id)!,
                          draft.speed,
                          undefined,
                          allowedBoosts(workspace.loaded, draft.completed),
                        )}
                        onChange={(settings) =>
                          edit({ machines: { ...draft.machines, [selected.entityId]: settings } })
                        }
                      />
                    )}
                    {selected.kind === 'recipe' && (
                      <ClockSimulator
                        key={selected.id}
                        operation={workspace.loaded.operations.find(
                          (operation) => recipeNode(operation) === selected.id,
                        )!}
                        row={machineRow(selected.id)}
                        cyclesPerMinute={
                          plan!.operations.find((row) => recipeNode(row) === selected.id)!.cyclesPerMinute
                        }
                        settings={draft.machines[selected.entityId] ?? {}}
                        mode={draft.clocks}
                        onUse={(maxClockRatio) => setMachine(selected.entityId, { maxClockRatio })}
                      />
                    )}
                    {(
                      [
                        ['Receives', 'to', 'from'],
                        ['Sends', 'from', 'to'],
                      ] as const
                    ).map(([title, near, far]) => {
                      const rows = graph.flows.filter((flow) => flow[near] === selected.id);
                      const total = (item: string) =>
                        rows.reduce((sum, { itemId, perMinute }) => (itemId === item ? sum + perMinute : sum), 0);
                      return (
                        rows.length > 0 && (
                          <section key={title}>
                            <h4>{title}</h4>
                            <ul className="allocation">
                              {rows.map((flow) => (
                                <li key={flow.id}>
                                  <span>
                                    {label(flow.itemId)}
                                    <small>
                                      {far} {nodeName(flow[far])}
                                    </small>
                                  </span>
                                  <span>{rate(flow.itemId, flow.perMinute)}</span>
                                  <i style={{ inlineSize: `${(flow.perMinute / total(flow.itemId)) * 100}%` }} />
                                </li>
                              ))}
                            </ul>
                          </section>
                        )
                      );
                    })}
                    {(selected.kind === 'resource' || selected.kind === 'supply' || selected.kind === 'target') &&
                      (() => {
                        const item = workspace.loaded.dataset.items[selected.entityId];
                        const total = graph.flows
                          .filter((flow) => flow.from === selected.id || flow.to === selected.id)
                          .reduce((sum, { perMinute }) => sum + perMinute, 0);
                        return (
                          item &&
                          total > 0 && (
                            <ShipPanel perMinute={total} fluid={item.unit === 'm3'} stackSize={item.stackSize} />
                          )
                        );
                      })()}
                    {selected.kind === 'recipe' &&
                      carriers &&
                      (() => {
                        const sum = (side: 'from' | 'to') => {
                          const totals = new Map<string, number>();
                          for (const flow of graph.flows)
                            if (flow[side] === selected.id)
                              totals.set(flow.itemId, (totals.get(flow.itemId) ?? 0) + flow.perMinute);
                          return [...totals].map(([itemId, perMinute]) => ({ itemId, perMinute }));
                        };
                        return (
                          <BeltSplitPanel
                            machines={machineRow(selected.id).machines}
                            inputs={sum('to')}
                            exact={
                              plan!.operations.find((row) => recipeNode(row) === selected.id)!.machineEquivalents /
                              highestClock(selected.entityId)
                            }
                            outputs={sum('from')}
                            belts={carriers.item}
                            isSolid={(itemId) => workspace.loaded.dataset.items[itemId]?.unit !== 'm3'}
                            label={label}
                          />
                        );
                      })()}
                  </>
                ) : (
                  <div className="inspector-empty">
                    <MousePointerClick size={28} aria-hidden="true" />
                    <p>Select anything in the graph or build list to trace what feeds it and where it goes.</p>
                  </div>
                )}
              </div>
            </aside>
          </div>
        )}
      </main>
      <footer>
        <span>
          Unofficial Satisfactory community project. Game data and names come from Satisfactory's files and belong to
          Coffee Stain Studios. Plans stay on this device.
        </span>
        <a href="/#support">Support the project</a>
        <button className="placeholder" disabled title="Coming soon">
          <GitHubIcon />
          GitHub
        </button>
      </footer>
    </>
  );
}

function MachineControls({
  operation,
  settings,
  inherited,
  onChange,
}: {
  operation: Operation;
  settings: MachineSettings;
  inherited: MachineSettings;
  onChange: (settings: MachineSettings) => void;
}) {
  const set = (part: MachineSettings) =>
    onChange(Object.fromEntries(Object.entries({ ...settings, ...part }).filter(([, value]) => value !== undefined)));
  const { clock: limits, amplification } = operation;
  const steps =
    limits.kind === 'adjustable'
      ? Array.from({ length: limits.maxShards + 1 }, (_, shards) =>
          Math.min(limits.ratio.max, limits.withoutShardsMax + shards * limits.incrementPerShard),
        )
      : [];
  const chosen = settings.maxClockRatio;
  return (
    <div className="machine-controls">
      {limits.kind === 'adjustable' && (
        <label>
          Highest clock
          <select
            value={settings.maxClockRatio ?? ''}
            onChange={(event) =>
              set({ maxClockRatio: event.target.value === '' ? undefined : Number(event.target.value) })
            }
          >
            <option value="">Plan setting ({number((inherited.maxClockRatio ?? 1) * 100)}%)</option>
            {chosen !== undefined && !steps.includes(chosen) && <option value={chosen}>{number(chosen * 100)}%</option>}
            {steps.map((ratio, shards) => {
              return (
                <option key={shards} value={ratio}>
                  {number(ratio * 100)}% ({shards} {shards === 1 ? 'shard' : 'shards'})
                </option>
              );
            })}
          </select>
        </label>
      )}
      {amplification.kind === 'output' && (
        <label>
          Somersloops per machine
          <select
            value={settings.somersloops ?? ''}
            onChange={(event) =>
              set({ somersloops: event.target.value === '' ? undefined : Number(event.target.value) })
            }
          >
            <option value="">Plan setting ({inherited.somersloops ?? 0})</option>
            {Array.from({ length: amplification.slots + 1 }, (_, count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
