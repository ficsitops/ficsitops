import react from '@vitejs/plugin-react';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { site } from './site/plugin.ts';

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ command, isPreview }) => {
  const found = [page('../../.local/game-data'), page('../../game-data')].find((dir) =>
    ['dataset.json', 'names.json'].every((file) => existsSync(join(dir, file))),
  );
  const folder = process.env.FICSITOPS_GAME_DATA || (command === 'serve' && !isPreview ? (found ?? null) : null);
  return {
    plugins: [react(), ...(isPreview ? [] : [site(folder)])],
    appType: 'mpa',
    build: { rollupOptions: { input: { home: page('./index.html'), planner: page('./planner/index.html') } } },
  };
});
