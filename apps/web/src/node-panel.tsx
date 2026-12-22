import { amount, clockPercent } from './format';
import { DEFAULT_WORLD, nodeKey, type NodeCap, type NodeSetting, type Purity } from './map-nodes';

const purities: readonly Purity[] = ['impure', 'normal', 'pure'];

export function NodePanel({
  setting,
  caps,
  label,
  unitOf,
  onChange,
}: {
  setting: NodeSetting;
  caps: readonly NodeCap[];
  label: (id: string) => string;
  unitOf: (itemId: string) => string;
  onChange: (setting: NodeSetting) => void;
}) {
  const capOf = new Map(caps.map((cap) => [nodeKey(cap.itemId, cap.placement), cap]));
  return (
    <div className="node-panel">
      <div className="segmented" role="group" aria-label="Resource nodes">
        {(
          [
            ['off', 'Unlimited'],
            ['world', 'The whole map'],
            ['mine', 'Nodes I use'],
          ] as const
        ).map(([mode, name]) => (
          <button
            key={mode}
            type="button"
            aria-pressed={setting.mode === mode}
            onClick={() => onChange({ ...setting, mode })}
          >
            {name}
          </button>
        ))}
      </div>
      <p className="card-note">
        {setting.mode === 'off' && 'Raw resources are not limited by nodes. Limits above still apply.'}
        {setting.mode === 'world' &&
          'Every node of the default world, with your fastest miner at the highest clock you have unlocked, as much as your fastest belt or pipe carries. Randomized worlds differ.'}
        {setting.mode === 'mine' &&
          'Count the nodes you use. Each gives what your fastest miner can at the highest clock you have unlocked, as much as your fastest belt or pipe carries.'}
      </p>
      {setting.mode !== 'off' && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Resource</th>
                {purities.map((purity) => (
                  <th key={purity} scope="col">
                    {purity[0].toUpperCase() + purity.slice(1)}
                  </th>
                ))}
                <th scope="col">Up to</th>
              </tr>
            </thead>
            <tbody>
              {DEFAULT_WORLD.map(({ itemId, placement, count: world }) => {
                const key = nodeKey(itemId, placement);
                const cap = capOf.get(key);
                if (!cap) return null;
                const name = `${label(itemId)}${placement === 'wellSatellite' ? ' wells' : ''}`;
                return (
                  <tr key={key}>
                    <th scope="row">
                      {name}
                      {cap.extractor && (
                        <small>
                          {label(cap.extractor)} at {clockPercent(cap.clock, 0)}
                        </small>
                      )}
                      {!cap.extractor && <small>No extractor unlocked</small>}
                    </th>
                    {purities.map((purity) => (
                      <td key={purity}>
                        {setting.mode === 'mine' ? (
                          <input
                            type="number"
                            min={0}
                            step={1}
                            inputMode="numeric"
                            value={cap.count[purity]}
                            aria-label={`${name}, ${purity} nodes`}
                            title={`The default world has ${world[purity]}. Randomized worlds can have more.`}
                            onChange={(event) => {
                              const value = Math.max(0, Math.floor(event.target.valueAsNumber || 0));
                              onChange({
                                ...setting,
                                mine: { ...setting.mine, [key]: { ...cap.count, [purity]: value } },
                              });
                            }}
                          />
                        ) : (
                          world[purity]
                        )}
                        <small>{amount(cap.perNode[purity])} each</small>
                      </td>
                    ))}
                    <td>
                      {amount(cap.perMinute)} <small>{unitOf(itemId)}</small>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
