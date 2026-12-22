import type { FactoryResult } from '../../../packages/solver/src/plan-factory';
import PlannerWorker from '../../../packages/solver/src/planner-worker?worker';
import { createPlanner } from '../../../packages/solver/src/planner';
import { defaultDraft, labelFor, namesSchema, newRow, type Loaded, type Names, type PlanDraft } from './game-data';
import { fromPlanFile, planFileSchema, type PlanFile } from './saved-plan';
import { fromShareHash, hasSharedPlan } from './share-link';
import { readSaved, type Saved } from './store';
import sampleText from './sample/dataset.json?raw';
import { fetchSiteData, isSiteData, siteDataId } from './site-data';

export type Workspace = { loaded: Loaded; names: Names | null; sample: boolean; id: string };
export type Shown = { loaded: Loaded; requestKey: string; result: FactoryResult };

export const planner = createPlanner(new PlannerWorker());
export const startup = openLast().then(openShared).then(openAsked);

export type Recovery = { reason: string; plan: unknown };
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
function openAsked(last: Startup): Startup {
  const query = new URLSearchParams(location.search);
  const itemId = query.get('make');
  const rate = query.get('rate') ?? '10';
  if (itemId === null) return last;
  history.replaceState(null, '', location.pathname + location.hash);
  const { loaded } = last.workspace;
  if (last.recovery) return last;
  if (!Object.hasOwn(loaded.dataset.items, itemId) || !(Number(rate) > 0 && Number.isFinite(Number(rate))))
    return { ...last, problem: 'The link asked for an item or rate the planner does not know.' };
  return { ...last, planId: newId(), draft: { ...emptyDraft(loaded), targets: [newRow(itemId, rate)] } };
}
export function openPlan(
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
export const sampleDraft = (loaded: Loaded): PlanDraft => ({
  ...defaultDraft(loaded),
  targets: [newRow('Desc_SynthPlate_C', '60'), newRow('Desc_SynthMash_C', '10')],
  supplies: [newRow('Desc_SynthPlate_C', '5')],
});
export const newId = () => `${Date.now()}-${Math.random()}`;
export function download(content: unknown) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([`${JSON.stringify(content, null, 2)}\n`], { type: 'application/json' }));
  link.download = 'ficsitops-plan.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
export const emptyDraft = (loaded: Loaded): PlanDraft => ({ ...defaultDraft(loaded), targets: [newRow('', '10')] });
export const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
