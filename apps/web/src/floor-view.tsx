import { Maximize, Minus, Plus } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { carrierName, LayoutSwitch, RecipeRow, type Layout, type RowProps } from './belts-view';
import { floorColumns, type FactoryGroup } from './factory-groups';
import { amount } from './format';
import type { PlanNode } from './plan-graph';

type Link = { from: string; to: string; itemId: string; perMinute: number };
type Box = { x: number; y: number; width: number; height: number };

export function FloorView({
  factories,
  nodes,
  machinesOf,
  exactOf,
  ...row
}: RowProps & {
  factories: readonly FactoryGroup[];
  nodes: readonly PlanNode[];
  machinesOf: (nodeId: string) => number;
  exactOf: (nodeId: string) => number;
}) {
  const [layout, setLayout] = useState<Layout>('suggested');
  const [zoom, setZoom] = useState<number | null>(null);
  const owner = useMemo(
    () => new Map(factories.flatMap(({ id, nodes: inside }) => inside.map((node) => [node, id] as const))),
    [factories],
  );
  const recipes = useMemo(() => new Set(nodes.filter(({ kind }) => kind === 'recipe').map(({ id }) => id)), [nodes]);
  const links = useMemo(() => {
    const total = new Map<string, Link>();
    for (const flow of row.flows) {
      const [from, to] = [owner.get(flow.from), owner.get(flow.to)];
      if (!from || !to || from === to || !recipes.has(flow.from) || !recipes.has(flow.to)) continue;
      const key = `${from}>${to}>${flow.itemId}`;
      const known = total.get(key) ?? { from, to, itemId: flow.itemId, perMinute: 0 };
      known.perMinute += flow.perMinute;
      total.set(key, known);
    }
    return [...total.values()];
  }, [row.flows, owner, recipes]);
  const columns = useMemo(() => floorColumns(factories, links), [factories, links]);
  const byId = new Map(factories.map((group) => [group.id, group]));
  const layerOf = new Map(nodes.map((node) => [node.id, node.layer]));
  const carrier = carrierName(row.belts, row.pipes, row.isSolid, row.label);

  const floor = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<{
    size: { width: number; height: number };
    view: { width: number; height: number } | null;
    at: Map<string, Box>;
  }>({ size: { width: 0, height: 0 }, view: null, at: new Map() });
  useLayoutEffect(() => {
    const element = floor.current;
    if (!element) return;
    const measure = () => {
      const at = new Map<string, Box>();
      for (const block of element.querySelectorAll<HTMLElement>('[data-floor-factory]')) {
        at.set(block.dataset.floorFactory!, {
          x: block.offsetLeft,
          y: block.offsetTop,
          width: block.offsetWidth,
          height: block.offsetHeight,
        });
      }
      const view = scroller.current;
      setBoxes({
        size: { width: element.offsetWidth, height: element.offsetHeight },
        view: view && { width: view.clientWidth, height: view.clientHeight },
        at,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (scroller.current) observer.observe(scroller.current);
    return () => observer.disconnect();
  }, [columns, layout]);

  const { view } = boxes;
  const fit = view && boxes.size.width ? Math.min(view.width / boxes.size.width, view.height / boxes.size.height) : 1;
  const scale = zoom ?? Math.min(1, Math.max(0.15, fit));
  const step = (factor: number) => setZoom(Math.min(1.5, Math.max(0.15, scale * factor)));

  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse' || event.button !== 0 || (event.target as Element).closest('button')) return;
    const element = event.currentTarget;
    const box = element.getBoundingClientRect();
    if (event.clientX - box.left > element.clientWidth || event.clientY - box.top > element.clientHeight) return;
    element.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, left: element.scrollLeft, top: element.scrollTop };
  }
  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    event.currentTarget.scrollLeft = drag.current.left + drag.current.x - event.clientX;
    event.currentTarget.scrollTop = drag.current.top + drag.current.y - event.clientY;
  }

  const leaving = new Map<string, number>();
  const entering = new Map<string, number>();
  const spread = (count: Map<string, number>, id: string) => {
    const index = count.get(id) ?? 0;
    count.set(id, index + 1);
    return index;
  };
  const outCount = (id: string) => links.filter(({ from }) => from === id).length;
  const inCount = (id: string) => links.filter(({ to }) => to === id).length;
  const name = (group: FactoryGroup) => group.name ?? row.label(group.itemId);

  return (
    <div className="floor-view">
      <div className="belts-head">
        <p className="card-note">
          {factories.length > 1 ? `${factories.length} factories` : 'One factory'}, each with its machines in rows.{' '}
          {links.length > 0 && 'Belts between factories carry what one sends the next. '}
          Keep or change the factories in the Graph view.
        </p>
        <LayoutSwitch layout={layout} onChange={setLayout} />
        <div className="zoom" role="group" aria-label="Floor zoom">
          <button aria-label="Zoom out" onClick={() => step(1 / 1.25)}>
            <Minus size={15} aria-hidden="true" />
          </button>
          <output aria-label="Zoom level">{Math.round(scale * 100)}%</output>
          <button aria-label="Zoom in" onClick={() => step(1.25)}>
            <Plus size={15} aria-hidden="true" />
          </button>
          <button aria-label="Fit to view" onClick={() => setZoom(null)}>
            <Maximize size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div
        className="floor-scroll"
        ref={scroller}
        role="region"
        aria-label="Factory floor"
        tabIndex={0}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={() => {
          drag.current = null;
        }}
      >
        <div className="graph-size" style={{ width: boxes.size.width * scale, height: boxes.size.height * scale }}>
          <div className="floor" ref={floor} style={{ transform: `scale(${scale})` }}>
            <svg className="floor-links" width={boxes.size.width} height={boxes.size.height} aria-hidden="true">
              {links.map((link) => {
                const [a, b] = [boxes.at.get(link.from), boxes.at.get(link.to)];
                if (!a || !b) return null;
                const y1 = a.y + (a.height * (spread(leaving, link.from) + 1)) / (outCount(link.from) + 1);
                const y2 = b.y + (b.height * (spread(entering, link.to) + 1)) / (inCount(link.to) + 1);
                const [x1, x2] = [a.x + a.width, b.x];
                const bend = Math.max(60, Math.abs(x2 - x1) / 2);
                return (
                  <g
                    key={`${link.from}>${link.to}>${link.itemId}`}
                    data-form={row.isSolid(link.itemId) ? 'solid' : 'liquid'}
                    data-factory={factories.findIndex(({ id }) => id === link.from) % 8}
                  >
                    <path d={`M ${x1} ${y1} C ${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`} />
                    <text x={x2 - 16} y={y2 - 16} textAnchor="end">
                      {row.label(link.itemId)} · {amount(link.perMinute)}/min
                    </text>
                    <text x={x2 - 16} y={y2 + 30} textAnchor="end" className="belt-rate">
                      {carrier(link)}
                    </text>
                  </g>
                );
              })}
            </svg>
            {columns.map((column, index) => (
              <div key={index} className="floor-column">
                {column.map((id) => {
                  const group = byId.get(id)!;
                  const rows = group.nodes
                    .filter((node) => recipes.has(node))
                    .sort((x, y) => (layerOf.get(x) ?? 0) - (layerOf.get(y) ?? 0));
                  const sends = links.filter(({ from }) => from === id);
                  const takes = links.filter(({ to }) => to === id);
                  return (
                    <section
                      key={id}
                      className="floor-factory"
                      data-floor-factory={id}
                      data-factory={factories.indexOf(group) % 8}
                      aria-label={`${name(group)}, ${group.machines} machines`}
                    >
                      <header>
                        <h4>{name(group)}</h4>
                        <span>{group.machines} machines</span>
                        {takes.length > 0 && (
                          <p>From {[...new Set(takes.map(({ from }) => name(byId.get(from)!)))].join(', ')}</p>
                        )}
                        {sends.length > 0 && (
                          <p>To {[...new Set(sends.map(({ to }) => name(byId.get(to)!)))].join(', ')}</p>
                        )}
                      </header>
                      {rows.map((nodeId) => (
                        <RecipeRow
                          key={nodeId}
                          node={nodes.find(({ id: known }) => known === nodeId)!}
                          layout={layout}
                          machines={machinesOf(nodeId)}
                          exact={exactOf(nodeId)}
                          {...row}
                        />
                      ))}
                    </section>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
