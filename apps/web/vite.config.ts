import react from '@vitejs/plugin-react';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const files = ['dataset.json', 'names.json'];

function gameData(folder: string | null): Plugin {
  const id = folder && (JSON.parse(readFileSync(join(folder, files[0]), 'utf8')) as { datasetId: string }).datasetId;
  return {
    name: 'ficsitops-game-data',
    config: () => ({ define: { __GAME_DATA_ID__: JSON.stringify(id) } }),
    configureServer(server) {
      for (const file of folder ? files : []) {
        server.middlewares.use(`/game-data/${file}`, (_, response) => {
          response.setHeader('Content-Type', 'application/json');
          response.end(readFileSync(join(folder!, file)));
        });
      }
    },
    generateBundle() {
      for (const file of folder ? files : [])
        this.emitFile({ type: 'asset', fileName: `game-data/${file}`, source: readFileSync(join(folder!, file)) });
    },
  };
}

export default defineConfig(({ command, isPreview }) => {
  const found = [page('../../.local/game-data'), page('../../game-data')].find((dir) =>
    files.every((file) => existsSync(join(dir, file))),
  );
  const folder = process.env.FICSITOPS_GAME_DATA || (command === 'serve' && !isPreview ? (found ?? null) : null);
  return {
    plugins: [react(), gameData(isPreview ? null : folder)],
    appType: 'mpa',
    build: { rollupOptions: { input: { home: page('./index.html'), planner: page('./planner/index.html') } } },
  };
});
