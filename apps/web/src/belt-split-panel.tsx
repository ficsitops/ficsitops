import { balancer, manifold } from './belt-split';
import { amount } from './format';
import { linesFor } from './transport';

type Carrier = { buildingId: string; perMinute: number };
type Line = { itemId: string; perMinute: number };

export function BeltSplitPanel({
  machines,
  exact,
  inputs,
  outputs,
  belts,
  isSolid,
  label,
}: {
  machines: number;
  exact: number;
  inputs: readonly Line[];
  outputs: readonly Line[];
  belts: readonly Carrier[];
  isSolid: (itemId: string) => boolean;
  label: (id: string) => string;
}) {
  const solidIn = inputs.filter(({ itemId }) => isSolid(itemId));
  const solidOut = outputs.filter(({ itemId }) => isSolid(itemId));
  if (machines < 2 || solidIn.length + solidOut.length === 0) return null;
  const split = balancer(machines);
  const belt = (perMinute: number) => {
    const fit = linesFor(belts, perMinute);
    return fit ? `${fit.lines > 1 ? `${fit.lines} × ` : ''}${label(fit.buildingId)}` : 'no belt unlocked';
  };
  const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
  return (
    <section className="belt-split" aria-labelledby="belt-split-title">
      <h4 id="belt-split-title">Feeding {machines} machines</h4>
      <p className="card-note">
        A <b>manifold</b> runs one belt past the machines with a splitter at each: simple, but the last machines start
        late while the first fill up. A <b>balancer</b> splits the belt evenly first, so all start together, for more
        splitters and room.
      </p>
      <table>
        <thead>
          <tr>
            <th>Part, each machine</th>
            <th>Manifold</th>
            <th>Balancer</th>
          </tr>
        </thead>
        <tbody>
          {solidIn.map(({ itemId, perMinute }) => (
            <tr key={itemId}>
              <th scope="row">
                {label(itemId)}{' '}
                <small>
                  {amount(perMinute / exact)}/min · {belt(perMinute)}
                </small>
              </th>
              <td>{plural(manifold(machines).splitters, 'splitter')}</td>
              <td>
                {plural(split.splitters, 'splitter')}
                {split.mergers > 0 && <>, {plural(split.mergers, 'merger')}</>}
                {split.loopBack > 0 && (
                  <small>
                    {split.loopBack} spare {split.loopBack === 1 ? 'output loops' : 'outputs loop'} back
                    {split.load > 1
                      ? `, so the input belt carries ${amount(perMinute * split.load)}/min: ${belt(perMinute * split.load)}`
                      : ' on each branch, so the input belt carries only what the machines use'}
                  </small>
                )}
              </td>
            </tr>
          ))}
          {solidOut.map(({ itemId, perMinute }) => (
            <tr key={`out-${itemId}`}>
              <th scope="row">
                {label(itemId)} out{' '}
                <small>
                  {amount(perMinute)}/min · {belt(perMinute)}
                </small>
              </th>
              <td colSpan={2}>{plural(machines - 1, 'merger')} along one belt</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
