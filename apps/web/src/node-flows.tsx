import { GameImage } from './game-image';
import type { PlanFlow, PlanGraph } from './plan-graph';

export const throughput = (flows: readonly PlanFlow[], nodeId: string) =>
  flows.filter(({ from, to }) => from === nodeId || to === nodeId).reduce((sum, { perMinute }) => sum + perMinute, 0);

export function itemTotals(flows: readonly PlanFlow[], nodeId: string, side: 'from' | 'to') {
  const totals = new Map<string, number>();
  for (const flow of flows)
    if (flow[side] === nodeId) totals.set(flow.itemId, (totals.get(flow.itemId) ?? 0) + flow.perMinute);
  return [...totals].map(([itemId, perMinute]) => ({ itemId, perMinute }));
}

const SIDES = [
  ['Receives', 'to', 'from'],
  ['Sends', 'from', 'to'],
] as const;

export function NodeFlows({
  graph,
  nodeId,
  label,
  nodeName,
  rate,
}: {
  graph: PlanGraph;
  nodeId: string;
  label: (id: string) => string;
  nodeName: (id: string) => string;
  rate: (itemId: string, perMinute: number) => string;
}) {
  return SIDES.map(([title, near, far]) => {
    const rows = graph.flows.filter((flow) => flow[near] === nodeId);
    if (rows.length === 0) return null;
    const total = (item: string) =>
      rows.reduce((sum, { itemId, perMinute }) => (itemId === item ? sum + perMinute : sum), 0);
    return (
      <section key={title}>
        <h4>{title}</h4>
        <ul className="allocation">
          {rows.map((flow) => (
            <li key={flow.id}>
              <span>
                <span className="pictured">
                  <GameImage id={flow.itemId} size={22} />
                  {label(flow.itemId)}
                </span>
                <small>
                  {far} {nodeName(flow[far])}
                </small>
              </span>
              <span>{rate(flow.itemId, flow.perMinute)}</span>
              <i style={{ inlineSize: `${(flow.perMinute / total(flow.itemId)) * 100}%` }} />
            </li>
          ))}
        </ul>
      </section>
    );
  });
}
