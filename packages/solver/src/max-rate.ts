import type { FactoryRequest, FactoryResult } from './plan-factory.ts';

export type MaxRate =
  | { status: 'found'; perMinute: number }
  /** More than any factory could use: nothing the item needs is limited. */
  | { status: 'unlimited' }
  /** The request cannot supply even a trace of it. */
  | { status: 'none' }
  /** The other targets do not fit together, whatever this one gets. */
  | { status: 'blocked'; itemId: string }
  | { status: 'failed'; message: string };

const ENDLESS = 1e15;
const TRACE = 1e-12;

export async function maxRate(
  plan: (request: FactoryRequest) => Promise<FactoryResult> | FactoryResult,
  request: FactoryRequest,
  itemId: string,
): Promise<MaxRate> {
  const others = request.targets.filter((target) => target.itemId !== itemId);
  const failure = (result: Exclude<FactoryResult, { status: 'optimal' | 'infeasible' }>): MaxRate => ({
    status: 'failed',
    message: result.status === 'failed' ? result.message : result.diagnostics[0].message,
  });
  if (others.length) {
    const alone = await plan({ ...request, targets: others });
    if (alone.status === 'infeasible') return { status: 'blocked', itemId: alone.unmet[0].itemId };
    if (alone.status !== 'optimal') return failure(alone);
  }
  let problem: MaxRate | null = null;
  const works = async (perMinute: number) => {
    const result = await plan({ ...request, targets: [...others, { itemId, perMinute }] });
    if (result.status === 'invalid') problem ??= failure(result);
    return result.status === 'optimal';
  };

  const probe = await plan({ ...request, targets: [...others, { itemId, perMinute: 1e6 }] });
  if (probe.status !== 'optimal' && probe.status !== 'infeasible') return failure(probe);
  const guess =
    probe.status === 'optimal' ? 1e6 : (probe.unmet.find((row) => row.itemId === itemId)?.achievablePerMinute ?? 1);
  let low = 0,
    high = Number.POSITIVE_INFINITY;
  let rate = Math.min(Math.max(guess, TRACE), ENDLESS);
  while (low === 0 || high === Number.POSITIVE_INFINITY) {
    if (await works(rate)) {
      low = rate;
      if (rate >= ENDLESS) return problem ?? { status: 'unlimited' };
      rate = Math.min(rate * 16, ENDLESS);
    } else {
      high = rate;
      if (rate <= TRACE) return problem ?? { status: 'none' };
      rate = Math.max(rate / 16, TRACE);
    }
    if (problem) return problem;
  }
  while (high - low > low * 1e-9) {
    const middle = (low + high) / 2;
    if (await works(middle)) low = middle;
    else high = middle;
    if (problem) return problem;
  }
  const scale = 10 ** (Math.floor(Math.log10(low)) - 5);
  for (const perMinute of [Number(low.toPrecision(6)), Number((Math.floor(low / scale) * scale).toPrecision(6))]) {
    if (perMinute > 0 && perMinute <= high && (await works(perMinute))) return { status: 'found', perMinute };
  }
  return { status: 'found', perMinute: low };
}
