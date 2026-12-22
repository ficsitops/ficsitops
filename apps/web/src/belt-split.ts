export type Manifold = { splitters: number };
export type Balancer = {
  levels: number[];
  splitters: number;
  loopBack: number;
  mergers: number;
  load: number;
};

export function manifold(machines: number): Manifold {
  return { splitters: Math.max(0, machines - 1) };
}

const factorise = (count: number) => {
  const found: number[] = [];
  for (const factor of [2, 3])
    while (count % factor === 0) {
      found.push(factor);
      count /= factor;
    }
  return { found, rest: count };
};
const treeSplitters = (levels: readonly number[]) => {
  let splitters = 0;
  let branches = 1;
  for (const level of [...levels].sort((a, b) => a - b)) {
    splitters += branches;
    branches *= level;
  }
  return splitters;
};

export function balancer(machines: number): Balancer {
  if (machines <= 1) return { levels: [], splitters: 0, loopBack: 0, mergers: 0, load: 1 };
  const { found: plain, rest } = factorise(machines);
  let built = rest;
  while (factorise(built).rest !== 1) built += 1;
  const odd = rest === 1 ? [] : factorise(built).found.sort((a, b) => a - b);
  const sortedPlain = [...plain].sort((a, b) => a - b);
  const branchesOf = (levels: readonly number[]) => levels.reduce((product, level) => product * level, 1);
  const first = treeSplitters(odd) + rest * treeSplitters(sortedPlain);
  const after = treeSplitters(sortedPlain) + branchesOf(sortedPlain) * treeSplitters(odd);
  const spare = built - rest;
  if (spare === 0)
    return { levels: sortedPlain, splitters: treeSplitters(sortedPlain), loopBack: 0, mergers: 0, load: 1 };
  if (first <= after) {
    return {
      levels: [...odd, ...sortedPlain],
      splitters: first,
      loopBack: spare,
      mergers: Math.ceil(spare / 2),
      load: built / rest,
    };
  }
  const branches = branchesOf(sortedPlain);
  return {
    levels: [...sortedPlain, ...odd],
    splitters: after,
    loopBack: spare * branches,
    mergers: Math.ceil(spare / 2) * branches,
    load: 1,
  };
}

export type Fill = {
  starts: number[];
  full: number;
};

export function manifoldFill(machines: number, perMachine: number, stack: number): Fill {
  if (machines <= 0 || perMachine <= 0) return { starts: [], full: 0 };
  const held = new Array<number>(machines).fill(0);
  const full = new Array<boolean>(machines).fill(false);
  const starts = new Array<number>(machines).fill(Number.POSITIVE_INFINITY);
  let now = 0;
  for (let guard = 0; guard <= machines * 4; guard++) {
    let belt = machines * perMachine;
    const into = held.map((_, index) => {
      const last = index === machines - 1;
      const offered = last ? belt : belt / 2;
      const taken = full[index] ? Math.min(perMachine, offered) : offered;
      belt -= taken;
      return taken;
    });
    into.forEach((rate, index) => {
      if (rate >= perMachine - 1e-9 && starts[index] === Number.POSITIVE_INFINITY) starts[index] = now;
    });
    if (starts.every(Number.isFinite)) return { starts, full: Math.max(...starts) };
    let step = Number.POSITIVE_INFINITY;
    into.forEach((rate, index) => {
      const gain = rate - perMachine;
      if (!full[index] && gain > 1e-12) step = Math.min(step, (stack - held[index]) / gain);
    });
    if (!Number.isFinite(step)) break;
    now += step;
    into.forEach((rate, index) => {
      if (full[index]) return;
      held[index] = Math.min(stack, held[index] + Math.max(0, rate - perMachine) * step);
      if (held[index] >= stack - 1e-9) full[index] = true;
    });
  }
  return { starts, full: Math.max(...starts) };
}

export function balancerShares(levels: readonly number[]): number[] {
  let share = 1;
  return levels.map((factor) => (share /= factor));
}
