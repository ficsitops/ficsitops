import { expect, test, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, preview, type PreviewServer } from 'vite';

test.describe.configure({ mode: 'serial' });

let server: PreviewServer;
let url: string;
async function serve(version: string) {
  const folder = await mkdtemp(join(tmpdir(), 'ficsitops-site-'));
  const payload = JSON.parse(await readFile('apps/web/src/sample/dataset.json', 'utf8')) as {
    datasetId?: string;
    game: { version: string };
  };
  delete payload.datasetId;
  payload.game.version = `9.9.${version}`;
  const keys = new Set<string>();
  JSON.stringify(payload, (key, value: unknown) => {
    keys.add(key);
    return value;
  });
  const hash = createHash('sha256')
    .update(JSON.stringify(payload, [...keys].sort()))
    .digest('hex');
  const dataset = { ...payload, datasetId: `sha256:${hash}` };
  await writeFile(join(folder, 'dataset.json'), JSON.stringify(dataset));
  await writeFile(
    join(folder, 'names.json'),
    JSON.stringify({
      datasetId: dataset.datasetId,
      locale: 'en-US',
      names: { Desc_SynthPlate_C: `Site Plate ${version}` },
    }),
  );
  process.env.FICSITOPS_GAME_DATA = folder;
  const site = {
    root: 'apps/web',
    configFile: 'apps/web/vite.config.ts',
    logLevel: 'error' as const,
    build: { outDir: join(folder, 'site') },
  };
  try {
    await build(site);
  } finally {
    delete process.env.FICSITOPS_GAME_DATA;
  }
  server = await preview({
    ...site,
    preview: { host: '127.0.0.1', port: url ? Number(new URL(url).port) : 4391, strictPort: !!url },
  });
  url ??= server.resolvedUrls!.local[0];
}
test.afterEach(() => server.close());

async function pickItem(page: Page, name: string, label: string) {
  const field = page.getByRole('combobox', { name });
  await field.click();
  await field.fill(label);
  await page.getByRole('listbox', { name }).getByRole('option', { name: label, exact: true }).first().click();
}

test('starts with the game data the site comes with, and moves to newer data without losing the plan', async ({
  page,
}) => {
  await serve('1');
  await page.goto(`${url}planner/`);
  await expect(page.getByText('Satisfactory 9.9.1')).toBeVisible();
  await pickItem(page, 'Target 1 item', 'Site Plate 1');
  await page.getByRole('spinbutton', { name: 'Target 1 rate per minute' }).fill('42');
  await expect(page.locator('.plans summary')).toContainText('Site Plate 1');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise((resolve) => {
            const open = indexedDB.open('ficsitops');
            open.onsuccess = () => {
              const read = open.result.transaction('workspace').objectStore('workspace').get('plan');
              read.onsuccess = () => resolve((read.result as { targets: { rate: string }[] }).targets[0].rate);
            };
          }),
      ),
    )
    .toBe('42');

  await server.close();
  await serve('2');
  await page.goto(`${url}planner/`);
  await expect(page.getByText('Satisfactory 9.9.2')).toBeVisible();
  await expect(page.getByRole('spinbutton', { name: 'Target 1 rate per minute' })).toHaveValue('42');
  await expect(page.getByRole('alert')).toContainText('The game data changed after this plan was saved');
});

test('replaces the sample once the site has game data', async ({ page }) => {
  await serve('1');
  await page.goto(url);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('ficsitops', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('workspace');
        open.onsuccess = () => {
          const write = open.result.transaction('workspace', 'readwrite');
          const workspace = write.objectStore('workspace');
          workspace.put(null, 'game');
          workspace.put('sample', 'gameId');
          workspace.put('first', 'planId');
          workspace.put({ format: 'ficsitops-plan' }, 'plan');
          write.oncomplete = () => resolve();
        };
      }),
  );
  await page.goto(`${url}planner/`);
  await expect(page.getByText('Satisfactory 9.9.1')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});
