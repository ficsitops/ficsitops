import { list, save } from './save-fixture.ts';
import AxeBuilder from '@axe-core/playwright';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { manufacturingCoverage, type ManufacturingDatasetV1 } from '../../../packages/solver/src/dataset-schema.ts';
import type { PlanFile } from '../src/saved-plan.ts';

const inspector = (page: Page) => page.getByRole('complementary', { name: 'Inspector' });
const graph = (page: Page) => page.getByRole('region', { name: 'Production graph' });
const openFile = (page: Page, name: string, content: string) =>
  page.getByLabel('Import plan').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(content) });
async function pickItem(page: Page, name: string, label: string) {
  const field = page.getByRole('combobox', { name });
  await field.click();
  await field.fill(label);
  await page.getByRole('listbox', { name }).getByRole('option', { name: label, exact: true }).first().click();
  await expect(field).toHaveValue(label);
}
const targetRate = (page: Page) => page.getByRole('spinbutton', { name: 'Target 1 rate per minute' });

test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('ficsitops.setup', 'all')));

test('solves the sample, traces it with the keyboard and keeps the selection in the tables', async ({ page }) => {
  await page.goto('/planner/');
  const recipe = graph(page).getByRole('button', { name: /^Recipe Synth Reclaim/ });
  await recipe.focus();
  await page.keyboard.press('Enter');
  await expect(recipe).toHaveAttribute('aria-pressed', 'true');
  await expect(inspector(page).getByRole('heading', { name: 'Synth Reclaim' })).toBeVisible();
  await expect(page.getByText('These by-products need an outlet')).toBeVisible();

  await page.getByRole('button', { name: 'Build list' }).click();
  await expect(
    page.getByRole('region', { name: 'Build list' }).getByRole('row', { name: /^Synth Reclaim/ }),
  ).toHaveAttribute('data-traced', 'true');
  await page.getByRole('button', { name: 'Flow table' }).click();
  await expect(page.getByRole('row', { name: /^Synth Plate \(supply\) Synth Plate \(target\)/ })).toContainText(
    '5 /min',
  );
  await inspector(page).getByRole('button', { name: 'Clear' }).click();
  await expect(inspector(page).getByText('Select anything')).toBeVisible();
});

test('suggests factories only when the plan is big enough to split', async ({ page }) => {
  await page.goto('/planner/');
  await expect(graph(page).getByRole('button', { name: /^Target Synth Plate/ })).toBeVisible();
  const toggle = page.getByRole('button', { name: 'Factories', exact: true });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('group', { name: /^Suggested factories/ })).toContainText(
    'This plan fits in one factory',
  );
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes }) => [id, nodes[0].html])).toEqual([]);
  await toggle.click();
  await expect(page.getByRole('group', { name: /^Suggested factories/ })).toHaveCount(0);
});

test('draws each recipe as a row of machines with its belts', async ({ page }) => {
  await page.goto('/planner/');
  await expect(graph(page).getByRole('button', { name: /^Target Synth Plate/ })).toBeVisible();
  await expect(graph(page).locator('.link-rate').first()).toHaveText(/\/min$/);
  await page.getByRole('button', { name: 'Belts', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Suggested' })).toHaveAttribute('aria-pressed', 'true');
  const drawings = page.getByRole('img', { name: /^\d+ machines\./ });
  await expect(drawings.first()).toBeVisible();
  await expect(drawings.first()).toHaveAttribute('aria-label', /in on .+\. .+ out on /);
  await expect(page.locator('.belt-line .items').first()).toHaveAttribute('style', /stroke-dasharray: 0,? \d/);
  await expect(page.locator('.belt-rate').first()).toHaveText(/% full$/);
  await page.getByText('Pumps for a climb').first().click();
  await page.getByRole('spinbutton', { name: 'Height the fluid has to rise, in metres' }).first().fill('100');
  await expect(page.getByRole('status').filter({ hasText: 'Pipeline Pump' }).first()).toContainText(
    '5 × Pipeline Pump Mk.1 (20 MW) or 2 × Pipeline Pump Mk.2 (16 MW).',
  );
  await page.getByRole('button', { name: 'Balancer' }).click();
  await expect(page.getByRole('button', { name: 'Balancer' })).toHaveAttribute('aria-pressed', 'true');
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes }) => [id, nodes[0].html])).toEqual([]);
});

test('counts the trains and trucks to bring a raw resource from far away', async ({ page }) => {
  await page.goto('/planner/');
  const brine = graph(page).getByRole('button', { name: /^Resource Synth Brine/ });
  await brine.click();
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await inspector.getByText('Bring it by train, drone or truck').click();
  await inspector.getByRole('spinbutton', { name: 'Round trip in minutes' }).fill('10');
  await expect(inspector.getByRole('rowheader')).toHaveText(['Freight Car', 'Fluid Truck']);
  await expect(inspector.getByRole('row', { name: /^Freight Car/ })).toContainText('2,400 m³');
});

test('keeps the layout the player picks until they go back to Auto', async ({ page }) => {
  await page.goto('/planner/');
  await expect(graph(page).getByRole('button', { name: /^Target Synth Plate/ })).toBeVisible();
  const layout = page.getByRole('radiogroup', { name: 'Graph layout' });
  await expect(layout.getByRole('radio', { name: 'Auto layout' })).toHaveAttribute('aria-checked', 'true');
  await layout.getByRole('radio', { name: 'Top to bottom' }).click();
  await expect(graph(page).locator('.column-title').first()).toHaveAttribute('data-flow', 'down');
  await page.reload();
  await expect(layout.getByRole('radio', { name: 'Top to bottom' })).toHaveAttribute('aria-checked', 'true');
  await expect(graph(page).locator('.column-title').first()).toHaveAttribute('data-flow', 'down');
  await layout.getByRole('radio', { name: 'Left to right' }).click();
  await expect(graph(page).locator('.column-title').first()).toHaveAttribute('data-flow', 'across');
  await layout.getByRole('radio', { name: 'Auto layout' }).click();
  await page.reload();
  await expect(layout.getByRole('radio', { name: 'Auto layout' })).toHaveAttribute('aria-checked', 'true');
});

test('lays out every factory with its machine rows on one floor', async ({ page }) => {
  await page.goto('/planner/');
  await expect(graph(page).getByRole('button', { name: /^Target Synth Plate/ })).toBeVisible();
  await page.getByRole('button', { name: 'Factory floor' }).click();
  const floor = page.getByRole('region', { name: 'Factory floor' });
  await expect(floor.getByRole('region', { name: /, \d+ machines$/ })).toHaveCount(1);
  await expect(floor.getByRole('img', { name: /^\d+ machines\./ }).first()).toBeVisible();
  const zoom = page.getByRole('group', { name: 'Floor zoom' });
  const before = await zoom.locator('output').innerText();
  await zoom.getByRole('button', { name: 'Zoom in' }).click();
  await expect(zoom.locator('output')).not.toHaveText(before);
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes }) => [id, nodes[0].html])).toEqual([]);
});

test('the wider Progress view shows what each unlock gives, and marks a tier at once', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ficsitops.setup', 'all'));
  await page.goto('/planner/');
  await page.getByRole('checkbox', { name: 'Use only what I have unlocked' }).check();
  await page
    .locator('details')
    .filter({ has: page.locator('summary', { hasText: 'Progress' }) })
    .getByRole('button', { name: 'Open in a wider view' })
    .click();
  const wide = page.getByRole('dialog');
  const cards = wide.getByRole('region');
  await expect(cards.first()).toBeVisible();
  const first = cards.first();
  const mark = first.getByRole('button', { name: /^Mark all of / });
  await mark.click();
  await expect(first.getByRole('button', { name: /^Clear / })).toBeVisible();
  for (const box of await first.getByRole('checkbox').all()) await expect(box).toBeChecked();
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes }) => [id, nodes[0].html])).toEqual([]);
});

test('compares more machines, overclocking and Somersloops for each recipe, and applies one', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ficsitops.setup', 'all'));
  await page.goto('/planner/');
  await expect(graph(page).getByRole('button', { name: /^Target Synth Plate/ })).toBeVisible();
  const table = page.getByRole('region', { name: 'Ways to run each recipe' });
  await expect(table.getByRole('columnheader', { name: 'More machines' })).toBeVisible();
  const use = table.getByRole('button', { name: /^Use .+ for / }).first();
  const name = (await use.getAttribute('aria-label'))!;
  await use.click();
  await expect(table.getByRole('button', { name, exact: true })).toHaveCount(0);
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes }) => [id, nodes[0].html])).toEqual([]);
});

test('saves several views as pictures at once, and comes back to the open view', async ({ page }) => {
  await page.goto('/planner/');
  await expect(graph(page).getByRole('button', { name: /^Target Synth Plate/ })).toBeVisible();
  await page.getByRole('button', { name: 'Belts', exact: true }).click();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const panel = page.getByRole('dialog', { name: 'Export' });
  await panel.getByRole('checkbox', { name: 'Factory floor' }).check();
  const files: string[] = [];
  const pictures: Buffer[] = [];
  page.on('download', async (download) => {
    files.push(download.suggestedFilename());
    pictures.push(await readFile(await download.path()));
  });
  await panel.getByRole('button', { name: 'Save 2 pictures' }).click();
  await expect(panel.getByText('Saved Graph, Factory floor.')).toBeVisible();
  await expect.poll(() => pictures.length).toBe(2);
  expect(files.sort()).toEqual(['ficsitops-plan-factory-floor.png', 'ficsitops-plan-graph.png']);
  for (const picture of pictures) expect(picture.subarray(1, 4).toString()).toBe('PNG');
  await expect(page.getByRole('button', { name: 'Belts', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes }) => [id, nodes[0].html])).toEqual([]);
});

test('fills progress and alternates from a save, on this device', async ({ page }) => {
  await page.goto('/planner/');
  await expect(graph(page)).toBeVisible();
  const body = Buffer.concat([
    list('mPurchasedSchematics', [
      '/Game/X/Schematic_StartingRecipes.Schematic_StartingRecipes_C',
      '/Game/X/Schematic_SynthAltEither.Schematic_SynthAltEither_C',
      '/Game/X/Schematic_Elsewhere.Schematic_Elsewhere_C',
    ]),
    list('mAvailableRecipes', ['/Game/X/Recipe_SynthAltPress.Recipe_SynthAltPress_C']),
  ]);
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET') requests.push(request.url());
  });
  await page
    .getByLabel('Read my save')
    .setInputFiles({ name: 'world.sav', mimeType: 'application/octet-stream', buffer: Buffer.from(save({ body })) });
  await expect(page.getByRole('status').filter({ hasText: 'played' })).toHaveText(
    'Read “My world” (1 h 0 min played): 2 unlocks and 1 alternate. 1 unlock this game data does not have was left out.',
  );
  await expect(page.getByText('2 unlocks marked')).toBeVisible();
  await expect(page.getByText('1 alternate on')).toBeVisible();
  expect(requests).toEqual([]);
  await page.getByLabel('Read my save').setInputFiles({
    name: 'notes.sav',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('not a save at all'),
  });
  await expect(page.getByText('This does not look like a Satisfactory save.')).toBeVisible();
  await expect(page.getByText('2 unlocks marked')).toBeVisible();
});

test('caps resources by the map’s nodes, and keeps the choice in the plan', async ({ page }) => {
  await page.goto('/planner/');
  await expect(graph(page).getByRole('button', { name: /^Target Synth Plate/ })).toBeVisible();
  const nodes = page.getByRole('group', { name: 'Resource nodes' });
  await expect(nodes.getByRole('button', { name: 'Unlimited' })).toHaveAttribute('aria-pressed', 'true');
  await nodes.getByRole('button', { name: 'The whole map' }).click();
  await expect(page.getByText('The whole map', { exact: true }).first()).toBeVisible();
  await expect(graph(page).getByRole('button', { name: /^Target Synth Plate/ })).toBeVisible();
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes: found }) => [id, found[0].html])).toEqual([]);
  await page.reload();
  await expect(
    page.getByRole('group', { name: 'Resource nodes' }).getByRole('button', { name: 'The whole map' }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('counts extractors with the chosen purity and clock, and keeps them in the plan', async ({ page }) => {
  await page.goto('/planner/');
  await expect(graph(page).getByRole('button', { name: /^Target Synth Plate/ })).toBeVisible();
  await page.getByRole('button', { name: 'Resources', exact: true }).click();
  const ore = page.getByRole('region', { name: 'Resources' }).getByRole('row', { name: /^Synth Ore/ });
  await expect(ore).toContainText('normal nodes');
  const before = Number((await ore.getByRole('cell').nth(1).innerText()).split(' ')[0]);
  await page.getByRole('radiogroup', { name: 'Node purity', exact: true }).getByText('Pure', { exact: true }).click();
  await expect(ore).toContainText('pure nodes');
  expect(Number((await ore.getByRole('cell').nth(1).innerText()).split(' ')[0])).toBeLessThanOrEqual(before);
  await page.getByRole('radiogroup', { name: 'Synth Ore purity' }).getByText('Impure').click();
  await expect(ore).toContainText('impure nodes');
  await page.getByRole('spinbutton', { name: 'Synth Ore clock' }).fill('50');
  await expect(ore).toContainText('50%');
  await page.getByRole('radiogroup', { name: 'Fastest belt' }).locator('label').nth(1).click();
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes: found }) => [id, found[0].html])).toEqual([]);
  await page.reload();
  await expect(
    page.getByRole('radiogroup', { name: 'Synth Ore purity' }).getByRole('radio', { name: 'Impure' }),
  ).toBeChecked();
  await expect(page.getByRole('spinbutton', { name: 'Synth Ore clock' })).toHaveValue('50');
});

test('previews dependency paths and focuses a target without changing the plan', async ({ page }) => {
  await page.goto('/planner/');
  const plate = graph(page).getByRole('button', { name: /^Target Synth Plate/ });
  const mash = graph(page).getByRole('button', { name: /^Target Synth Mash/ });
  const focus = page.getByRole('group', { name: 'Focus graph on a target' });
  await expect(plate).toBeVisible();
  await focus.getByRole('button', { name: 'Synth Plate', exact: true }).click();
  await expect(mash).toHaveAttribute('data-dimmed', 'true');
  await mash.hover();
  await expect(plate).toHaveAttribute('data-dimmed', 'true');
  await expect(mash).toHaveAttribute('data-dimmed', 'false');
  await expect(mash).toHaveAttribute('aria-pressed', 'false');
  const all = focus.getByRole('button', { name: 'All targets' });
  await all.hover();
  await expect(mash).toHaveAttribute('data-dimmed', 'true');
  await mash.click();
  await all.hover();
  await expect(all).toHaveAttribute('aria-pressed', 'true');
  await expect(mash).toHaveAttribute('aria-pressed', 'true');
  await expect(plate).toHaveAttribute('data-dimmed', 'true');
  await expect(targetRate(page)).toHaveValue('60');
});

test('seeds all five installed phase presets at simple rates and says why', async ({ page }) => {
  const installed = process.env.FICSITOPS_INSTALLED_DATASET;
  test.skip(!installed, 'Requires the local 1.2.5.3 dataset');
  await page.goto('/planner/');
  await openFile(page, 'dataset.json', await readFile(installed!, 'utf8'));
  const phase = (index: number) => page.getByRole('button', { name: new RegExp(`^Phase ${index + 1}`) });
  await expect(phase(0)).toBeVisible();
  await phase(0).click();
  await expect(phase(0)).toHaveAttribute('aria-pressed', 'true');
  const apply = page.getByRole('button', { name: 'Replace targets with phase rates' });
  await page.getByLabel('Production window in hours').fill('1');
  const counts = [1, 3, 3, 4, 4];
  for (const [index, count] of counts.entries()) {
    if (index > 0) await phase(index).click();
    await apply.click();
    await expect(page.getByRole('combobox', { name: /^Target \d+ item$/ })).toHaveCount(count);
  }
  await phase(3).click();
  await page.getByLabel('Delivery cost').selectOption('0.25');
  await apply.click();
  await expect(page.getByRole('combobox', { name: 'Target 3 item' })).toHaveValue(
    /^(Thermal Propulsion Rocket|Space Elevator Part 8)$/,
  );
  const rate = page.getByRole('spinbutton', { name: 'Target 3 rate per minute' });
  await expect(rate).toHaveValue('1');
  await expect(rate).toHaveAccessibleDescription(
    'Phase 4 · Propulsion needs 63. At 1 a minute, that takes 1 h 3 min. Exactly 1 h would need 1.05 a minute.',
  );
  await rate.fill('2');
  await expect(rate).toHaveAccessibleDescription('');
  await expect(page.getByRole('combobox', { name: 'Target 4 item' })).toHaveValue(
    /^(Nuclear Pasta|Space Elevator Part 9)$/,
  );
});

test("turns a power plant's nuclear waste into the next fuel, from the installed data", async ({ page }) => {
  const installed = process.env.FICSITOPS_INSTALLED_DATASET;
  test.skip(!installed, 'Requires the local 1.2.5.3 dataset');
  await page.goto('/planner/');
  await page.getByLabel('Import plan').setInputFiles(
    await Promise.all(
      ['dataset.json', 'names.json'].map(async (name) => ({
        name,
        mimeType: 'application/json',
        buffer: await readFile(join(dirname(installed!), name)),
      })),
    ),
  );
  await expect(page.getByText(/^Satisfactory 1\.2/)).toBeVisible();
  await pickItem(page, 'Target 1 item', 'Iron Plate');
  const power = page.getByRole('combobox', { name: 'Power', exact: true });
  await power.selectOption({ label: 'Nuclear Power Plant burning Uranium Fuel Rod' });
  await page.getByRole('button', { name: 'Plan the next fuel from Uranium Waste' }).click();
  await expect(page.getByLabel('Plan name')).toHaveValue('Uranium Waste into fuel', { timeout: 30_000 });
  await expect(page.getByRole('combobox', { name: 'Target 1 item' })).toHaveValue('Plutonium Fuel Rod');
  await expect(page.getByRole('combobox', { name: 'Supply 1 item' })).toHaveValue('Uranium Waste');
  await page.getByRole('spinbutton', { name: 'Supply 1 rate per minute' }).fill('100');
  await power.selectOption({ label: 'Nuclear Power Plant burning Plutonium Fuel Rod' });
  await page.getByRole('button', { name: 'Plan the next fuel from Plutonium Waste' }).click();
  await expect(page.getByRole('combobox', { name: 'Target 1 item' })).toHaveValue('Ficsonium Fuel Rod', {
    timeout: 30_000,
  });
});

test('plans a building list, a milestone and research from the installed data', async ({ page }) => {
  const installed = process.env.FICSITOPS_INSTALLED_DATASET;
  test.skip(!installed, 'Requires the local 1.2.5.3 dataset');
  await page.goto('/planner/');
  await openFile(page, 'dataset.json', await readFile(installed!, 'utf8'));
  await page.getByText('Milestones, research and buildings', { exact: true }).click();
  const goal = page.getByRole('combobox', { name: 'Goal', exact: true });
  const apply = page.getByRole('button', { name: 'Replace targets with goal rates' });
  await page.getByLabel('Hours to make the parts').fill('1');
  await goal.selectOption('Schematic_3-1_C');
  await apply.click();
  await expect(page.getByRole('combobox', { name: /^Target \d+ item$/ })).toHaveCount(3);
  await expect(graph(page).getByRole('button', { name: /^Target / })).toHaveCount(3);
  await page.getByLabel('Goal type').selectOption('research');
  await goal.selectOption('Research_Mycelia_1_C');
  await expect(page.getByText(/^Bring these yourself: 5 × /)).toBeVisible();
  await expect(apply).toBeDisabled();
  await goal.selectOption('Research_Sulfur_TurboFuel_C');
  await expect(page.getByText(/^Bring these yourself: .*1 × Hard Drive/)).toBeVisible();
  await page.getByLabel('Goal type').selectOption('building');
  await goal.selectOption('Build_ConstructorMk1_C');
  await page.getByLabel('How many').fill('30');
  await apply.click();
  await expect(targetRate(page)).toHaveValue(/^(1|4)$/);
  expect((await new AxeBuilder({ page }).include('.plan').analyze()).violations).toEqual([]);
});

test('updates the plan as targets, supplies, limits and machine settings change', async ({ page }) => {
  await page.goto('/planner/');
  await page.getByRole('button', { name: 'Remove Target 2' }).click();
  await page.getByRole('button', { name: 'Remove Supply 1' }).click();
  await targetRate(page).fill('60');
  await page.getByRole('searchbox', { name: 'Find a recipe' }).fill('reclaim');
  await page.getByRole('checkbox', { name: 'Synth Reclaim' }).uncheck();
  const recipe = graph(page).getByRole('button', { name: /^Recipe Synth Plate/ });
  await expect(recipe).toContainText('3 × Synth Press');
  await recipe.click();
  await inspector(page).getByRole('combobox', { name: 'Highest clock' }).selectOption({ label: '250% (3 shards)' });
  await expect(recipe).toContainText('2 × Synth Press');

  await page.getByRole('button', { name: 'Add limit' }).click();
  await pickItem(page, 'Limit 1 item', 'Synth Ore');
  await page.getByRole('spinbutton', { name: 'Limit 1 rate per minute' }).fill('45');
  await expect(page.getByText('Synth Plate: 30 /min of 60 /min')).toBeVisible();

  await targetRate(page).fill('');
  await expect(page.getByText('Enter a rate of zero or more')).toBeVisible();
  await expect(page.getByText('Fix the highlighted rates')).toBeVisible();
});

test('never shows an old result as the answer to new settings', async ({ page }) => {
  await page.addInitScript(() => {
    const state = window as unknown as { held: (() => void)[] | null };
    state.held = null;
    window.Worker = class extends Worker {
      set onmessage(handler: (event: MessageEvent) => void) {
        super.onmessage = (event) => {
          if (state.held) state.held.push(() => handler(event));
          else handler(event);
        };
      }
    };
  });
  const hold = () =>
    page.evaluate(() => {
      (window as unknown as { held: unknown[] }).held = [];
    });
  const waiting = () => page.evaluate(() => (window as unknown as { held: unknown[] }).held.length);
  const deliver = () =>
    page.evaluate(() => {
      const state = window as unknown as { held: (() => void)[] };
      const answers = state.held;
      state.held = [];
      for (const answer of answers) answer();
    });
  await page.goto('/planner/');
  const target = graph(page).getByRole('button', { name: /^Target Synth Plate/ });
  const updating = page.getByText('Updating. This is the previous plan.');
  await expect(target).toContainText('60 /min');
  await expect(updating).toBeHidden();

  await hold();
  await targetRate(page).fill('70');
  await expect(updating).toBeVisible();
  await expect(target).toContainText('60 /min');
  await targetRate(page).fill('80');
  await expect.poll(waiting).toBe(1);
  await deliver();
  await expect.poll(waiting).toBe(1);
  await expect(target).toContainText('60 /min');
  await expect(updating).toBeVisible();
  await deliver();
  await expect(target).toContainText('80 /min');
  await expect(updating).toBeHidden();

  await page.getByRole('button', { name: 'Add limit' }).click();
  await pickItem(page, 'Limit 1 item', 'Synth Ore');
  const limit = page.getByRole('spinbutton', { name: 'Limit 1 rate per minute' });
  await limit.fill('1');
  await expect.poll(waiting).toBe(1);
  await deliver();
  const impossible = page.getByText('This plan is not possible');
  await expect
    .poll(async () => {
      await deliver();
      return impossible.isVisible();
    })
    .toBe(true);
  await limit.fill('5000');
  await expect(impossible).toBeHidden();
  await expect(page.getByText('Working out the plan.')).toBeVisible();
  await expect
    .poll(async () => {
      await deliver();
      return target.isVisible();
    })
    .toBe(true);
});

test('explains files it cannot use and keeps the current plan', async ({ page }) => {
  await page.goto('/planner/');
  await expect(graph(page)).toBeVisible();
  const open = (name: string, content: string) => openFile(page, name, content);
  await open('notes.json', 'hello');
  await expect(page.getByRole('alert')).toContainText('notes.json is not a JSON file');
  await open('dataset.json', '{"schemaVersion":1}');
  await expect(page.getByRole('alert')).toContainText('This game data was rejected');
  await open('names.json', '{"datasetId":"other","locale":"en-US","names":{}}');
  await expect(page.getByRole('alert')).toContainText('belongs to different game data');
  await targetRate(page).fill('40');
  await expect(graph(page).getByRole('button', { name: /^Target Synth Plate/ })).toContainText('40 /min');
});

test('keeps the plan and game data after a reload, and moves plans through files', async ({ page }) => {
  const dataset = await readFile('apps/web/src/sample/dataset.json', 'utf8');
  const { datasetId } = JSON.parse(dataset) as { datasetId: string };
  await page.goto('/planner/');
  await expect(graph(page)).toBeVisible();
  await openFile(page, 'dataset.json', dataset);
  await openFile(
    page,
    'names.json',
    JSON.stringify({ datasetId, locale: 'en-US', names: { Desc_SynthPlate_C: 'Fine Plate' } }),
  );
  await pickItem(page, 'Target 1 item', 'Fine Plate');
  await targetRate(page).fill('37.5');
  await expect(graph(page).getByRole('button', { name: /^Target Fine Plate/ })).toContainText('37.5 /min');
  await page.reload();
  await expect(page.getByText('Satisfactory 0.0.0-synthetic')).toBeVisible();
  await expect(graph(page).getByRole('button', { name: /^Target Fine Plate/ })).toContainText('37.5 /min');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('button', { name: 'Plan file (.json)' }).click();
  const exported = await readFile(await (await download).path(), 'utf8');
  await page.getByRole('button', { name: 'Clear plan' }).click();
  await expect(page.getByText('add a target with a rate above zero')).toBeVisible();
  await openFile(page, 'plan.json', exported);
  await expect(targetRate(page)).toHaveValue('37.5');
  await expect(page.getByRole('alert')).toBeHidden();

  const target = graph(page).getByRole('button', { name: /^Target Fine Plate/ });
  await expect(target).toContainText('37.5 /min');
  await openFile(page, 'plan.json', exported.replace(datasetId, 'sha256:other'));
  await expect(page.getByRole('alert')).toContainText('made with other game data');
  await expect(target).toContainText('37.5 /min');

  await openFile(page, 'plan.json', exported.replace(datasetId, 'sha256:other').replace('37.5', '12'));
  await expect(page.getByRole('alert')).toContainText('made with other game data');
  await expect(targetRate(page)).toHaveValue('12');
  await openFile(page, 'plan.json', exported.replace('Desc_SynthPlate_C', 'Desc_Gone_C'));
  await expect(page.getByRole('alert')).toContainText('Missing here: Gone');
  await openFile(page, 'plan.json', exported.replace('"version": 1', '"version": 2'));
  await expect(page.getByRole('alert')).toContainText('damaged or from a newer version');
  await expect(targetRate(page)).toHaveValue('12');
});

test('tracks what is built and keeps it after a reload', async ({ page }) => {
  await page.goto('/planner/');
  await targetRate(page).fill('600');
  await page.getByRole('button', { name: 'Build list' }).click();
  const built = page.getByRole('spinbutton', { name: 'Synth Reclaim machines built' });
  const lines = page.getByLabel('Build progress').locator('dd').first();
  const allBuilt = /^(\d+) of \1$/;
  const row = page.getByRole('row').filter({ has: built });
  await expect(row).toContainText(/[2-9] × Synth Mixer/);
  await built.fill('1');
  await expect(page.getByText(/^1 of \d+$/)).toBeVisible();
  await expect(lines).toHaveText(/^0 of \d+$/);
  await page.reload();
  await page.getByRole('button', { name: 'Build list' }).click();
  await expect(built).toHaveValue('1');
  const list = page.getByRole('region', { name: 'Build list' });
  await expect(list).toContainText('Mining and extraction');
  for (const box of await list.getByRole('checkbox').all()) await box.check();
  await expect(lines).toHaveText(allBuilt);
  await expect(page.getByText('Everything is built.')).toBeVisible();
  await targetRate(page).fill('6000');
  await expect(lines).not.toHaveText(allBuilt);
});

test('plans only with what is unlocked', async ({ page }) => {
  await page.goto('/planner/');
  await expect(page.getByText('Everything unlocked', { exact: true })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Use only what I have unlocked' }).check();
  await expect(page.getByText('This plan is not possible')).toBeVisible();
  const list = page.getByRole('group', { name: 'Unlocked in the game' });
  for (const box of await list.getByRole('checkbox').all()) await box.check();
  await expect(graph(page)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/^[1-9]\d* unlocks? marked$/)).toBeVisible();
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes }) => [id, nodes[0].html])).toEqual([]);
});

test('recovers from an imported unlock filter when there are no choices', async ({ page }) => {
  const sample = JSON.parse(await readFile('apps/web/src/sample/dataset.json', 'utf8')) as ManufacturingDatasetV1;
  const payload = {
    schemaVersion: sample.schemaVersion,
    coverage: [...manufacturingCoverage],
    game: sample.game,
    mechanicsRevision: sample.mechanicsRevision,
    items: sample.items,
    recipes: { Recipe_SynthPlate_C: sample.recipes.Recipe_SynthPlate_C },
    buildings: { Build_SynthPress_C: { ...sample.buildings.Build_SynthPress_C, construction: [] } },
    extraction: [],
    generators: [],
    schematics: {},
    transport: [],
  } satisfies Omit<ManufacturingDatasetV1, 'datasetId'>;
  const keys = new Set<string>();
  JSON.stringify(payload, (key, value: unknown) => {
    if (key) keys.add(key);
    return value;
  });
  const hash = createHash('sha256')
    .update(JSON.stringify(payload, [...keys].sort()))
    .digest('hex');
  const dataset = { ...payload, datasetId: `sha256:${hash}` };
  const plan: PlanFile = {
    format: 'ficsitops-plan',
    version: 1,
    datasetId: dataset.datasetId,
    gameVersion: dataset.game.version,
    targets: [{ itemId: 'Desc_SynthPlate_C', rate: '20' }],
    supplies: [],
    limits: [],
    recipeIds: ['Recipe_SynthPlate_C'],
    machines: {},
    speed: { all: {}, buildings: {} },
    clocks: 'final',
    priority: 'resources',
    power: null,
    built: {},
    completed: [],
    factories: [],
    logistics: { belt: null, pipe: null, sameTier: false, all: {}, resources: {} },
    nodes: { mode: 'off', mine: {} },
    gameMode: { partsCost: 1, power: 1 },
    have: { shards: null, somersloops: null },
  };

  await page.goto('/planner/');
  await expect(graph(page)).toBeVisible();
  await openFile(page, 'dataset.json', JSON.stringify(dataset));
  await expect(page.getByText(`Satisfactory ${dataset.game.version}`)).toBeVisible();
  const unlocks = page.getByText(/^(\d+ unlocks? marked|Everything unlocked)$/);
  await expect(unlocks).toHaveCount(0);

  await openFile(page, 'plan.json', JSON.stringify(plan));
  const impossible = page.getByText('This plan is not possible', { exact: false });
  await expect(impossible).toBeVisible();
  await expect(page.getByText('0 unlocks marked', { exact: true })).toBeVisible();
  const filter = page.getByRole('checkbox', { name: 'Use only what I have unlocked' });
  await expect(filter).toBeChecked();
  await expect(page.getByRole('searchbox', { name: 'Find an unlock' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Unlocked in the game' })).toHaveCount(0);

  await filter.click();
  await expect(graph(page).getByRole('button', { name: /^Recipe Synth Plate/ })).toBeVisible();
  await expect(unlocks).toHaveCount(0);
});

test('sizes belts and pipes, and warns when one machine needs more than one', async ({ page }) => {
  await page.goto('/planner/');
  await page.getByRole('button', { name: 'Flow table' }).click();
  await expect(page.getByRole('row', { name: /^Synth Plate \(supply\) Synth Plate \(target\)/ })).toContainText(
    'Synth Belt',
  );
  await targetRate(page).fill('600');
  await expect(page.getByRole('row', { name: /^Synth Reclaim Synth Plate \(target\)/ })).toContainText(
    '17 × Synth Belt',
  );
  await page.getByRole('button', { name: 'Remove Target 2' }).click();
  await page.getByRole('button', { name: 'Remove Supply 1' }).click();
  await page.getByRole('searchbox', { name: 'Find a recipe' }).fill('reclaim');
  await page.getByRole('checkbox', { name: 'Synth Reclaim' }).uncheck();
  const warning = page.getByText(
    'Single machines here move more of an item than one available belt or pipe is rated for',
  );
  await expect(page.getByRole('row', { name: /^Synth Plate Synth Plate \(target\)/ })).toBeVisible();
  await expect(warning).toBeHidden();
  await page.getByRole('button', { name: 'Build list' }).click();
  await page.getByRole('button', { name: 'Synth Plate', exact: true }).click();
  await inspector(page).getByRole('combobox', { name: 'Highest clock' }).selectOption({ label: '250% (3 shards)' });
  await warning.click();
  await expect(
    page.getByText(/each Synth Press makes 50 \/min of Synth Plate, more than one Synth Belt is rated for/),
  ).toBeVisible();
});

test('asks again for older build counts it cannot place', async ({ page }) => {
  await page.goto('/planner/');
  await expect(graph(page)).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('button', { name: 'Plan file (.json)' }).click();
  const plan = JSON.parse(await readFile(await (await download).path(), 'utf8')) as object;
  await openFile(
    page,
    'plan.json',
    JSON.stringify({ ...plan, datasetId: 'sha256:other', built: { Recipe_SynthReclaim_C: 1 } }),
  );
  await page.getByRole('button', { name: 'Build list' }).click();
  const built = page.getByRole('spinbutton', { name: 'Synth Reclaim machines built' });
  await expect(page.getByText('Synth Reclaim: 1')).toBeVisible();
  await expect(built).toHaveValue('0');
  await built.fill('1');
  await expect(page.getByText('Synth Reclaim: 1')).toBeHidden();
  await expect(built).toHaveValue('1');
});

test('opens files in order when the first is still loading', async ({ page }) => {
  await page.addInitScript(() => {
    window.Worker = class extends Worker {
      set onmessage(handler: (event: MessageEvent) => void) {
        super.onmessage = (event) => {
          setTimeout(() => handler(event), 300);
        };
      }
    };
  });
  const dataset = await readFile('apps/web/src/sample/dataset.json', 'utf8');
  const { datasetId } = JSON.parse(dataset) as { datasetId: string };
  await page.goto('/planner/');
  await expect(graph(page)).toBeVisible();
  await openFile(page, 'dataset.json', dataset);
  await openFile(
    page,
    'names.json',
    JSON.stringify({ datasetId, locale: 'en-US', names: { Desc_SynthPlate_C: 'Fine Plate' } }),
  );
  await expect(page.getByText('Satisfactory 0.0.0-synthetic')).toBeVisible();
  await page.getByRole('combobox', { name: 'Target 1 item' }).click();
  await expect(
    page.getByRole('listbox', { name: 'Target 1 item' }).getByRole('option', { name: 'Fine Plate' }).first(),
  ).toBeVisible();
});

test('changes nothing when a plan opened with game data is rejected', async ({ page }) => {
  const dataset = await readFile('apps/web/src/sample/dataset.json', 'utf8');
  const json = (name: string, content: unknown) => ({
    name,
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(content)),
  });
  await page.goto('/planner/');
  await targetRate(page).fill('33');
  const target = graph(page).getByRole('button', { name: /^Target Synth Plate/ });
  await expect(target).toContainText('33 /min');
  await expect.poll(async () => (await stored(page)).plan?.targets[0].rate).toBe('33');
  const before = await stored(page);
  const plan = { ...before.plan, targets: [{ itemId: 'Desc_Gone_C', rate: '1' }] };
  for (const [bad, reason] of [
    [plan, 'Missing here: Gone'],
    [{ ...plan, version: 99 }, 'damaged or from a newer version'],
  ] as const) {
    await page
      .getByLabel('Import plan')
      .setInputFiles([json('dataset.json', JSON.parse(dataset)), json('plan.json', bad)]);
    await expect(page.getByRole('alert')).toContainText(reason);
    await expect(page.getByRole('alert')).toContainText('Nothing was changed');
    await expect(page.getByText('Sample data')).toBeVisible();
    await expect(targetRate(page)).toHaveValue('33');
    expect(await stored(page)).toEqual(before);
  }
  await targetRate(page).fill('44');
  await expect(target).toContainText('44 /min');
});

type Stored = {
  game?: { dataset: { datasetId: string } } | null;
  plan?: { datasetId: string; targets: { rate: string }[] };
};
const stored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<Stored>((resolve) => {
        indexedDB.open('ficsitops').onsuccess = ({ target }) => {
          const store = (target as IDBOpenDBRequest).result.transaction('workspace').objectStore('workspace');
          const [game, plan] = [store.get('game'), store.get('plan')];
          store.transaction.oncomplete = () =>
            resolve({ game: game.result as Stored['game'], plan: plan.result as Stored['plan'] });
        };
      }),
  );
const put = (page: Page, values: Record<string, unknown>) =>
  page.evaluate(
    (entries) =>
      new Promise<void>((resolve) => {
        indexedDB.open('ficsitops').onsuccess = ({ target }) => {
          const store = (target as IDBOpenDBRequest).result
            .transaction('workspace', 'readwrite')
            .objectStore('workspace');
          for (const [key, value] of Object.entries(entries)) store.put(value, key);
          store.transaction.oncomplete = () => resolve();
        };
      }),
    values,
  );

test('an interrupted save keeps the previous game data and plan together', async ({ page }) => {
  await page.addInitScript(() => {
    const write = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value: unknown, key?: IDBValidKey) {
      if (key === 'plan' && (window as unknown as { broken?: boolean }).broken) throw new Error('disk full');
      return write.call(this, value, key);
    };
  });
  const breakWrites = (broken: boolean) =>
    page.evaluate((value) => {
      (window as unknown as { broken: boolean }).broken = value;
    }, broken);
  await page.goto('/planner/');
  await targetRate(page).fill('33');
  await expect.poll(async () => (await stored(page)).plan?.targets[0].rate).toBe('33');
  expect((await stored(page)).game).toBeNull();

  await breakWrites(true);
  await openFile(page, 'dataset.json', await readFile('apps/web/src/sample/dataset.json', 'utf8'));
  await expect(page.getByText('Satisfactory 0.0.0-synthetic')).toBeVisible();
  await expect(page.getByText('Changes are not being saved in this browser')).toBeVisible();
  const kept = await stored(page);
  expect([kept.game, kept.plan?.targets[0].rate]).toEqual([null, '33']);

  await breakWrites(false);
  await pickItem(page, 'Target 1 item', 'Synth Plate');
  await targetRate(page).fill('44');
  await expect(page.getByText('Changes are not being saved in this browser')).toBeHidden();
  const later = await stored(page);
  expect([later.game?.dataset.datasetId, later.plan?.targets[0].rate]).toEqual([later.plan?.datasetId, '44']);
});

test('keeps saved work it cannot open until the player replaces it', async ({ page }) => {
  await page.goto('/planner/');
  await targetRate(page).fill('33');
  await expect.poll(async () => (await stored(page)).plan?.targets[0].rate).toBe('33');
  const { plan } = await stored(page);
  for (const broken of [
    { game: null, plan: { ...plan, version: 99 } },
    { game: { dataset: { schemaVersion: 99 } }, plan },
  ]) {
    await put(page, broken);
    await page.reload();
    await expect(page.getByRole('alert')).toContainText('Changes are not being saved');
    await expect(graph(page)).toBeVisible();
    await targetRate(page).fill('55');
    await expect(graph(page).getByRole('button', { name: /^Target Synth Plate/ })).toContainText('55 /min');
    expect(await stored(page)).toEqual(broken);
  }
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export the saved plan' }).click();
  expect(JSON.parse(await readFile(await (await download).path(), 'utf8'))).toEqual(plan);
  await page.getByRole('button', { name: 'Replace it with this plan' }).click();
  await expect(page.getByRole('alert')).toBeHidden();
  await expect.poll(async () => (await stored(page)).plan?.targets[0].rate).toBe('55');
  expect((await stored(page)).game, 'the unusable game data is replaced too').toBeNull();
});

test('plans the most that a stock of ore allows', async ({ page }) => {
  await page.goto('/planner/');
  await page.getByText('Start from what you have').click();
  await pickItem(page, 'Resource 1 item', 'Synth Ore');
  await pickItem(page, 'Make as much as possible of', 'Synth Plate');
  await page.getByRole('button', { name: 'Plan the most I can make' }).click();
  await expect(page.getByRole('combobox', { name: 'Limit 1 item' })).not.toHaveValue('');
  await expect(targetRate(page)).toHaveValue('725');
  await expect(graph(page).getByRole('button', { name: /^Target Synth Plate/ })).toBeVisible();
});

test('tries a clock before using it, and compares recipes', async ({ page }) => {
  await page.goto('/planner/');
  await graph(page)
    .getByRole('button', { name: /^Recipe Synth Reclaim/ })
    .click();
  await page.getByText('Try another clock').click();
  await page.getByRole('slider', { name: 'Highest clock to try' }).fill('130');
  await page.getByRole('button', { name: 'Use this clock' }).click();
  await expect(page.getByRole('combobox', { name: 'Highest clock' })).toHaveValue('1.3');
  await page
    .getByRole('group', { name: 'What to save' })
    .getByRole('radio', { name: /^Machines/ })
    .check();
  await expect(page.getByText('Updating')).toHaveCount(0);
  await page
    .getByRole('group', { name: 'What to save' })
    .getByRole('radio', { name: /^Raw resources/ })
    .check();
  await page.getByRole('button', { name: 'Advice', exact: true }).click();
  await page.getByRole('button', { name: 'Compare recipes and Somersloops' }).click();
  await expect(page.getByRole('heading', { name: 'Where Somersloops help most' })).toBeVisible();
  await page.getByRole('button', { name: 'Switch on Synth Alt Press' }).click();
  await expect(
    page.getByRole('region', { name: 'Alternate recipes' }).getByRole('rowheader', { name: 'Synth Alt Press' }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Graph', exact: true }).click();
  await expect(graph(page).getByRole('button', { name: /^Recipe Synth Alt Press/ })).toBeVisible();
});

test('says when a plan or a suggestion needs more Power Shards than the player has', async ({ page }) => {
  await page.goto('/planner/');
  await targetRate(page).fill('600');
  await expect(page.getByText('Updating')).toHaveCount(0);
  await page.getByRole('button', { name: 'Advice', exact: true }).click();
  const shards = page
    .getByRole('group', { name: 'What you have to spend' })
    .getByRole('spinbutton', { name: /^Power Shards/ });
  await shards.fill('0');
  const suggested = page.getByRole('region', { name: 'Power Shards' });
  await expect(suggested.getByText(/more than you have$/).first()).toBeVisible();
  await expect(page.locator('.totals [data-over]')).toHaveCount(0);
  await suggested
    .getByRole('button', { name: /^Overclock/ })
    .first()
    .click();
  await expect(page.getByText(/^This plan needs \d+ more Power Shards than you have\.$/)).toBeVisible();
  await expect(page.locator('.totals [data-over]')).toHaveCount(1);
  await shards.fill('');
  await expect(page.locator('.totals [data-over]')).toHaveCount(0);
});

test('lists machines by stage or by machine, and filters to one machine', async ({ page }) => {
  await page.goto('/planner/');
  await page.getByRole('button', { name: 'Build list', exact: true }).click();
  const list = page.getByRole('region', { name: 'Build list' });
  const key = page.getByRole('list', { name: 'Machine key' });
  const recipes = () => list.locator('tbody tr:not(.stage) th').allInnerTexts();
  await expect(list.locator('tbody tr:not(.stage)').first()).toBeVisible();
  const all = await recipes();
  await page.getByRole('button', { name: 'By machine' }).click();
  expect((await recipes()).sort()).toEqual([...all].sort());
  const [first] = await key.getByRole('button').all();
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  const machine = await list.locator('tbody tr.stage th > span').first().innerText();
  for (const cell of await list.locator('tbody tr:not(.stage) td:nth-child(2)').allInnerTexts())
    expect(cell).toContain(machine);
  await first.click();
  expect((await recipes()).length).toBe(all.length);
});

test('walks through the setup one step at a time, or shows every setting', async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('reloaded')) localStorage.setItem('ficsitops.setup', 'guided');
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/planner/');
  await expect(page.getByText('Step 1 of 9')).toBeVisible();
  await expect(page.getByText('What do you want to make?')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Power', exact: true })).toHaveCount(0);
  const goal = page.getByRole('button', { name: /^Goal/ });
  await goal.click();
  await expect(goal).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByText('What do you want to make?')).toHaveCount(0);
  await goal.click();
  await expect(goal).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Next: Progress' }).click();
  await expect(page.getByText('Step 2 of 9')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Use only what I have unlocked' })).toBeVisible();
  await page.getByRole('button', { name: /^Power/ }).click();
  await page
    .getByRole('combobox', { name: 'Power', exact: true })
    .selectOption({ label: 'Synth Burner burning Synth Mash' });
  await expect(page.getByRole('button', { name: /^Power Synth Burner/ })).toBeVisible();
  await page.getByRole('button', { name: 'Next: Save on' }).click();
  await expect(page.getByText('All set.', { exact: false })).toBeVisible();
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes }) => [id, nodes[0].html])).toEqual([]);

  await page.getByRole('button', { name: 'All settings' }).click();
  await expect(page.getByRole('combobox', { name: 'Power', exact: true })).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem('reloaded', '1'));
  await page.reload();
  await expect(page.getByRole('button', { name: 'All settings' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'About Power' }).click();
  await expect(page.getByText('the plan also makes its fuel and water')).toBeVisible();
});

test('speeds up every machine, one machine type or one recipe, and the finest setting wins', async ({ page }) => {
  await page.goto('/planner/');
  await expect(graph(page)).toBeVisible();
  const totals = page.locator('.totals').first();
  await targetRate(page).fill('600');
  await page.getByRole('spinbutton', { name: 'Highest clock for every machine' }).fill('250');
  await expect(page.getByText('250% clock', { exact: true })).toBeVisible();
  await expect(totals).toContainText(/Power Shards\s*[1-9]/);
  await page.getByRole('combobox', { name: 'Synth Mixer Somersloops' }).selectOption('2');
  await expect(totals).toContainText(/Somersloops\s*[1-9]/);

  await graph(page)
    .getByRole('button', { name: /^Recipe Synth Mash/ })
    .click();
  const clock = inspector(page).getByRole('combobox', { name: 'Highest clock' });
  await expect(clock.locator('option:checked')).toHaveText('Plan setting (250%)');
  await clock.selectOption({ label: '100% (0 shards)' });
  const clear = page.getByRole('button', { name: 'Clear Synth Mash settings' });
  await expect(clear).toBeVisible();
  await clear.click();
  await expect(clear).toHaveCount(0);
  await expect(clock.locator('option:checked')).toHaveText('Plan setting (250%)');
});

test('picks items by typing, with the keyboard, and remembers recent ones', async ({ page }) => {
  await page.goto('/planner/');
  const field = page.getByRole('combobox', { name: 'Target 1 item' });
  await field.click();
  await field.fill('pla');
  const list = page.getByRole('listbox', { name: 'Target 1 item' });
  await expect(list.getByRole('option', { name: 'Synth Plate' })).toBeVisible();
  await field.press('Enter');
  await expect(field).toHaveValue('Synth Plate');
  await expect(list).toBeHidden();
  await field.click();
  await field.fill('mash');
  await field.press('ArrowDown');
  await field.press('Escape');
  await expect(field).toHaveValue('Synth Plate');
  await page.getByRole('combobox', { name: 'Target 2 item' }).click();
  await expect(
    page
      .getByRole('listbox', { name: 'Target 2 item' })
      .getByRole('group', { name: 'Recent' })
      .getByRole('option', { name: 'Synth Plate' }),
  ).toBeVisible();
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes }) => [id, nodes[0].html])).toEqual([]);
});

test('resizes the side panels by dragging or with the keyboard, and keeps the widths', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/planner/');
  const setup = page.locator('.plan');
  const before = (await setup.boundingBox())!.width;
  const handle = page.getByRole('separator', { name: 'Resize plan setup' });
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await setup.boundingBox())!.width).toBeGreaterThan(before + 100);
  const dragged = (await setup.boundingBox())!.width;
  await page.reload();
  await expect.poll(async () => Math.round((await setup.boundingBox())!.width)).toBe(Math.round(dragged));

  const inspectorHandle = page.getByRole('separator', { name: 'Resize inspector' });
  const wide = Number(await inspectorHandle.getAttribute('aria-valuenow'));
  await inspectorHandle.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(inspectorHandle).toHaveAttribute('aria-valuenow', String(wide + 24));
  await handle.focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => Math.round((await setup.boundingBox())!.width)).toBe(Math.round(before));
});

test('opens long setup steps in a wider view', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/planner/');
  await expect(graph(page)).toBeVisible();
  await page.getByRole('group', { name: 'Recipes the plan may use' }).waitFor();
  await page.getByRole('button', { name: 'Open in a wider view' }).nth(1).click();
  const wide = page.getByRole('dialog', { name: /^Recipes/ });
  await expect(wide).toBeVisible();
  await expect(page.getByRole('group', { name: 'Recipes the plan may use' })).toHaveCount(1);
  const recipesOn = wide.getByRole('checkbox', { checked: true });
  const standard = await recipesOn.count();
  await wide.getByRole('button', { name: 'Standard only' }).click();
  await expect(recipesOn).toHaveCount(standard);
  await wide.getByRole('button', { name: 'Every alternate on' }).click();
  await expect(wide).toContainText(/\d+ alternates? on/);
  const chips = wide.getByRole('group', { name: 'Alternates on' }).getByRole('button', { name: /^Switch off / });
  const before = await chips.count();
  expect(before).toBeGreaterThan(0);
  await chips.first().click();
  await expect(chips).toHaveCount(before - 1);
  const trim = wide.getByRole('button', { name: /^Switch off the \d+ unused$/ });
  await expect(trim).toBeVisible();
  await trim.click();
  await expect(trim).toHaveCount(0);
  await wide.getByRole('button', { name: 'In this plan' }).click();
  await expect(wide.locator('.recipe-used').first()).toBeVisible();
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes }) => [id, nodes[0].html])).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(wide).toHaveCount(0);
  await expect(page.getByText(/^\d+ alternates? on$/)).toBeVisible();
});

test('plans the fuel for its own generators', async ({ page }) => {
  await page.goto('/planner/');
  await page
    .getByRole('combobox', { name: 'Power', exact: true })
    .selectOption({ label: 'Synth Burner burning Synth Mash' });
  await expect(page.locator('.result .notice').first()).toContainText(
    /Synth Burner burning Synth Mash make .* MW for a peak of/,
  );
  await expect(graph(page).getByRole('button', { name: /^Power plant Synth Burner/ })).toBeVisible();
  const shards = page.locator('.totals div').filter({ hasText: 'Power Shards' }).locator('dd');
  const before = Number(await shards.innerText());
  await page.getByRole('combobox', { name: 'Generator clock' }).selectOption('2.5');
  await expect(page.locator('.result .notice').first()).toContainText(/Synth Burner at 250% burning Synth Mash/);
  await expect(shards).not.toHaveText(String(before));
  await page.getByRole('combobox', { name: 'Generator clock' }).selectOption('1');
  await expect(page.locator('.result .notice').first()).not.toContainText('at 250%');
  await page.getByRole('button', { name: 'Also build a set number of another generator' }).click();
  await page.getByRole('spinbutton', { name: 'How many' }).fill('40');
  await expect(page.getByText('Covers the rest')).toBeVisible();
  await expect(page.locator('.result .notice').first()).toContainText(/40 × Synth Burner burning Synth Mash/);
});

test('says what to do with a by-product', async ({ page }) => {
  await page.goto('/planner/');
  await page.getByText('These by-products need an outlet, or production will stop').click();
  await page.getByRole('button', { name: 'Find a use for them' }).click();
  const advice = page.locator('.advice');
  await expect(advice.getByRole('heading', { name: /^Synth Slag, / })).toBeVisible();
  await advice.getByRole('button', { name: 'Find a use for them' }).click();
  await expect(advice.getByText('No single recipe uses all of it.')).toBeVisible();
});

test('keeps several plans, and names, reopens and deletes them', async ({ page }) => {
  await page.goto('/planner/');
  const menu = page.locator('.plans');
  const openMenu = () => menu.locator('summary').click();
  await targetRate(page).fill('33');
  await openMenu();
  await menu.getByLabel('Plan name').fill('First factory');
  await menu.getByRole('button', { name: 'New plan' }).click();
  await expect(menu.locator('summary')).toContainText('Untitled plan');
  await pickItem(page, 'Target 1 item', 'Synth Plate');
  await targetRate(page).fill('44');
  await openMenu();
  await menu.getByRole('button', { name: /^First factory/ }).click();
  await expect(targetRate(page)).toHaveValue('33');
  await expect.poll(async () => (await stored(page)).plan?.targets[0].rate).toBe('33');
  await page.reload();
  await expect(menu.locator('summary')).toContainText('First factory');
  await expect(targetRate(page)).toHaveValue('33');

  page.on('dialog', (dialog) => void dialog.accept());
  await openMenu();
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes }) => [id, nodes[0].html])).toEqual([]);
  await menu.getByRole('button', { name: 'Delete this plan' }).click();
  await openMenu();
  await expect(menu.getByRole('listitem')).toHaveCount(1);
  await menu.getByRole('button', { name: /^Synth Plate/ }).click();
  await expect(targetRate(page)).toHaveValue('44');
});

test('a shared link opens as a new plan and keeps the one already there', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/planner/');
  await targetRate(page).fill('33');
  await page.getByRole('button', { name: 'Share' }).click();
  const panel = page.getByRole('dialog', { name: 'Share this plan' });
  await expect(panel.getByRole('button', { name: 'Copied' })).toBeVisible();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  await expect(panel.getByRole('textbox', { name: 'Link to this plan' })).toHaveValue(link);
  expect(link).toMatch(/#p=[\w-]+$/);
  expect(link.length).toBeLessThan(300);
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes }) => [id, nodes[0].html])).toEqual([]);
  await page.keyboard.press('Escape');
  await targetRate(page).fill('55');
  await expect.poll(async () => (await stored(page)).plan?.targets[0].rate).toBe('55');

  await page.goto(link);
  await expect(page.getByRole('alert')).toContainText('This is a shared plan');
  await expect(targetRate(page)).toHaveValue('33');
  expect(new URL(page.url()).hash).toBe('');
  await page.locator('.plans summary').click();
  await page
    .locator('.plans')
    .getByRole('listitem')
    .getByRole('button', { name: /^Synth Plate/ })
    .click();
  await expect(targetRate(page)).toHaveValue('55');

  await expect.poll(async () => (await stored(page)).plan?.targets[0].rate).toBe('55');
  await page.goto('/planner/#plan=broken');
  await expect(page.getByRole('alert')).toContainText('The shared link is damaged');
  await expect(targetRate(page)).toHaveValue('55');
});

test('still plans when the browser refuses storage', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', {
      value: {
        open() {
          throw new Error('blocked');
        },
      },
    });
  });
  await page.goto('/planner/');
  await expect(page.getByText('Changes are not being saved in this browser')).toBeVisible();
  await expect(graph(page)).toBeVisible();
});

test('fits a narrow screen and passes the accessibility checks in every view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/planner/');
  await expect(graph(page)).toBeVisible();
  await graph(page)
    .getByRole('button', { name: /^Recipe Synth Reclaim/ })
    .click();
  for (const view of ['Graph', 'Build list', 'Resources', 'Flow table', 'Advice']) {
    await page.getByRole('button', { name: view, exact: true }).click();
    if (view === 'Build list') await page.getByRole('button', { name: 'By machine' }).click();
    if (view === 'Advice') {
      await page.getByRole('button', { name: 'Compare recipes and Somersloops' }).click();
      await expect(page.getByRole('heading', { name: 'Where Somersloops help most' })).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), view).toBe(true);
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(
      result.violations.map(({ id, nodes }) => [id, nodes[0].html]),
      view,
    ).toEqual([]);
  }
});

test('a cleared plan can be undone or started again from a picture', async ({ page }) => {
  await page.goto('/planner/');
  const target = page.getByRole('combobox', { name: 'Target 1 item' });
  const rate = targetRate(page);
  await expect(target).toHaveValue('Synth Plate');
  await rate.fill('45');
  await page.getByRole('button', { name: 'Clear plan' }).click();
  await expect(target).toHaveValue('');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(rate).toHaveValue('45');
  await page.getByRole('button', { name: 'Redo' }).click();
  await page.getByRole('region', { name: 'Common parts' }).getByRole('button', { name: 'Synth Plate' }).click();
  await expect(target).toHaveValue('Synth Plate');
  await expect(graph(page).getByRole('button', { name: /^Target Synth Plate/ })).toContainText('10 /min');
  await expect(graph(page).getByRole('button', { name: /× Synth Miner/ })).toBeVisible();
  await expect(graph(page).locator('.link-tier').first()).toHaveText('Mk.1');
});
