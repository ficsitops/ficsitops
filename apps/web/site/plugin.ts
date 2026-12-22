import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import loadHighs from 'highs';
import type { Plugin } from 'vite';
import { highsSolver } from '../../../packages/solver/src/linear-program.ts';
import { loadProductionDataset } from '../../../packages/solver/src/load-dataset.ts';
import { namesSchema } from '../src/game-data.ts';
import { buildCatalog } from './catalog.ts';
import { html, trusted, type Html } from './html.ts';
import { allPages, itemOptions, notFound, popularItems, SITE, sitemap, type Page, type Picture } from './item-pages.ts';

const files = ['dataset.json', 'names.json'];
const types: Readonly<Record<string, string>> = { json: 'application/json', webp: 'image/webp' };
const web = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

const iconsIn = (folder: string) =>
  existsSync(join(folder, 'icons')) ? readdirSync(join(folder, 'icons')).filter((file) => file.endsWith('.webp')) : [];

const pictures =
  (icons: ReadonlySet<string>, version: string): Picture =>
  (id, size) =>
    icons.has(`${id}.webp`)
      ? html`<img
          src="/game-data/icons/${id}.webp?v=${encodeURIComponent(version)}"
          alt=""
          width="${size}"
          height="${size}"
          loading="lazy"
          decoding="async"
        />`
      : null;

async function readSite(folder: string | null, icons: readonly string[]) {
  const loaded = await loadProductionDataset(
    readJson(folder ? join(folder, files[0]) : web('src/sample/dataset.json')),
  );
  if (!loaded.ok) throw new Error(`The game data is not valid: ${loaded.diagnostics[0].message}`);
  const names = folder ? namesSchema.parse(readJson(join(folder, files[1]))) : null;
  const catalog = buildCatalog(loaded, names, highsSolver(await loadHighs()));
  const view = { catalog, picture: pictures(new Set(icons), loaded.dataset.datasetId) };
  return { view, pages: allPages(view) };
}

function shell(home: string, page: Page, stylesheet: string): string {
  const part = (pattern: RegExp): Html => trusted(home.match(pattern)?.[0] ?? '');
  return html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <meta name="theme-color" content="#15191e" />
        <title>${page.title} | FicsitOps</title>
        <meta name="description" content="${page.description}" />
        <link rel="canonical" href="${SITE}${page.path}" />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="FicsitOps" />
        <meta property="og:url" content="${SITE}${page.path}" />
        <meta property="og:title" content="${page.title}" />
        <meta property="og:description" content="${page.description}" />
        <meta property="og:image" content="${SITE}/og-image.png" />
        <meta name="twitter:card" content="summary_large_image" />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <link rel="manifest" href="/site.webmanifest" />
        <link rel="stylesheet" href="${stylesheet}" />
        ${page.data}
      </head>
      <body>
        <svg width="0" height="0" style="position: absolute" aria-hidden="true">
          ${part(/<symbol id="i-github"[\s\S]*?<\/symbol>/)}
        </svg>
        <a href="#main" class="skip-link">Skip to content</a>
        ${part(/<header class="site-header">[\s\S]*?<\/header>/)}
        <main id="main" class="item-page">${page.body}</main>
        ${part(/<footer>[\s\S]*?<\/footer>/)}
      </body>
    </html>`.html;
}

export function site(folder: string | null): Plugin {
  const icons = folder ? iconsIn(folder) : [];
  const served = folder ? [...files, ...icons.map((file) => `icons/${file}`)] : [];
  const id = folder && (readJson(join(folder, files[0])) as { datasetId: string }).datasetId;
  let content: ReturnType<typeof readSite> | undefined;
  const read = () => (content ??= readSite(folder, icons));
  const home = () => readFileSync(web('index.html'), 'utf8');
  const picture = pictures(new Set(icons), id ?? '');
  return {
    name: 'ficsitops-site',
    config: () => ({
      define: { __GAME_DATA_ID__: JSON.stringify(id), __GAME_IMAGES__: JSON.stringify(icons.length > 0) },
    }),
    configureServer(server) {
      for (const file of served) {
        server.middlewares.use(`/game-data/${file}`, (_, response) => {
          response.setHeader('Content-Type', types[file.split('.').at(-1)!]);
          response.end(readFileSync(join(folder!, file)));
        });
      }
      server.middlewares.use('/items', (request, response, next) => {
        read()
          .then(({ pages }) => {
            const path = `/items${(request.url ?? '/').split('?')[0]}`;
            const page = pages.find((each) => each.path === path);
            if (!page) return next();
            response.setHeader('Content-Type', 'text/html');
            response.end(shell(home(), page, '/src/landing.css?direct'));
          })
          .catch(next);
      });
    },
    transformIndexHtml: {
      order: 'pre',
      async handler(page, { path }) {
        if (path !== '/index.html') return page;
        const { view } = await read();
        return page
          .replace('<div data-fill="popular"></div>', () => popularItems(view).html)
          .replace('<option data-fill="items"></option>', () => itemOptions(view.catalog).html)
          .replace(/<use data-picture="(\w+)"[^>]*\/>/g, (icon, itemId: string) => {
            const source = picture(itemId, 34)?.html.match(/src="([^"]+)"/)?.[1];
            return source ? `<image href="${source}" x="8" y="18" width="34" height="34" />` : icon;
          });
      },
    },
    async generateBundle(_, bundle) {
      for (const file of served)
        this.emitFile({ type: 'asset', fileName: `game-data/${file}`, source: readFileSync(join(folder!, file)) });
      const stylesheet = Object.keys(bundle).find((file) => /\/home-[^/]+\.css$/.test(file));
      if (!stylesheet) throw new Error('The home page stylesheet is missing from the build');
      const { pages } = await read();
      this.emitFile({ type: 'asset', fileName: '404.html', source: shell(home(), notFound(), `/${stylesheet}`) });
      for (const page of pages)
        this.emitFile({
          type: 'asset',
          fileName: `${page.path.slice(1)}index.html`,
          source: shell(home(), page, `/${stylesheet}`),
        });
      const paths = ['/', '/planner/', ...pages.map((page) => page.path)];
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap(paths) });
    },
  };
}
