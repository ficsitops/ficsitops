import { namesSchema, type Names } from './game-data';

declare const __GAME_DATA_ID__: string | null;

const prefix = 'site:';
export const siteDataId = __GAME_DATA_ID__ && prefix + __GAME_DATA_ID__;
export const isSiteData = (gameId: unknown) => typeof gameId === 'string' && gameId.startsWith(prefix);

export async function fetchSiteData(): Promise<{ dataset: unknown; names: Names }> {
  const read = async (file: string): Promise<unknown> => {
    const response = await fetch(`/game-data/${file}?v=${encodeURIComponent(__GAME_DATA_ID__!)}`);
    if (!response.ok) throw new Error(`${file} could not be loaded (${response.status})`);
    return response.json();
  };
  const [dataset, names] = await Promise.all([read('dataset.json'), read('names.json')]);
  return { dataset, names: namesSchema.parse(names) };
}
