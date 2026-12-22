import { scheduleMachines } from '../../../packages/solver/src/schedule-machines.ts';
import type { Operation } from '../../../packages/solver/src/load-dataset.ts';
import { amount, megawatts, number } from '../src/format.ts';
import { purities } from '../src/logistics.ts';
import { ratePerMinute, type Catalog, type CatalogItem } from './catalog.ts';
import { html, jsonLd, type Html } from './html.ts';

export const SITE = 'https://ficsitops.app';
export type Picture = (id: string, size: number) => Html | null;
export type Page = { path: string; title: string; description: string; body: Html; data: Html };
type View = { catalog: Catalog; picture: Picture };

const popular = [
  'Desc_IronPlate_C',
  'Desc_IronPlateReinforced_C',
  'Desc_ModularFrame_C',
  'Desc_Rotor_C',
  'Desc_Motor_C',
  'Desc_SpaceElevatorPart_1_C',
  'Desc_SteelPlate_C',
  'Desc_SteelPlateReinforced_C',
  'Desc_Plastic_C',
  'Desc_Rubber_C',
  'Desc_LiquidTurboFuel_C',
  'Desc_Computer_C',
  'Desc_ModularFrameHeavy_C',
  'Desc_AluminumPlate_C',
  'Desc_ComputerSuper_C',
  'Desc_MotorLightweight_C',
  'Desc_NuclearFuelRod_C',
  'Desc_CrystalShard_C',
];

export const plannerLink = (itemId: string, perMinute: number) =>
  `/planner/?make=${encodeURIComponent(itemId)}&rate=${perMinute}`;
const pageLink = ({ slug }: CatalogItem) => `/items/${slug}/`;

const tile = (item: CatalogItem, picture: Picture) =>
  html`<li>
    <a href="${pageLink(item)}">${picture(item.id, 56)}<span>${item.name}</span></a>
  </li>`;

export function popularItems({ catalog, picture }: View): Html {
  const chosen = popular.flatMap((id) => catalog.byId.get(id) ?? []);
  const shown = chosen.length ? chosen : catalog.items.filter(({ resource }) => !resource);
  return html`<ul class="item-grid">
      ${shown.map((item) => tile(item, picture))}
    </ul>
    <p class="all-items"><a href="/items/">See all ${catalog.items.length} items</a></p>`;
}

export function itemOptions({ items, byId }: Catalog): Html {
  const first = byId.get('Desc_ModularFrame_C')?.id;
  return html`${items
    .filter(({ resource, recipes }) => !resource && recipes.length > 0)
    .map(({ id, name }) =>
      id === first
        ? html`<option value="${id}" selected>${name}</option>`
        : html`<option value="${id}">${name}</option>`,
    )}`;
}

function itemLink({ catalog, picture }: View, id: string): Html {
  const item = catalog.byId.get(id);
  return html`<span class="pictured"
    >${picture(id, 28)}${item ? html`<a href="${pageLink(item)}">${item.name}</a>` : catalog.label(id)}</span
  >`;
}

const unitOf = ({ loaded }: Catalog, id: string) => (loaded.dataset.items[id].unit === 'm3' ? 'm³/min' : '/min');

const flows = (view: View, operation: Operation, side: 'inputs' | 'outputs') =>
  html`<ul>
    ${operation[side].map(
      ({ itemId }) =>
        html`<li>
          ${itemLink(view, itemId)}
          <span class="rate">${amount(ratePerMinute(operation, side, itemId))} ${unitOf(view.catalog, itemId)}</span>
        </li>`,
    )}
  </ul>`;

function powerOf(operation: Operation) {
  const schedule = scheduleMachines(operation, operation.baseCyclesPerMinute, {});
  return schedule.ok ? megawatts(schedule.row.power) : 'Unknown';
}

function recipeTable(view: View, operations: readonly Operation[], caption: string): Html {
  const { label } = view.catalog;
  return html`<div class="table-wrap" role="region" aria-label="${caption}" tabindex="0">
    <table class="recipes">
      <caption class="visually-hidden">
        ${caption}
      </caption>
      <thead>
        <tr>
          <th scope="col">Recipe</th>
          <th scope="col">Takes</th>
          <th scope="col">Makes</th>
          <th scope="col">Made in</th>
        </tr>
      </thead>
      <tbody>
        ${operations.map(
          (operation) =>
            html`<tr>
              <th scope="row">
                ${label(operation.recipeId).replace(/^Alternate: /, '')}
                ${operation.variant === 'alternate' && html`<small>Alternate recipe</small>`}
              </th>
              <td>${flows(view, operation, 'inputs')}</td>
              <td>${flows(view, operation, 'outputs')}</td>
              <td>
                <span class="pictured">${view.picture(operation.buildingId, 28)}${label(operation.buildingId)}</span>
                <small>${powerOf(operation)}</small>
              </td>
            </tr>`,
        )}
      </tbody>
    </table>
  </div>`;
}

function exampleSection(view: View, item: CatalogItem): Html | null {
  if (!item.example) return null;
  const { catalog, picture } = view;
  const { perMinute, plan } = item.example;
  const rate = `${amount(perMinute)}${unitOf(catalog, item.id) === 'm³/min' ? ' m³' : ''} a minute`;
  const machines = plan.machines.reduce((sum, row) => sum + row.machines, 0);
  const power = plan.totals.averageMw ?? plan.totals.maxMw;
  return html`<section class="item-section" aria-labelledby="example">
    <h2 id="example">What ${rate} takes</h2>
    <p>
      The whole line from raw resources, with standard recipes and no overclocking. Miners and other extractors are not
      counted.
    </p>
    <dl class="facts">
      <div>
        <dt>Machines</dt>
        <dd>${number(machines)}</dd>
      </div>
      <div>
        <dt>Power</dt>
        <dd>${number(power, 1)} MW</dd>
      </div>
      ${plan.resources
        .filter((row) => row.perMinute > 0)
        .map(
          (row) =>
            html`<div>
              <dt>${catalog.label(row.itemId)}</dt>
              <dd>${amount(row.perMinute)} ${unitOf(catalog, row.itemId)}</dd>
            </div>`,
        )}
    </dl>
    <ul class="steps-list">
      ${plan.machines.map(
        (row) =>
          html`<li>
            <span class="pictured">${picture(row.buildingId, 28)}${catalog.label(row.recipeId)}</span>
            <span class="rate">${number(row.machines)} × ${catalog.label(row.buildingId)}</span>
          </li>`,
      )}
    </ul>
    <a class="button primary big" href="${plannerLink(item.id, perMinute)}">Open this plan</a>
  </section>`;
}

function extractionSection({ catalog, picture }: View, item: CatalogItem): Html | null {
  const sources = catalog.loaded.extractionSources.filter(({ itemId }) => itemId === item.id);
  if (!sources.length) return null;
  const unit = unitOf(catalog, item.id);
  return html`<section class="item-section" aria-labelledby="extraction">
    <h2 id="extraction">How fast can you extract ${item.name}?</h2>
    <p>
      Rates for one extractor at 100% clock. Overclocking to 250% multiplies them by 2.5, up to what the belt or pipe
      carries.
    </p>
    <div class="table-wrap" role="region" aria-label="Extraction rates" tabindex="0">
      <table>
        <thead>
          <tr>
            <th scope="col">Extractor</th>
            <th scope="col">Impure</th>
            <th scope="col">Normal</th>
            <th scope="col">Pure</th>
          </tr>
        </thead>
        <tbody>
          ${sources.map(
            (source) =>
              html`<tr>
                <th scope="row">
                  <span class="pictured">${picture(source.buildingId, 28)}${catalog.label(source.buildingId)}</span>
                </th>
                ${
                  source.purityMultiplier
                    ? purities.map(
                        (purity) =>
                          html`<td>
                            ${amount(source.baseOutputPerMinute * source.purityMultiplier![purity])} ${unit}
                          </td>`,
                      )
                    : html`<td colspan="3">${amount(source.baseOutputPerMinute)} ${unit}, wherever it stands</td>`
                }
              </tr>`,
          )}
        </tbody>
      </table>
    </div>
  </section>`;
}

const breadcrumbs = (trail: readonly (readonly [string, string])[]) => ({
  '@type': 'BreadcrumbList',
  itemListElement: trail.map(([name, path], index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name,
    item: SITE + path,
  })),
});

function summary(catalog: Catalog, item: CatalogItem) {
  const [main] = item.recipes;
  if (item.resource || !main)
    return `${item.name} is a raw resource. See how fast each extractor takes it from impure, normal and pure nodes.`;
  const inputs = main.inputs.map(
    ({ itemId }) => `${amount(ratePerMinute(main, 'inputs', itemId))} ${catalog.label(itemId)}`,
  );
  return `One ${catalog.label(main.buildingId)} makes ${amount(ratePerMinute(main, 'outputs', item.id))} ${item.name} a minute from ${inputs.join(', ')}.`;
}

export function itemPage(view: View, item: CatalogItem): Page {
  const { catalog, picture } = view;
  const { sink, stackSize, unit } = catalog.loaded.dataset.items[item.id];
  const alternates = item.recipes.filter(({ variant }) => variant === 'alternate').length;
  const path = pageLink(item);
  const about = summary(catalog, item);
  return {
    path,
    title: item.resource
      ? `${item.name} in Satisfactory: Extraction Rates and Uses`
      : `${item.name} Recipe and Calculator for Satisfactory`,
    description: `${about} ${alternates ? `${alternates} alternate ${alternates === 1 ? 'recipe' : 'recipes'}, ` : ''}${item.resource ? 'Plus what it is used for.' : 'machines, power and raw resources, and what it is used for.'}`,
    data: jsonLd({
      '@context': 'https://schema.org',
      ...breadcrumbs([
        ['Satisfactory calculator', '/'],
        ['Items', '/items/'],
        [item.name, path],
      ]),
    }),
    body: html`<nav class="breadcrumbs" aria-label="Breadcrumb">
        <a href="/">Calculator</a> <a href="/items/">Items</a>
      </nav>
      <header class="item-head">
        ${picture(item.id, 96)}
        <div>
          <h1>${item.name}</h1>
          <p>${about}</p>
          <p class="fine">
            ${unit === 'item' && `Stacks to ${number(stackSize ?? 1)}. `}${sink.kind === 'allowed' && sink.points > 0 && `Worth ${number(sink.points)} AWESOME Sink points.`}
          </p>
        </div>
      </header>
      ${
        !item.resource &&
        html`<form class="calculate" action="/planner/">
          <input type="hidden" name="make" value="${item.id}" />
          <label for="rate">${item.name} per minute${unit === 'm3' && ' (m³)'}</label>
          <input
            id="rate"
            name="rate"
            type="number"
            min="0.01"
            step="any"
            required
            value="${item.example?.perMinute ?? 10}"
          />
          <button class="button primary big">Calculate</button>
        </form>`
      }
      ${extractionSection(view, item)}
      ${
        item.recipes.length > 0 &&
        html`<section class="item-section" aria-labelledby="recipes">
          <h2 id="recipes">How to make ${item.name}</h2>
          <p>Rates for one machine at 100% clock.</p>
          ${recipeTable(view, item.recipes, `Recipes that make ${item.name}`)}
        </section>`
      }
      ${exampleSection(view, item)}
      ${
        item.usedIn.length > 0 &&
        html`<section class="item-section" aria-labelledby="uses">
          <h2 id="uses">What ${item.name} is used for</h2>
          ${recipeTable(view, item.usedIn, `Recipes that use ${item.name}`)}
        </section>`
      }`,
  };
}

export function itemIndex({ catalog, picture }: View): Page {
  const sections = [
    ['Raw resources', catalog.items.filter(({ resource }) => resource)],
    ['Parts and products', catalog.items.filter(({ resource }) => !resource)],
  ] as const;
  return {
    path: '/items/',
    title: 'Satisfactory Items: Every Recipe and Production Rate',
    description: `All ${catalog.items.length} Satisfactory items with their recipes, alternates, machines, power and rates a minute. Open any of them in the calculator.`,
    data: jsonLd({
      '@context': 'https://schema.org',
      ...breadcrumbs([
        ['Satisfactory calculator', '/'],
        ['Items', '/items/'],
      ]),
    }),
    body: html`<nav class="breadcrumbs" aria-label="Breadcrumb"><a href="/">Calculator</a></nav>
      <header class="item-head">
        <div>
          <h1>Satisfactory items and recipes</h1>
          <p>Pick an item to see how to make it, what it takes a minute, and where it goes next.</p>
        </div>
      </header>
      ${sections.map(
        ([title, items]) =>
          html`<section class="item-section">
            <h2>${title}</h2>
            <ul class="item-grid">
              ${items.map((item) => tile(item, picture))}
            </ul>
          </section>`,
      )}`,
  };
}

export const notFound = (): Page => ({
  path: '/404.html',
  title: 'Page not found',
  description: 'This page does not exist.',
  data: html`<meta name="robots" content="noindex" />`,
  body: html`<header class="item-head">
    <div>
      <h1>Page not found</h1>
      <p>
        There is nothing at this address. Try the <a href="/items/">item list</a> or
        <a href="/planner/">open the planner</a>.
      </p>
    </div>
  </header>`,
});

export const allPages = (view: View): Page[] => [
  itemIndex(view),
  ...view.catalog.items.map((item) => itemPage(view, item)),
];

export const sitemap = (paths: readonly string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths
    .map((path) => `  <url><loc>${SITE}${path}</loc></url>\n`)
    .join('')}</urlset>\n`;
