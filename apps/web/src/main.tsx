import {
  Crosshair,
  Factory,
  FolderOpen,
  Gem,
  MousePointerClick,
  Orbit,
  Redo2,
  Recycle,
  Trash2,
  Undo2,
  TriangleAlert,
  X,
  Zap,
} from 'lucide-react';
import { StrictMode, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { maxRate } from '../../../packages/solver/src/max-rate';
import type { FactoryRequest, FactoryResult } from '../../../packages/solver/src/plan-factory';
import type { MachineRow, MachineSettings } from '../../../packages/solver/src/schedule-machines';
import { EmptyPlan, Wordmark } from './brand';
import { ProductGrid } from './product-grid';
import { useDraft } from './use-draft';
import { buildProgress, remainingMaterials, unplacedCounts, withBuilt } from './build-progress';
import { allowedBoosts, draftRequest, labelFor, newRow, readFiles, type PlanDraft, type RateRow } from './game-data';
import { AdvicePanel } from './advice-panel';
import { OutletPanel } from './outlet-panel';
import type { Outlet } from './outlets';
import { ClockSimulator } from './clock-simulator';
import { amount, number } from './format';
import { GraphView } from './graph-view';
import { GitHubIcon, ItemIcon, MachineIcon } from './icons';
import { MachineCard } from './machine-card';
import { planGraph, recipeNode, traceNode, type PlanNode } from './plan-graph';
import { SharePanel } from './share-panel';
import { ExportPanel } from './export-panel';
import { toPng } from 'html-to-image';
import { flushSync } from 'react-dom';
import { BeltsView } from './belts-view';
import { FloorView } from './floor-view';
import { BeltSplitPanel } from './belt-split-panel';
import { keptFactories, suggestFactories, type FactoryGroup } from './factory-groups';
import { PlansMenu, planTitle } from './plans-menu';
import { planFileSchema, toPlanFile } from './saved-plan';
import { hasSharedPlan, toShareHash } from './share-link';
import { removePlan, save } from './store';
import { buildStages } from './stages';
import { BuildTable } from './build-table';
import { machineKey } from './machines';
import { availableCarriers, linesFor, overloadedMachines, tierNumber } from './transport';
import { transition } from './motion';
import { typedRate } from './goal-rates';
import { ResizeHandle, usePanelWidths } from './panel-resize';
import { SetupPanel } from './setup-panel';
import { speedChoices } from './advice';
import { settingsFor } from './speed';
import { unlockedParts } from './unlocks';
import { storageAdvice } from './power-storage';
import { ShipPanel } from './ship-panel';
import { EXPLORATION_SINK } from './exploration-sink';
import { BuildProgress } from './build-progress-view';
import { MachineControls } from './machine-controls';
import { NodeFlows, itemTotals, throughput } from './node-flows';
import { defaultLogistics } from './logistics';
import { extractionRows, withExtraction } from './extraction';
import { mainOutput } from './main-output';
import { extractorEstimates, extractorsFor } from './map-nodes';
import { FlowTable, ResourcesTable } from './plan-tables';
import { imageViews, kindLabel, noFactories, viewIcons, views } from './plan-views';
import {
  download,
  emptyDraft,
  sampleDraft,
  message,
  newId,
  openPlan,
  planner,
  startup,
  type Recovery,
  type Shown,
  type Workspace,
} from './startup';
import { planChoices, setupSteps } from './setup-steps';
import './styles.css';

function App() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const { draft, openDraft, edit, undo, redo, canUndo, canRedo } = useDraft();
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
        openDraft(opened.draft);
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
  }, [openDraft]);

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
    openDraft(draft);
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
      edit({ limits: stock, targets: [newRow(itemId, String(rate), why)] }, draft);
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
  const logistics = draft?.logistics ?? defaultLogistics;
  const carriers = useMemo(
    () => (loaded ? availableCarriers(loaded, completed, logistics) : null),
    [loaded, completed, logistics],
  );
  const extractors = useMemo(
    () => new Map(loaded ? extractorEstimates(loaded, completed, logistics).map((row) => [row.itemId, row]) : []),
    [loaded, completed, logistics],
  );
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
  const choices = useMemo(() => workspace && planChoices(workspace), [workspace]);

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

  const leftovers = plan ? plan.surplus.filter(({ perMinute }) => perMinute >= 0.01) : [];
  const mined = plan && draft ? extractionRows(plan.resources, extractors, draft.gameMode.power) : [];
  const totals = plan && withExtraction(plan.totals, mined);
  const toBuild = plan ? [...mined, ...plan.machines] : [];
  const progress = plan && draft && buildProgress(toBuild, draft.built);
  const unplaced = draft ? unplacedCounts(draft.built) : [];
  const materials = plan && draft && workspace && remainingMaterials(toBuild, draft.built, workspace.loaded.dataset);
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
  function carrierTier(itemId: string, perMinute: number) {
    const line = linesFor(carriers![shown!.loaded.dataset.items[itemId].unit], perMinute);
    return line && { tier: tierNumber(line.buildingId), lines: line.lines };
  }
  const select = (id: string) => setSelection((previous) => (previous === id ? null : id));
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
  const builtNode = (row: MachineRow) =>
    mined.includes(row)
      ? graph!.nodes.find(({ kind, entityId }) => kind === 'resource' && entityId === row.recipeId)!.id
      : recipeNode(row);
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
    const extractor = kind === 'resource' ? extractors.get(entityId) : undefined;
    return {
      label: label(entityId),
      kind: kindLabel[kind],
      detail: rate(entityId, total),
      ...(extractor && { note: `${number(extractorsFor(extractor, total))} × ${label(extractor.buildingId)}` }),
    };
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
      <ItemIcon id={entityId} form={formOf(entityId)} surplus={kind === 'surplus'} />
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
    const itemId = mainOutput(
      shown!.loaded.operations.find((operation) => recipeNode(operation) === node.id)!,
      label,
    )!;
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

  const recipe =
    selected?.kind === 'recipe' && plan && workspace ? selectedRecipe(selected.id, selected.entityId) : null;
  const selectedItem =
    selected && (selected.kind === 'resource' || selected.kind === 'supply' || selected.kind === 'target')
      ? workspace?.loaded.dataset.items[selected.entityId]
      : undefined;
  function selectedRecipe(nodeId: string, recipeId: string) {
    const planned = plan!.operations.find((row) => recipeNode(row) === nodeId)!;
    const highest = highestClock(recipeId);
    return {
      planned,
      highest,
      exact: planned.machineEquivalents / highest,
      row: machineRow(nodeId),
      operation: workspace!.loaded.operations.find((operation) => recipeNode(operation) === nodeId)!,
    };
  }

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
          <label className="button">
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
              <div className="history" role="group" aria-label="Changes">
                <button className="button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo}>
                  <Undo2 size={16} aria-hidden="true" />
                </button>
                <button className="button" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!canRedo} onClick={redo}>
                  <Redo2 size={16} aria-hidden="true" />
                </button>
              </div>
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
              <SetupPanel
                steps={setupSteps({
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
                })}
              />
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
                  <EmptyPlan>
                    <ProductGrid made={choices.made} onPick={(itemId) => edit({ targets: [newRow(itemId, '10')] })} />
                  </EmptyPlan>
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
              {parsed.request && plan && totals && graph && (
                <div className="result" aria-busy={updating}>
                  <dl className="totals">
                    <div>
                      <dt>
                        <Factory size={15} aria-hidden="true" />
                        Machines
                      </dt>
                      <dd>
                        {number(totals.machines)}
                        {totals.extractors > 0 && (
                          <small className="cell-note">{number(totals.extractors)} for mining</small>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>
                        <Zap size={15} aria-hidden="true" />
                        Power, all running
                      </dt>
                      <dd>
                        {totals.averageMw === null ? `up to ${number(totals.maxMw, 1)}` : number(totals.averageMw, 1)}{' '}
                        MW
                        {totals.extractionMw > 0 && (
                          <small className="cell-note">{number(totals.extractionMw, 1)} MW for mining</small>
                        )}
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
                        <div key={kind} data-over={owned !== null && totals[kind] > owned ? '' : undefined}>
                          <dt>
                            <Icon size={15} aria-hidden="true" />
                            {name}
                          </dt>
                          <dd>
                            {number(totals[kind])}
                            {owned !== null && <small> of {number(owned)}</small>}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                  {(['shards', 'somersloops'] as const).some(
                    (kind) => draft.have[kind] !== null && totals[kind] > draft.have[kind]!,
                  ) && (
                    <p className="notice">
                      <Gem size={16} aria-hidden="true" />
                      <span>
                        This plan needs{' '}
                        {(['shards', 'somersloops'] as const)
                          .filter((kind) => draft.have[kind] !== null && totals[kind] > draft.have[kind]!)
                          .map(
                            (kind) =>
                              `${number(totals[kind] - draft.have[kind]!)} more ${kind === 'shards' ? 'Power Shards' : 'Somersloops'}`,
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
                          ].join(', ')}, counted with the node purity and clock in your setup.`}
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
                      carrier={({ itemId, perMinute }) => carrierTier(itemId, perMinute)}
                      onKeep={() => keepFactories(factories)}
                      onSuggest={() => edit({ factories: [] })}
                      onRename={(id, name) =>
                        keepFactories(factories.map((group) => (group.id === id ? { ...group, name } : group)))
                      }
                      onSelect={select}
                    />
                  )}
                  {view === 'build' && progress && materials && (
                    <BuildProgress
                      progress={progress}
                      materials={materials}
                      unplaced={unplaced}
                      label={label}
                      onReset={() => edit({ built: {} })}
                    >
                      <BuildTable
                        stages={[
                          { stage: 0, title: 'Mining and extraction', rows: mined },
                          ...stages.map(({ stage, title, nodes }) => ({
                            stage,
                            title,
                            rows: nodes.map(({ id }) => machineRow(id)),
                          })),
                        ]}
                        mined={mined}
                        factories={factories.map((group) => ({
                          key: group.id,
                          title: `${group.name ?? label(group.itemId)} · ${number(group.machines)} machines`,
                          rows: group.nodes
                            .filter((id) => graph.nodes.some((node) => node.id === id && node.kind === 'recipe'))
                            .map((id) => machineRow(id)),
                        }))}
                        exact={(row) =>
                          mined.includes(row)
                            ? row.utilization * row.machines
                            : plan.operations.find((operation) => recipeNode(operation) === recipeNode(row))!
                                .machineEquivalents / highestClock(row.recipeId)
                        }
                        highest={(row) => (mined.includes(row) ? row.clockRatio : highestClock(row.recipeId))}
                        built={draft.built}
                        traced={(row) => trace?.nodes.has(builtNode(row))}
                        label={label}
                        onSelect={(row) => select(builtNode(row))}
                        onBuilt={setBuilt}
                      />
                    </BuildProgress>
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
                    <ResourcesTable
                      graph={graph}
                      extractors={extractors}
                      powerUse={draft.gameMode.power}
                      label={label}
                      trace={trace}
                      nodeName={nodeName}
                      rate={rate}
                      carriedBy={carriedBy}
                      select={select}
                    />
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
                    <FlowTable
                      graph={graph}
                      trace={trace}
                      nodeName={nodeName}
                      label={label}
                      rate={rate}
                      carriedBy={carriedBy}
                    />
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
                    {recipe && <MachineCard row={recipe.row} highest={recipe.highest} exact={recipe.exact} />}
                    {recipe && (factories.length > 1 || kept.length > 0) && (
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
                    {recipe && (
                      <MachineControls
                        operation={recipe.operation}
                        settings={draft.machines[selected.entityId] ?? {}}
                        inherited={settingsFor(
                          recipe.operation,
                          draft.speed,
                          undefined,
                          allowedBoosts(workspace.loaded, draft.completed),
                        )}
                        onChange={(settings) =>
                          edit({ machines: { ...draft.machines, [selected.entityId]: settings } })
                        }
                      />
                    )}
                    {recipe && (
                      <ClockSimulator
                        key={selected.id}
                        operation={recipe.operation}
                        row={recipe.row}
                        cyclesPerMinute={recipe.planned.cyclesPerMinute}
                        settings={draft.machines[selected.entityId] ?? {}}
                        mode={draft.clocks}
                        onUse={(maxClockRatio) => setMachine(selected.entityId, { maxClockRatio })}
                      />
                    )}
                    <NodeFlows graph={graph} nodeId={selected.id} label={label} nodeName={nodeName} rate={rate} />
                    {selectedItem && throughput(graph.flows, selected.id) > 0 && (
                      <ShipPanel
                        perMinute={throughput(graph.flows, selected.id)}
                        fluid={selectedItem.unit === 'm3'}
                        stackSize={selectedItem.stackSize}
                      />
                    )}
                    {recipe && carriers && (
                      <BeltSplitPanel
                        machines={recipe.row.machines}
                        inputs={itemTotals(graph.flows, selected.id, 'to')}
                        exact={recipe.exact}
                        outputs={itemTotals(graph.flows, selected.id, 'from')}
                        belts={carriers.item}
                        isSolid={(itemId) => workspace.loaded.dataset.items[itemId]?.unit !== 'm3'}
                        label={label}
                      />
                    )}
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
          Unofficial Satisfactory community project. Game data, names and images come from Satisfactory's files and
          belong to Coffee Stain Studios. Plans stay on this device.
        </span>
        <a href="/items/">Items and recipes</a>
        <a href="/#support">Support the project</a>
        <a className="github-link" href="https://github.com/ficsitops/ficsitops" rel="noopener">
          <GitHubIcon />
          GitHub
        </a>
        <a href="https://github.com/ficsitops/ficsitops/issues/new/choose" rel="noopener">
          Report a problem
        </a>
      </footer>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
