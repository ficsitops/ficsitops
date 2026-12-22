import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const folder = resolve(process.env.FICSITOPS_GAME_DATA || join(root, '../../game-data'));
const missing = ['dataset.json', 'names.json'].filter((file) => !existsSync(join(folder, file)));
if (missing.length) {
  console.error(
    `No game data in ${folder}: ${missing.join(', ')} missing. Set FICSITOPS_GAME_DATA to the folder that holds it.`,
  );
  process.exit(1);
}
const { game, datasetId } = JSON.parse(readFileSync(join(folder, 'dataset.json'), 'utf8'));
process.env.FICSITOPS_GAME_DATA = folder;
await build({ root, configFile: join(root, 'vite.config.ts') });
console.log(`Built the public site with Satisfactory ${game.version} (${datasetId.slice(0, 19)}…).`);
