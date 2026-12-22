export type Saved = {
  game: unknown;
  plan: unknown;
  gameId: unknown;
  planId: unknown;
};
const planKey = (id: string) => `plan:${id}`;
const allPlans = () => IDBKeyRange.bound(planKey(''), planKey('\uffff'));

let opening: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('ficsitops', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('workspace');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Storage is not available'));
  });
  return opening;
}

export async function readSaved(): Promise<Saved> {
  const database = await open();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('workspace');
    const read = (key: keyof Saved) => transaction.objectStore('workspace').get(key);
    const [game, plan, gameId, planId] = [read('game'), read('plan'), read('gameId'), read('planId')];
    transaction.oncomplete = () =>
      resolve({ game: game.result, plan: plan.result, gameId: gameId.result, planId: planId.result });
    transaction.onabort = () => reject(transaction.error ?? new Error('Storage could not be read'));
  });
}

export async function save({ game, plan, gameId, planId }: Saved & { planId: string }, listed: boolean): Promise<void> {
  const database = await open();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('workspace', 'readwrite');
    const workspace = transaction.objectStore('workspace');
    const stored = workspace.get('gameId');
    stored.onsuccess = () => {
      if (stored.result !== gameId) {
        workspace.put(game, 'game');
        workspace.put(gameId, 'gameId');
      }
      workspace.put(plan, 'plan');
      workspace.put(planId, 'planId');
      if (listed) workspace.put({ plan, savedAt: Date.now() }, planKey(planId));
      else workspace.delete(planKey(planId));
    };
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Storage could not be written'));
  });
}

export async function listPlans(): Promise<{ id: string; plan: unknown; savedAt: number }[]> {
  const database = await open();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('workspace');
    const workspace = transaction.objectStore('workspace');
    const [keys, values] = [workspace.getAllKeys(allPlans()), workspace.getAll(allPlans())];
    transaction.oncomplete = () =>
      resolve(
        (values.result as { plan: unknown; savedAt: number }[])
          .map((value, index) => ({ ...value, id: String(keys.result[index]).slice(planKey('').length) }))
          .sort((a, b) => b.savedAt - a.savedAt),
      );
    transaction.onabort = () => reject(transaction.error ?? new Error('Storage could not be read'));
  });
}

export async function removePlan(id: string): Promise<void> {
  const database = await open();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('workspace', 'readwrite');
    transaction.objectStore('workspace').delete(planKey(id));
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Storage could not be written'));
  });
}
