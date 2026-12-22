import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('the front page leads to the planner and its example list counts machines', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Satisfactory Calculator for the whole factory.');
  await expect(page.getByText('7 of 14 machines')).toBeVisible();
  for (const name of ['Iron Rod', 'Screws', 'Reinforced Iron Plate'])
    await page.getByRole('checkbox', { name }).check();
  await expect(page.getByText('All 14 built')).toBeVisible();
  await page.getByLabel('Clock speed in percent').fill('250');
  await expect(page.locator('#clock-count')).toHaveText('5');
  await expect(page.locator('#clock-shards')).toHaveText('14');
  await expect(page.locator('#clock-total')).toHaveText('239 MW');
  await expect(page.getByRole('link', { name: 'Donate' })).toHaveAttribute('href', 'https://ko-fi.com/ficsitops');
  const outside = await page
    .locator('a[href^="http"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href')!));
  expect(
    outside.filter(
      (href) => href !== 'https://ko-fi.com/ficsitops' && !href.startsWith('https://github.com/ficsitops/ficsitops'),
    ),
  ).toEqual([]);
  await expect(page.getByRole('link', { name: 'Report a problem' })).toHaveAttribute(
    'href',
    'https://github.com/ficsitops/ficsitops/issues/new/choose',
  );
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes }) => [id, nodes[0].html])).toEqual([]);
  await page.getByRole('link', { name: 'Open the planner' }).click();
  await expect(page.getByRole('region', { name: 'Production graph' })).toBeVisible();
});

test('nothing runs off the side of a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const path of ['/', '/items/', '/planner/']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    if (path === '/planner/') await expect(page.getByRole('region', { name: 'Production graph' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});

test('the front page tells search engines and link previews what it is', async ({ page, request }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/Satisfactory Calculator/);
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', 'https://ficsitops.app/');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    'content',
    'https://ficsitops.app/og-image.png',
  );
  const data = JSON.parse((await page.locator('script[type="application/ld+json"]').textContent()) ?? '{}');
  expect(data['@graph'].map((entry: { '@type': string }) => entry['@type'])).toEqual([
    'WebApplication',
    'WebSite',
    'FAQPage',
  ]);
  for (const { name } of data['@graph'][2].mainEntity)
    await expect(page.locator('summary', { hasText: name })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'What you get' })).toHaveCount(0);
  for (const path of ['/robots.txt', '/sitemap.xml', '/og-image.png'])
    expect((await request.get(path)).ok()).toBe(true);
});

test('an item page shows its recipes and opens the planner with that item', async ({ page, request }) => {
  await page.goto('/items/');
  const item = page.locator('.item-grid').last().getByRole('link').first();
  const name = (await item.textContent())!.trim();
  await item.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
    'href',
    /^https:\/\/ficsitops\.app\/items\/[\w-]+\/$/,
  );
  await expect(page.getByRole('heading', { name: `How to make ${name}` })).toBeVisible();
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(result.violations.map(({ id, nodes }) => [id, nodes[0].html])).toEqual([]);
  expect(await (await request.get('/sitemap.xml')).text()).toContain(new URL(page.url()).pathname);
  await page.getByLabel(`${name} per minute`).fill('30');
  await page.getByRole('button', { name: 'Calculate' }).click();
  await expect(page.getByRole('region', { name: 'Production graph' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Target 1 item' })).toHaveValue(name);
  await expect(page).toHaveURL(/\/planner\/$/);
});

test('the front page calculator opens the planner with the chosen item', async ({ page }) => {
  await page.goto('/');
  const chosen = await page.getByLabel('I want to make').locator('option:checked').textContent();
  await page.getByRole('button', { name: 'Calculate' }).click();
  await expect(page.getByRole('combobox', { name: 'Target 1 item' })).toHaveValue(chosen!.trim());
});

test('a link to an unknown item says so', async ({ page }) => {
  await page.goto('/planner/?make=Nothing&rate=5');
  await expect(page.getByText('The link asked for an item or rate the planner does not know.')).toBeVisible();
});
