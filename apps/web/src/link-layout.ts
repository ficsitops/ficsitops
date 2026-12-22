export type Direction = 'across' | 'down';
export type Point = readonly [number, number];
export type Box = { x: number; y: number; width: number; height: number };
export type Link = { id: string; from: string; to: string };
type Curve = readonly [Point, Point, Point, Point];

const PORT_SHARE = 0.75;
const PORT_GAP = { across: 18, down: 64 };
const STEPS = 24;
const CLEARANCE = 3;

const along = (points: Curve, axis: 0 | 1, t: number) =>
  (1 - t) ** 3 * points[0][axis] +
  3 * (1 - t) ** 2 * t * points[1][axis] +
  3 * (1 - t) * t ** 2 * points[2][axis] +
  t ** 3 * points[3][axis];

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width + CLEARANCE &&
  b.x < a.x + a.width + CLEARANCE &&
  a.y < b.y + b.height + CLEARANCE &&
  b.y < a.y + a.height + CLEARANCE;

function ports(links: readonly Link[], boxes: ReadonlyMap<string, Box>, flow: Direction, end: 'from' | 'to') {
  const other = end === 'from' ? 'to' : 'from';
  const across = (id: string) => (flow === 'down' ? boxes.get(id)!.x : boxes.get(id)!.y);
  const groups = new Map<string, Link[]>();
  for (const link of links) groups.set(link[end], [...(groups.get(link[end]) ?? []), link]);
  const offsets = new Map<string, number>();
  for (const [node, group] of groups) {
    const box = boxes.get(node)!;
    const size = flow === 'down' ? box.width : box.height;
    const gap = Math.min(PORT_GAP[flow], (size * PORT_SHARE) / group.length);
    group
      .sort((a, b) => across(a[other]) - across(b[other]))
      .forEach((link, index) => offsets.set(link.id, (index - (group.length - 1) / 2) * gap));
  }
  return offsets;
}

export function linkCurves(
  links: readonly Link[],
  boxes: ReadonlyMap<string, Box>,
  flow: Direction,
  spread: (id: string) => boolean,
): Map<string, Curve> {
  const spreading = links.filter(({ id }) => spread(id));
  const leaving = ports(spreading, boxes, flow, 'from');
  const arriving = ports(spreading, boxes, flow, 'to');
  return new Map(
    links.map(({ id, from, to }) => {
      const [start, end] = [boxes.get(from)!, boxes.get(to)!];
      const [out, into] = [leaving.get(id) ?? 0, arriving.get(id) ?? 0];
      if (flow === 'down') {
        const [x1, y1] = [start.x + start.width / 2 + out, start.y + start.height];
        const x2 = end.x + end.width / 2 + into;
        const bend = Math.max(30, Math.abs(end.y - y1) / 2);
        return [
          id,
          [
            [x1, y1],
            [x1, y1 + bend],
            [x2, end.y - bend],
            [x2, end.y],
          ],
        ] as const;
      }
      const [x1, y1] = [start.x + start.width, start.y + start.height / 2 + out];
      const y2 = end.y + end.height / 2 + into;
      const bend = Math.max(40, Math.abs(end.x - x1) / 2);
      return [
        id,
        [
          [x1, y1],
          [x1 + bend, y1],
          [end.x - bend, y2],
          [end.x, y2],
        ],
      ] as const;
    }),
  );
}

export const curvePath = ([a, b, c, d]: Curve) => `M ${a.join(' ')} C ${b.join(' ')} ${c.join(' ')} ${d.join(' ')}`;

export function placeBadges(
  badges: readonly { id: string; width: number; height: number; keep: boolean }[],
  curves: ReadonlyMap<string, Curve>,
  obstacles: readonly Box[],
): Map<string, Point> {
  const taken = [...obstacles];
  const spots = new Map<string, Point>();
  const tries = Array.from({ length: STEPS - 1 }, (_, index) => (index + 1) / STEPS).sort(
    (a, b) => Math.abs(a - 0.5) - Math.abs(b - 0.5),
  );
  for (const { id, width, height, keep } of badges) {
    const curve = curves.get(id)!;
    const at = (t: number): Point => [along(curve, 0, t), along(curve, 1, t)];
    const boxAt = ([x, y]: Point): Box => ({ x: x - width / 2, y: y - height / 2, width, height });
    const free = tries.map(at).find((spot) => !taken.some((box) => overlaps(boxAt(spot), box)));
    const spot = free ?? (keep ? at(0.5) : null);
    if (!spot) continue;
    spots.set(id, spot);
    taken.push(boxAt(spot));
  }
  return spots;
}
