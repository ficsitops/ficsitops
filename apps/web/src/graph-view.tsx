import { ArrowDownToLine, ArrowRightToLine, Factory, Maximize2, Minus, Plus, Sparkles } from 'lucide-react';
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { ONE_FACTORY, type FactoryGroup, type GroupFlow } from './factory-groups';
import type { Form } from './icons';
import { BADGE_HEIGHT, BADGE_WIDTH, badgeWidth, LinkBadge, type Badge } from './link-badge';
import { curvePath, linkCurves, placeBadges, type Box, type Direction } from './link-layout';
import { machineKey } from './machines';
import { columnTitles } from './stages';
import { traceNode, type PlanGraph, type PlanNode } from './plan-graph';

const SPREAD = 4;
const nodeWidth = 216;
const nodeHeight = 76;
const rowHeight = 94;
const margin = 32;
const heading = 34;
const gaps = { plain: { across: 48, down: 52 }, badges: { across: BADGE_WIDTH + 16, down: 68 } };
const sideGap = 24;
const formLabel: Record<Form, string> = { solid: 'Belt', liquid: 'Liquid pipe', gas: 'Gas pipe' };

const LABELLED = 60;
const STUB_LABEL = 84;
const stubLift = (index: number, of: number) => (of > 2 && index % 2 ? 12 : 0);

const DIRECTION_KEY = 'ficsitops.graphDirection';
function storedDirection(): Direction | null {
  try {
    const value = localStorage.getItem(DIRECTION_KEY);
    return value === 'across' || value === 'down' ? value : null;
  } catch {
    return null;
  }
}

export function GraphView({
  graph,
  trace,
  selection,
  describe,
  icon,
  formOf,
  machineName,
  factories,
  kept,
  itemName,
  rate,
  carrier,
  onKeep,
  onSuggest,
  onRename,
  onSelect,
}: {
  graph: PlanGraph;
  trace: ReturnType<typeof traceNode> | null;
  selection: string | null;
  describe: (node: PlanNode) => { label: string; detail: string; kind: string; note?: string };
  icon: (node: PlanNode) => ReactNode;
  formOf: (itemId: string) => Form;
  machineName: (buildingId: string) => string;
  factories: readonly FactoryGroup[];
  kept: boolean;
  onKeep: () => void;
  onSuggest: () => void;
  onRename: (factoryId: string, name: string) => void;
  itemName: (itemId: string) => string;
  rate: (flow: GroupFlow) => string;
  carrier: (flow: GroupFlow) => { tier: number; lines: number } | null;
  onSelect: (id: string) => void;
}) {
  const [showFactories, setShowFactories] = useState(false);
  const [factory, setFactory] = useState<{ id: string; pinned: boolean } | null>(null);
  const factoryOf = useMemo(
    () => new Map(factories.flatMap((group, index) => group.nodes.map((node) => [node, index]))),
    [factories],
  );
  const shownFactory = showFactories ? factories.find(({ id }) => id === factory?.id) : undefined;
  const inFactory = shownFactory ? new Set(shownFactory.nodes) : null;
  const region = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState({ width: 1000, height: 600 });
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  useLayoutEffect(() => {
    const element = region.current!;
    const observer = new ResizeObserver(() => setSpace({ width: element.clientWidth, height: element.clientHeight }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const [direction, setDirection] = useState<Direction | null>(storedDirection);
  function chooseDirection(next: Direction | null) {
    setDirection(next);
    setZoom(null);
    try {
      if (next) localStorage.setItem(DIRECTION_KEY, next);
      else localStorage.removeItem(DIRECTION_KEY);
    } catch {}
  }
  const allBadges = graph.flows.length <= LABELLED;
  const gap = allBadges ? gaps.badges : gaps.plain;
  const columnWidth = nodeWidth + gap.across;
  const layerHeight = nodeHeight + gap.down;
  const across = {
    width: margin * 2 + (graph.layers - 1) * columnWidth + nodeWidth,
    height: heading + margin * 2 + (graph.rows - 1) * rowHeight + nodeHeight,
  };
  const down = {
    width: margin * 2 + (graph.rows - 1) * (nodeWidth + sideGap) + nodeWidth,
    height: margin * 2 + (graph.layers - 1) * layerHeight + nodeHeight + heading,
  };
  const fits = (size: { width: number; height: number }) =>
    Math.min(space.width / size.width, space.height > 0 ? space.height / size.height : Number.POSITIVE_INFINITY);
  const crowded = Math.max(fits(down), fits(across)) < 0.45;
  const flow = direction ?? (crowded || fits(down) > fits(across) * 1.15 ? 'down' : 'across');
  const { width, height } = flow === 'down' ? down : across;
  const fit = fits({ width, height });
  const scale = zoom ?? (Number.isFinite(fit) && fit > 0 ? Math.min(1, Math.max(0.45, fit)) : 1);
  const step = (factor: number) => setZoom(Math.min(1.5, Math.max(0.25, scale * factor)));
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
  const stopDrag = () => {
    drag.current = null;
  };
  const forms = new Set(graph.flows.map(({ itemId }) => formOf(itemId)));
  const titles = useMemo(() => columnTitles(graph), [graph]);
  const machines = [...new Set(graph.nodes.flatMap(({ buildingId }) => (buildingId ? [buildingId] : [])))];
  const targets = graph.nodes.filter(({ kind }) => kind === 'target');
  const activeTarget = targets.some(({ id }) => id === target) ? target : null;
  const preview = [hovered, focused, activeTarget].find((id) => id && graph.nodes.some((node) => node.id === id));
  const visibleTrace = useMemo(
    () => (preview ? traceNode(graph.flows, preview) : trace),
    [graph.flows, preview, trace],
  );
  const focus = preview ?? selection;
  const neighbours = useMemo(
    () =>
      new Set(focus ? graph.flows.flatMap(({ from, to }) => (from === focus ? [to] : to === focus ? [from] : [])) : []),
    [graph.flows, focus],
  );
  const nodeById = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node])), [graph.nodes]);
  const stubs = useMemo(() => {
    const found = new Map<string, { index: number; of: number }>();
    const into = new Map<string, string[]>();
    const fanOut = new Map<string, number>();
    for (const { from } of graph.flows) fanOut.set(from, (fanOut.get(from) ?? 0) + 1);
    const big = graph.flows.length > LABELLED;
    for (const { id, from, to } of graph.flows) {
      const span = nodeById.get(to)!.layer - nodeById.get(from)!.layer;
      if (Math.abs(span) > 2 || (big && fanOut.get(from)! >= SPREAD)) into.set(to, [...(into.get(to) ?? []), id]);
    }
    for (const ids of into.values()) ids.forEach((id, index) => found.set(id, { index, of: ids.length }));
    return found;
  }, [graph.flows, nodeById]);
  const at = new Map(
    graph.nodes.map((node) => [
      node.id,
      flow === 'down'
        ? { x: margin + node.row * (nodeWidth + sideGap), y: margin + heading + node.layer * layerHeight }
        : { x: margin + node.layer * columnWidth, y: heading + margin + node.row * rowHeight },
    ]),
  );
  const boxes = new Map(
    [...at].map(([id, spot]): [string, Box] => [id, { ...spot, width: nodeWidth, height: nodeHeight }]),
  );
  const isDirect = ({ from, to }: { from: string; to: string }) => focus !== null && (from === focus || to === focus);
  const curves = linkCurves(graph.flows, boxes, flow, (id) => !stubs.has(id));
  const badges = new Map(
    graph.flows
      .filter((link) => isDirect(link) || (allBadges && !stubs.has(link.id)))
      .sort((a, b) => Number(stubs.has(a.id)) - Number(stubs.has(b.id)))
      .map((link): [string, Badge] => {
        const { tier = null, lines = 1 } = carrier(link) ?? {};
        return [link.id, { itemId: link.itemId, rate: `${rate(link)}/min`, tier, lines }];
      }),
  );
  const stubLabels = graph.flows
    .filter((link) => stubs.has(link.id) && !isDirect(link))
    .map(({ id, to }): Box => {
      const { x, y } = at.get(to)!;
      const { index, of } = stubs.get(id)!;
      if (flow === 'across')
        return {
          x: x - STUB_LABEL - 25,
          y: y + (nodeHeight * (index + 1)) / (of + 1) - 7,
          width: STUB_LABEL,
          height: 12,
        };
      const middle = x + (nodeWidth * (index + 1)) / (of + 1);
      return { x: middle - STUB_LABEL / 2, y: y - 31 - stubLift(index, of), width: STUB_LABEL, height: 12 };
    });
  const spots = placeBadges(
    [...badges].map(([id, badge]) => ({
      id,
      width: badgeWidth(badge),
      height: BADGE_HEIGHT,
      keep: isDirect(graph.flows.find((link) => link.id === id)!),
    })),
    curves,
    [...boxes.values(), ...stubLabels],
  );
  const revealing = useRef<string | null>(null);
  function reveal(id: string) {
    const element = region.current;
    const spot = at.get(id);
    const inner = element?.querySelector<HTMLElement>('.graph-size');
    if (!element || !spot || !inner) return;
    const [outer, box] = [element.getBoundingClientRect(), inner.getBoundingClientRect()];
    element.scrollTo({
      left: box.left - outer.left + element.scrollLeft + (spot.x + nodeWidth / 2) * scale - element.clientWidth / 2,
      top: box.top - outer.top + element.scrollTop + (spot.y + nodeHeight / 2) * scale - element.clientHeight / 2,
    });
  }
  useLayoutEffect(() => {
    if (!revealing.current) return;
    reveal(revealing.current);
    revealing.current = null;
  });
  return (
    <div className="graph-view">
      <div className="graph-toolbar">
        {targets.length > 1 && (
          <div className="target-focus" role="group" aria-label="Focus graph on a target">
            <button aria-pressed={activeTarget === null} onClick={() => setTarget(null)}>
              All targets
            </button>
            {targets.map((node) => (
              <button
                key={node.id}
                aria-pressed={node.id === activeTarget}
                onClick={() => {
                  revealing.current = node.id;
                  setTarget(node.id);
                }}
              >
                {describe(node).label}
              </button>
            ))}
          </div>
        )}
        <button
          className="factory-toggle"
          aria-pressed={showFactories}
          onClick={() => {
            setShowFactories(!showFactories);
            setFactory(null);
          }}
        >
          <Factory size={15} aria-hidden="true" /> Factories
        </button>
        <div className="zoom" role="group" aria-label="Graph zoom">
          <button onClick={() => step(1 / 1.25)} aria-label="Zoom out" title="Zoom out">
            <Minus size={16} aria-hidden="true" />
          </button>
          <output aria-label="Zoom level">{Math.round(scale * 100)}%</output>
          <button onClick={() => step(1.25)} aria-label="Zoom in" title="Zoom in">
            <Plus size={16} aria-hidden="true" />
          </button>
          <button onClick={() => setZoom(null)} aria-label="Fit to view" title="Fit to view">
            <Maximize2 size={15} aria-hidden="true" />
          </button>
        </div>
        <div className="zoom layout-choice" role="radiogroup" aria-label="Graph layout">
          <button
            role="radio"
            aria-checked={direction === null}
            onClick={() => chooseDirection(null)}
            title={`Auto: picks by the plan's size, now ${flow === 'down' ? 'top to bottom' : 'left to right'}`}
            aria-label="Auto layout"
          >
            <Sparkles size={14} aria-hidden="true" /> Auto
          </button>
          <button
            role="radio"
            aria-checked={direction === 'across'}
            onClick={() => chooseDirection('across')}
            title="Left to right"
            aria-label="Left to right"
          >
            <ArrowRightToLine size={15} aria-hidden="true" />
          </button>
          <button
            role="radio"
            aria-checked={direction === 'down'}
            onClick={() => chooseDirection('down')}
            title="Top to bottom"
            aria-label="Top to bottom"
          >
            <ArrowDownToLine size={15} aria-hidden="true" />
          </button>
        </div>
      </div>
      {showFactories && (
        <div
          className="factory-strip"
          role="group"
          aria-label={`${kept ? 'Your factories' : 'Suggested factories'}, rates per minute`}
        >
          {factories.length <= 1 && !kept ? (
            <p className="card-note">
              This plan fits in one factory. Splitting is suggested from {ONE_FACTORY} machines.
            </p>
          ) : (
            <>
              <div className="factory-actions">
                {kept ? (
                  <button className="quiet" onClick={onSuggest}>
                    Back to suggestions
                  </button>
                ) : (
                  <button className="quiet" onClick={onKeep}>
                    Keep these factories
                  </button>
                )}
                <small>
                  {kept
                    ? 'Rename them here. Move a recipe from the inspector.'
                    : 'Keep them to rename them and move recipes between them.'}
                </small>
              </div>
              {factories.map((group, index) => {
                const name = group.name ?? itemName(group.itemId);
                const highlight = (pinned: boolean) =>
                  setFactory((now) => (now?.pinned && !pinned ? now : { id: group.id, pinned }));
                const release = () => setFactory((now) => (now?.pinned ? now : null));
                return (
                  <div
                    key={group.id}
                    className="factory-card"
                    style={{ '--factory': `var(--factory-${index % 8})` } as CSSProperties}
                  >
                    {kept && (
                      <input
                        aria-label={`Name of factory ${index + 1}`}
                        defaultValue={name}
                        maxLength={80}
                        key={name}
                        onBlur={(event) => {
                          const next = event.target.value.trim();
                          if (next && next !== name) onRename(group.id, next);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') event.currentTarget.blur();
                        }}
                      />
                    )}
                    <button
                      className="factory-focus"
                      aria-pressed={factory?.id === group.id && factory.pinned}
                      aria-label={`Highlight ${name}`}
                      onPointerEnter={() => highlight(false)}
                      onPointerLeave={release}
                      onFocus={() => highlight(false)}
                      onBlur={release}
                      onClick={() =>
                        setFactory((now) =>
                          now?.id === group.id && now.pinned ? null : { id: group.id, pinned: true },
                        )
                      }
                    >
                      {!kept && <strong>{name}</strong>}
                      <small>{group.machines.toLocaleString(undefined, { maximumFractionDigits: 0 })} machines</small>
                      <span className="factory-flow">
                        <b>In</b>{' '}
                        {group.imports
                          .slice(0, 3)
                          .map((flow) => `${rate(flow)} ${itemName(flow.itemId)}`)
                          .join(', ') || 'nothing'}
                        {group.imports.length > 3 && ` and ${group.imports.length - 3} more`}
                      </span>
                      <span className="factory-flow">
                        <b>Out</b>{' '}
                        {group.exports
                          .slice(0, 3)
                          .map((flow) => `${rate(flow)} ${itemName(flow.itemId)}`)
                          .join(', ') || 'nothing'}
                        {group.exports.length > 3 && ` and ${group.exports.length - 3} more`}
                      </span>
                    </button>
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
      <div
        className="graph-scroll"
        ref={region}
        role="region"
        aria-label="Production graph"
        tabIndex={0}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={stopDrag}
        onPointerCancel={stopDrag}
      >
        <div className="graph-size" style={{ width: width * scale, height: height * scale }}>
          <div className="graph" style={{ width, height, transform: `scale(${scale})` }}>
            <svg className="connections" width={width} height={height} aria-hidden="true">
              {graph.flows.map((link) => {
                const { id, from, to, itemId } = link;
                const end = at.get(to)!;
                const traced = visibleTrace?.flows.has(id);
                const direct = isDirect(link);
                const stub = stubs.get(id);
                if (stub && !direct) {
                  const { index, of } = stub;
                  const name = itemName(itemId);
                  const short = name.length > 16 ? `${name.slice(0, 15)}…` : name;
                  const dim = visibleTrace ? Boolean(traced) : undefined;
                  if (flow === 'down') {
                    const x = end.x + (nodeWidth * (index + 1)) / (of + 1);
                    const lift = stubLift(index, of);
                    return (
                      <g key={id} className="link-stub">
                        <title>{`${name} from ${describe(nodeById.get(from)!).label}`}</title>
                        <path
                          d={`M ${x} ${end.y - 18 - lift} L ${x} ${end.y}`}
                          data-form={formOf(itemId)}
                          data-traced={dim}
                        />
                        <text x={x} y={end.y - 21 - lift} textAnchor="middle">
                          {short}
                        </text>
                      </g>
                    );
                  }
                  const y = end.y + (nodeHeight * (index + 1)) / (of + 1);
                  return (
                    <g key={id} className="link-stub">
                      <title>{`${name} from ${describe(nodeById.get(from)!).label}`}</title>
                      <path d={`M ${end.x - 22} ${y} L ${end.x} ${y}`} data-form={formOf(itemId)} data-traced={dim} />
                      <text x={end.x - 25} y={y + 3} textAnchor="end">
                        {short}
                      </text>
                    </g>
                  );
                }
                const spot = spots.get(id);
                return (
                  <g key={id}>
                    <path
                      d={curvePath(curves.get(id)!)}
                      data-form={formOf(itemId)}
                      data-traced={traced}
                      data-direct={direct || undefined}
                    />
                    {spot && (direct || !visibleTrace) && <LinkBadge badge={badges.get(id)!} spot={spot} />}
                  </g>
                );
              })}
            </svg>
            {titles.map((title, layer) => (
              <span
                key={layer}
                className="column-title"
                data-flow={flow}
                style={
                  flow === 'down'
                    ? {
                        left: margin,
                        top: margin + heading + layer * layerHeight - 24,
                        width: Math.max(nodeWidth, width - margin * 2),
                      }
                    : { left: margin + layer * columnWidth, top: margin / 2, width: nodeWidth }
                }
              >
                {title}
              </span>
            ))}
            {graph.nodes.map((node) => {
              const { label, detail, kind, note } = describe(node);
              const { x, y } = at.get(node.id)!;
              return (
                <button
                  key={node.id}
                  className="graph-node"
                  aria-label={[kind, label, detail, note].filter(Boolean).join(' ')}
                  data-kind={node.kind}
                  data-machine={node.buildingId && machineKey(node.buildingId)}
                  title={label}
                  data-dimmed={
                    inFactory ? !inFactory.has(node.id) : visibleTrace ? !visibleTrace.nodes.has(node.id) : undefined
                  }
                  data-far={
                    (!inFactory &&
                      focus &&
                      node.id !== focus &&
                      visibleTrace?.nodes.has(node.id) &&
                      !neighbours.has(node.id)) ||
                    undefined
                  }
                  data-factory={
                    showFactories && (factories.length > 1 || kept) && factoryOf.has(node.id)
                      ? factoryOf.get(node.id)! % 8
                      : undefined
                  }
                  aria-pressed={selection === node.id}
                  onClick={() => {
                    setTarget(null);
                    onSelect(node.id);
                  }}
                  onPointerEnter={(event) => {
                    if (event.pointerType === 'mouse' || event.pointerType === 'pen') setHovered(node.id);
                  }}
                  onPointerLeave={() => setHovered((current) => (current === node.id ? null : current))}
                  onFocus={(event) => {
                    if (event.currentTarget.matches(':focus-visible')) setFocused(node.id);
                  }}
                  onBlur={() => setFocused((current) => (current === node.id ? null : current))}
                  style={{ left: x, top: y, width: nodeWidth, height: nodeHeight }}
                >
                  <span className="node-icon">{icon(node)}</span>
                  <span className="kind">{note ?? kind}</span>
                  <strong>{label}</strong>
                  <small>{detail}</small>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <ul className="legend" aria-label="Colours">
        {machines.map((id) => (
          <li key={id} data-machine={machineKey(id)}>
            {machineName(id)}
          </li>
        ))}
        {(Object.keys(formLabel) as Form[])
          .filter((form) => forms.has(form))
          .map((form) => (
            <li key={form} data-form={form}>
              {formLabel[form]}
            </li>
          ))}
        {visibleTrace && <li data-form="traced">Traced</li>}
      </ul>
    </div>
  );
}
