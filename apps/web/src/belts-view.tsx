import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useShowMore } from './show-more';
import { balancer, balancerShares, manifold, manifoldFill, type Fill } from './belt-split';
import { amount, duration } from './format';
import { machineKey } from './machines';
import type { PlanFlow, PlanNode } from './plan-graph';
import { linesFor } from './transport';
import { MACHINE_LIFT_M, PUMPS, pumpsFor } from './head-lift';

type Carrier = { buildingId: string; perMinute: number };
type Line = { itemId: string; perMinute: number };
export type Layout = 'suggested' | 'manifold' | 'balancer';
const SLOW_MINUTES = 30;
const REPLAY_SECONDS = 6;

const DRAWN = 10;
const pitch = 74;
const LEFT = 190;
const box = 54;

export type RowProps = {
  flows: readonly PlanFlow[];
  belts: readonly Carrier[];
  pipes: readonly Carrier[];
  isSolid: (itemId: string) => boolean;
  isGas?: (itemId: string) => boolean;
  stackOf: (itemId: string) => number | undefined;
  label: (id: string) => string;
  onSelect: (nodeId: string) => void;
};

export function BeltsView({
  stages,
  plants = [],
  machinesOf,
  exactOf,
  ...row
}: RowProps & {
  stages: readonly { stage: number; title: string; nodes: readonly PlanNode[] }[];
  plants?: readonly { node: PlanNode; generators: number }[];
  machinesOf: (nodeId: string) => number;
  exactOf: (nodeId: string) => number;
}) {
  const [layout, setLayout] = useState<Layout>('suggested');
  const [drawn, setDrawn] = useState(DRAWN);
  const view = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = view.current;
    if (!element) return;
    const fit = () =>
      setDrawn(Math.max(2, Math.min(DRAWN, Math.floor((element.clientWidth - 40 - LEFT - 70) / pitch))));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="belts-view" ref={view}>
      <div className="belts-head">
        <p className="card-note">
          Each recipe's machines in a row, with what feeds them and what collects their output, and the share of the
          belt left after each split. Each row draws as many machines as fit, up to {DRAWN}. <b>Suggested</b> uses a
          manifold unless it would take over {SLOW_MINUTES} minutes to get every machine running.
        </p>
        <LayoutSwitch layout={layout} onChange={setLayout} />
      </div>
      {stages.map(({ stage, title, nodes }) => (
        <BeltStage
          key={stage}
          stage={stage}
          title={title}
          rows={nodes.map((node) => (
            <RecipeRow
              key={node.id}
              node={node}
              layout={layout}
              machines={machinesOf(node.id)}
              exact={exactOf(node.id)}
              drawn={drawn}
              {...row}
            />
          ))}
        />
      ))}
      {plants.some(({ generators }) => generators > 0) && (
        <section className="belt-stage" aria-label="Power">
          <h4>Power</h4>
          {plants
            .filter(({ generators }) => generators > 0)
            .map((plant) => (
              <RecipeRow
                key={plant.node.id}
                node={plant.node}
                layout={layout}
                machines={plant.generators}
                exact={plant.generators}
                drawn={drawn}
                {...row}
              />
            ))}
        </section>
      )}
    </div>
  );
}

export function LayoutSwitch({ layout, onChange }: { layout: Layout; onChange: (layout: Layout) => void }) {
  return (
    <div className="segmented" role="group" aria-label="How belts are shared out">
      <button aria-pressed={layout === 'suggested'} onClick={() => onChange('suggested')}>
        Suggested
      </button>
      <button aria-pressed={layout === 'manifold'} onClick={() => onChange('manifold')}>
        Manifold
      </button>
      <button aria-pressed={layout === 'balancer'} onClick={() => onChange('balancer')}>
        Balancer
      </button>
    </div>
  );
}

export function slowestFill(
  inputs: readonly Line[],
  machines: number,
  isSolid: (itemId: string) => boolean,
  stackOf: (itemId: string) => number | undefined,
) {
  let slowest: (Fill & Line & { stack: number }) | null = null;
  for (const line of inputs) {
    const stack = stackOf(line.itemId);
    if (!isSolid(line.itemId) || !stack || machines < 3) continue;
    const fill = manifoldFill(machines, line.perMinute / machines, stack);
    if (!slowest || fill.full > slowest.full) slowest = { ...fill, ...line, stack };
  }
  return slowest;
}

export function RecipeRow({
  node,
  layout,
  machines,
  exact,
  drawn = DRAWN,
  flows,
  belts,
  pipes,
  isSolid,
  isGas,
  stackOf,
  label,
  onSelect,
}: RowProps & {
  node: PlanNode;
  layout: Layout;
  machines: number;
  exact: number;
  drawn?: number;
}) {
  const sum = (side: 'from' | 'to') => {
    const totals = new Map<string, number>();
    for (const flow of flows)
      if (flow[side] === node.id) totals.set(flow.itemId, (totals.get(flow.itemId) ?? 0) + flow.perMinute);
    return [...totals].map(([itemId, perMinute]) => ({ itemId, perMinute }));
  };
  const carrier = carrierName(belts, pipes, isSolid, label);
  const building = node.buildingId ?? node.entityId;
  const inputs = sum('to');
  const outputs = sum('from');
  const fill = slowestFill(inputs, machines, isSolid, stackOf);
  const slow = !!fill && fill.full > SLOW_MINUTES;
  const chosen = layout === 'suggested' ? (slow ? 'balancer' : 'manifold') : layout;
  const late = chosen === 'manifold' && fill ? fill.starts.filter((start) => start > 0.5).length : 0;
  const [replay, setReplay] = useState(0);
  return (
    <article className="belt-row" data-machine={machineKey(building)}>
      <header>
        <button className="link" onClick={() => onSelect(node.id)}>
          {label(node.entityId)}
        </button>
        <span>
          {machines} × {label(building)}
        </span>
        {layout === 'suggested' && slow && <span className="belt-pick">Balancer suggested</span>}
      </header>
      <div
        className="belt-drawing"
        role="img"
        aria-label={describe(chosen, machines, inputs, outputs, isSolid, label, carrier)}
      >
        <Row
          key={replay}
          layout={chosen}
          drawn={drawn}
          machines={machines}
          inputs={inputs}
          outputs={outputs}
          exact={exact}
          isSolid={isSolid}
          label={label}
          carrier={carrier}
          full={fullness(belts, pipes, isSolid)}
          starts={chosen === 'manifold' ? fill?.starts : undefined}
          replay={replay > 0 && fill ? fill.full : undefined}
        />
      </div>
      {fill && fill.full > 0.5 && (
        <p className="belt-note" data-slow={slow || undefined}>
          {chosen === 'manifold' ? (
            <>
              {late > 0 && (
                <button type="button" className="link belt-replay" onClick={() => setReplay(replay + 1)}>
                  Watch it fill
                </button>
              )}{' '}
              On a manifold, every machine runs fully after about <b>{duration(fill.full)}</b>: the first ones fill
              their input with a stack of {fill.stack} {label(fill.itemId)} before the rest get enough, so {late}{' '}
              {late === 1 ? 'machine starts' : 'machines start'} late.
              {slow && ' A balancer runs them all from the start.'} To skip the wait, preload: put a stack in each
              machine by hand, or feed the row from a storage container for a while.
            </>
          ) : (
            <>
              A balancer runs every machine from the start. A manifold would take about <b>{duration(fill.full)}</b>,
              while the first machines fill their input with a stack of {fill.stack} {label(fill.itemId)}.
            </>
          )}
        </p>
      )}
      {[...inputs, ...outputs].some(({ itemId }) => !isSolid(itemId) && !isGas?.(itemId)) && <PumpHelper />}
    </article>
  );
}

function PumpHelper() {
  const [height, setHeight] = useState('');
  const metres = Number(height);
  return (
    <details className="belt-lift">
      <summary>Pumps for a climb</summary>
      <label>
        Height the fluid has to rise, in metres
        <input
          type="number"
          min={0}
          max={10_000}
          step={1}
          inputMode="numeric"
          value={height}
          onChange={(event) => setHeight(event.target.value)}
        />
      </label>
      {height !== '' && Number.isFinite(metres) && (
        <p role="status">
          {pumpsFor(metres, PUMPS[0].liftM) === 0
            ? `Machines push ${MACHINE_LIFT_M} m up by themselves, so no pump is needed.`
            : PUMPS.map(({ name, liftM, mw }) => {
                const count = pumpsFor(metres, liftM);
                return `${count} × ${name} (${count * mw} MW)`;
              }).join(' or ') +
              `. Put the first within ${MACHINE_LIFT_M} m of the machine, and each next one within reach of the last: a pump lifts from where it stands and does not add to the lift already there.`}
        </p>
      )}
    </details>
  );
}

export const carrierName =
  (
    belts: readonly Carrier[],
    pipes: readonly Carrier[],
    isSolid: (itemId: string) => boolean,
    label: (id: string) => string,
  ) =>
  ({ itemId, perMinute }: Line) => {
    const fit = linesFor(isSolid(itemId) ? belts : pipes, perMinute);
    const full = fullness(belts, pipes, isSolid)({ itemId, perMinute });
    return fit
      ? `${fit.lines > 1 ? `${fit.lines} × ` : ''}${label(fit.buildingId)}${full === null ? '' : `, ${Math.round(full * 100)}% full`}`
      : isSolid(itemId)
        ? 'no belt unlocked'
        : 'no pipe unlocked';
  };

export const fullness =
  (belts: readonly Carrier[], pipes: readonly Carrier[], isSolid: (itemId: string) => boolean) =>
  ({ itemId, perMinute }: Line) => {
    const carriers = isSolid(itemId) ? belts : pipes;
    const fit = linesFor(carriers, perMinute);
    const capacity = fit && carriers.find(({ buildingId }) => buildingId === fit.buildingId)?.perMinute;
    return fit && capacity ? Math.min(1, perMinute / (fit.lines * capacity)) : null;
  };

function describe(
  layout: 'manifold' | 'balancer',
  machines: number,
  inputs: Line[],
  outputs: Line[],
  isSolid: (id: string) => boolean,
  label: (id: string) => string,
  carrier: (line: Line) => string,
) {
  const parts = inputs.map((line) => `${label(line.itemId)} in on ${carrier(line)}`);
  const split =
    isSolid(inputs[0]?.itemId ?? '') && machines > 1
      ? layout === 'manifold'
        ? `, ${manifold(machines).splitters} splitters per belt`
        : `, a balancer of ${balancer(machines).splitters} splitters per belt`
      : '';
  return `${machines} machines. ${parts.join(', ')}${split}. ${outputs.map((line) => `${label(line.itemId)} out on ${carrier(line)}`).join(', ')}.`;
}

function Row({
  layout,
  drawn,
  machines,
  inputs,
  outputs,
  exact,
  isSolid,
  label,
  carrier,
  full,
  starts,
  replay,
}: {
  layout: 'manifold' | 'balancer';
  drawn: number;
  starts?: number[];
  machines: number;
  inputs: Line[];
  outputs: Line[];
  exact: number;
  isSolid: (id: string) => boolean;
  label: (id: string) => string;
  carrier: (line: Line) => string;
  full: (line: Line) => number | null;
  replay?: number;
}) {
  const motion = (item: Line, x1: number, x2: number, y: number) => {
    const share = full(item) ?? 0.5;
    const solid = isSolid(item.itemId);
    const gap = Math.round(
      solid
        ? Math.min(48, Math.max(7, 7 / Math.max(share, 0.05)))
        : Math.min(40, Math.max(10, 10 / Math.max(share, 0.1))),
    );
    return (
      <line
        x1={x1}
        y1={y}
        x2={x2}
        y2={y}
        className={solid ? 'items' : 'fluid'}
        style={
          { '--gap': `${gap}px`, strokeDasharray: solid ? `0 ${gap}` : `${gap * 0.6} ${gap * 0.4}` } as CSSProperties
        }
      />
    );
  };
  const shown = Math.min(machines, drawn);
  const left = LEFT;
  const xs = Array.from({ length: shown }, (_, index) => left + index * pitch + pitch / 2);
  const solidIn = inputs.filter(({ itemId }) => isSolid(itemId));
  const tree = layout === 'balancer' && machines > 1 && solidIn.length > 0 ? balancer(machines) : null;
  const levels = tree?.levels.length ?? 0;
  const gap = 28;
  const inputY = (index: number) => 16 + index * gap;
  const treeTop = 16 + inputs.length * gap;
  const machineY = tree ? treeTop + levels * 30 + 18 : treeTop + 14;
  const outY = (index: number) => machineY + box + 22 + index * gap;
  const height = outY(Math.max(outputs.length, 1)) + 6;
  const width = left + shown * pitch + (machines > shown ? 70 : 20);
  const end = xs[xs.length - 1] ?? left;
  const line = (item: Line) => `${amount(item.perMinute)}/min · ${carrier(item)}`;

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {inputs.map((item, index) => {
        const y = inputY(index);
        const solid = isSolid(item.itemId);
        const fed = tree && solid ? xs.slice(0, 1).map(() => (left + end) / 2) : xs;
        return (
          <g key={item.itemId} className="belt-line" data-form={solid ? 'solid' : 'liquid'}>
            <text x={4} y={y - 3}>
              {label(item.itemId)}
            </text>
            <text x={4} y={y + 9} className="belt-rate">
              {line(item)}
            </text>
            <line x1={left - 24} y1={y} x2={tree && solid ? (left + end) / 2 : end} y2={y} />
            {motion(item, left - 24, tree && solid ? (left + end) / 2 : end, y)}
            {fed.map((x, at) => (
              <g key={at}>
                <line x1={x} y1={y} x2={x} y2={tree && solid ? treeTop : machineY} className="drop" />
                {solid && !tree && (at < fed.length - 1 || machines > shown) && (
                  <rect x={x - 4} y={y - 4} width={8} height={8} className="splitter" />
                )}
                {solid && !tree && at < fed.length - 1 && (
                  <text x={x + pitch / 2} y={y - 4} textAnchor="middle" className="belt-share">
                    {Math.round(((machines - at - 1) / machines) * 100)}%
                  </text>
                )}
              </g>
            ))}
          </g>
        );
      })}
      {tree && (
        <Balancer
          levels={tree.levels}
          loopBack={tree.loopBack}
          xs={xs}
          top={treeTop}
          bottom={machineY}
          centre={(left + end) / 2}
          shown={shown}
          machines={machines}
        />
      )}
      {xs.map((x, index) => {
        const wait = starts?.[index] ?? 0;
        return (
          <g
            key={index}
            className="belt-machine"
            data-late={wait > 0.5 || undefined}
            data-replay={replay !== undefined || undefined}
            style={replay ? ({ '--wake': `${(wait / replay) * REPLAY_SECONDS}s` } as CSSProperties) : undefined}
          >
            <rect x={x - box / 2} y={machineY} width={box} height={box} rx={8} />
            <text x={x} y={machineY + box / 2 + (wait > 0.5 ? -2 : 4)} textAnchor="middle">
              {index === shown - 1 && machines === shown && exact % 1 > 0.001
                ? `${Math.round((exact % 1) * 100)}%`
                : '100%'}
            </text>
            {wait > 0.5 && (
              <text x={x} y={machineY + box / 2 + 11} textAnchor="middle" className="belt-wait">
                +{duration(wait)}
              </text>
            )}
          </g>
        );
      })}
      {machines > shown && (
        <text x={left + shown * pitch + 8} y={machineY + box / 2 + 4} className="belt-more">
          +{machines - shown} more
        </text>
      )}
      {outputs.map((item, index) => {
        const y = outY(index);
        const solid = isSolid(item.itemId);
        return (
          <g key={item.itemId} className="belt-line" data-form={solid ? 'solid' : 'liquid'} data-out="true">
            {xs.map((x, at) => (
              <g key={at}>
                <line x1={x} y1={machineY + box} x2={x} y2={y} className="drop" />
                {solid && at > 0 && <rect x={x - 4} y={y - 4} width={8} height={8} className="merger" />}
              </g>
            ))}
            <line x1={xs[0] ?? left} y1={y} x2={width - 4} y2={y} />
            {motion(item, xs[0] ?? left, width - 4, y)}
            <text x={4} y={y - 3}>
              {label(item.itemId)} out
            </text>
            <text x={4} y={y + 9} className="belt-rate">
              {line(item)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function Balancer({
  levels,
  loopBack,
  xs,
  top,
  bottom,
  centre,
  shown,
  machines,
}: {
  levels: number[];
  loopBack: number;
  xs: number[];
  top: number;
  bottom: number;
  centre: number;
  shown: number;
  machines: number;
}) {
  const parts: ReactNode[] = [];
  const shares = balancerShares(levels);
  let points = [centre];
  const span = (xs[xs.length - 1] ?? centre) - (xs[0] ?? centre) + 74;
  levels.forEach((factor, level) => {
    const y = top + level * 30 + 8;
    const next: number[] = [];
    const width = span / points.length;
    points.forEach((x, at) => {
      parts.push(<rect key={`s${level}-${at}`} x={x - 4} y={y - 4} width={8} height={8} className="splitter" />);
      if (at === 0)
        parts.push(
          <text key={`p${level}`} x={x - 8} y={y + 3} textAnchor="end" className="belt-share">
            {Math.round(shares[level] * 1000) / 10}% each
          </text>,
        );
      for (let branch = 0; branch < factor; branch++) {
        const child = x - width / 2 + (width * (branch + 0.5)) / factor;
        next.push(child);
      }
    });
    const y2 = level === levels.length - 1 ? bottom : top + (level + 1) * 30 + 8;
    points.forEach((x, at) => {
      for (let branch = 0; branch < factor; branch++) {
        const child = next[at * factor + branch];
        const target = level === levels.length - 1 ? xs[at * factor + branch] : child;
        if (target === undefined) continue;
        parts.push(
          <path
            key={`b${level}-${at}-${branch}`}
            d={`M ${x} ${y + 4} C ${x} ${y + 16} ${target} ${y2 - 14} ${target} ${y2}`}
            className="drop"
          />,
        );
      }
    });
    points = next;
  });
  return (
    <g className="belt-line" data-form="solid">
      {parts}
      {loopBack > 0 && machines === shown && (
        <text x={centre + 10} y={top + 4} className="belt-rate">
          {loopBack} spare {loopBack === 1 ? 'output loops' : 'outputs loop'} back through a merger
        </text>
      )}
    </g>
  );
}

function BeltStage({ stage, title, rows }: { stage: number; title: string; rows: readonly ReactNode[] }) {
  const { shown, more } = useShowMore(rows, 4);
  return (
    <section className="belt-stage" aria-label={`Stage ${stage} · ${title}`}>
      <h4>
        Stage {stage} · {title}{' '}
        <small>
          {rows.length} {rows.length === 1 ? 'recipe' : 'recipes'}
        </small>
      </h4>
      {shown}
      {more('recipes in this stage')}
    </section>
  );
}
