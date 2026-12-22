import { clockPercent, number } from './format';
import { GameImage } from './game-image';
import { extractorsFor, type ExtractorEstimate } from './map-nodes';
import type { PlanGraph } from './plan-graph';
import type { traceNode } from './plan-graph';

type Trace = ReturnType<typeof traceNode> | null;
type Rate = (itemId: string, perMinute: number) => string;

function Extractors({
  row,
  perMinute,
  powerUse,
  label,
}: {
  row: ExtractorEstimate;
  perMinute: number;
  powerUse: number;
  label: (id: string) => string;
}) {
  const count = extractorsFor(row, perMinute);
  return (
    <>
      {number(count)} × {label(row.buildingId)}
      <small className="cell-note">
        {row.purity && `${row.purity} nodes, `}
        {clockPercent(row.clock, 0)}, {number(count * row.mw * powerUse, 1)} MW
      </small>
    </>
  );
}

export function ResourcesTable({
  graph,
  extractors,
  powerUse,
  label,
  trace,
  nodeName,
  rate,
  carriedBy,
  select,
}: {
  graph: PlanGraph;
  extractors: ReadonlyMap<string, ExtractorEstimate>;
  powerUse: number;
  label: (id: string) => string;
  trace: Trace;
  nodeName: (id: string) => string;
  rate: Rate;
  carriedBy: Rate;
  select: (id: string) => void;
}) {
  return (
    <div className="table-scroll" role="region" aria-label="Resources" tabIndex={0}>
      <table>
        <caption className="visually-hidden">Raw resources and supplies the plan uses</caption>
        <thead>
          <tr>
            <th scope="col">Resource</th>
            <th scope="col">Needed</th>
            <th scope="col">Extractors</th>
            <th scope="col">Belt or pipe</th>
            <th scope="col">Goes to</th>
          </tr>
        </thead>
        <tbody>
          {graph.nodes
            .filter(({ kind }) => kind === 'resource' || kind === 'supply')
            .map((node) => {
              const flows = graph.flows.filter(({ from }) => from === node.id);
              const total = flows.reduce((sum, { perMinute }) => sum + perMinute, 0);
              const extractor = node.kind === 'resource' ? extractors.get(node.entityId) : undefined;
              return (
                <tr key={node.id} data-traced={trace?.nodes.has(node.id)}>
                  <th scope="row">
                    <span className="pictured">
                      <GameImage id={node.entityId} size={28} />
                      <button className="link" onClick={() => select(node.id)}>
                        {node.kind === 'resource' ? label(node.entityId) : nodeName(node.id)}
                      </button>
                    </span>
                  </th>
                  <td>{rate(node.entityId, total)}</td>
                  <td>
                    {extractor ? (
                      <Extractors row={extractor} perMinute={total} powerUse={powerUse} label={label} />
                    ) : node.kind === 'supply' ? (
                      'Not needed'
                    ) : (
                      'None unlocked'
                    )}
                  </td>
                  <td>{carriedBy(node.entityId, total)}</td>
                  <td>
                    <ul className="allocation">
                      {flows.map((flow) => (
                        <li key={flow.id}>
                          <span>{nodeName(flow.to)}</span>
                          <span>{rate(flow.itemId, flow.perMinute)}</span>
                          <i style={{ inlineSize: `${(flow.perMinute / total) * 100}%` }} />
                        </li>
                      ))}
                    </ul>
                  </td>
                </tr>
              );
            })}
        </tbody>
      </table>
    </div>
  );
}

export function FlowTable({
  graph,
  trace,
  nodeName,
  label,
  rate,
  carriedBy,
}: {
  graph: PlanGraph;
  trace: Trace;
  nodeName: (id: string) => string;
  label: (id: string) => string;
  rate: Rate;
  carriedBy: Rate;
}) {
  return (
    <div className="table-scroll" role="region" aria-label="Flow table" tabIndex={0}>
      <table className="flow-table">
        <caption className="visually-hidden">Material flows in the plan</caption>
        <thead>
          <tr>
            <th scope="col">From</th>
            <th scope="col">To</th>
            <th scope="col">Item</th>
            <th scope="col">Rate</th>
            <th scope="col">Belt or pipe</th>
          </tr>
        </thead>
        <tbody>
          {graph.flows.map((flow) => (
            <tr key={flow.id} data-traced={trace?.flows.has(flow.id)}>
              <th scope="row">{nodeName(flow.from)}</th>
              <td>{nodeName(flow.to)}</td>
              <td>
                <span className="pictured">
                  <GameImage id={flow.itemId} size={22} />
                  {label(flow.itemId)}
                </span>
              </td>
              <td>{rate(flow.itemId, flow.perMinute)}</td>
              <td>{carriedBy(flow.itemId, flow.perMinute)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">
        Each row is sized as if it had its own belt or pipe at full speed. Flows that share one need more.
      </p>
    </div>
  );
}
