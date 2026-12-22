import type { PlanGraph } from './plan-graph';
import type { traceNode } from './plan-graph';

type Trace = ReturnType<typeof traceNode> | null;
type Rate = (itemId: string, perMinute: number) => string;

export function ResourcesTable({
  graph,
  trace,
  nodeName,
  rate,
  carriedBy,
  select,
}: {
  graph: PlanGraph;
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
              return (
                <tr key={node.id} data-traced={trace?.nodes.has(node.id)}>
                  <th scope="row">
                    <button className="link" onClick={() => select(node.id)}>
                      {nodeName(node.id)}
                    </button>
                  </th>
                  <td>{rate(node.entityId, total)}</td>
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
              <td>{label(flow.itemId)}</td>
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
