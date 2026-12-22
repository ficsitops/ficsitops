import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';

export type Side = 'setup' | 'inspector';
const KEY = 'ficsitops.panels';
const DEFAULTS: Record<Side, number> = { setup: 312, inspector: 304 };
const MIN = 248;
const MAX = 640;
const STEP = 24;

type Widths = Partial<Record<Side, number>>;
function stored(): Widths {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (typeof value !== 'object' || value === null) return {};
    const widths: Widths = {};
    for (const side of ['setup', 'inspector'] as const) {
      const width = (value as Record<string, unknown>)[side];
      if (typeof width === 'number' && Number.isFinite(width)) widths[side] = clamp(width);
    }
    return widths;
  } catch {
    return {};
  }
}
const clamp = (width: number) => Math.round(Math.min(MAX, Math.max(MIN, width)));
const variable = (side: Side) => `--${side}-width`;

export function usePanelWidths() {
  const [widths, setWidths] = useState<Widths>(stored);
  const style = Object.fromEntries(
    Object.entries(widths).map(([side, width]) => [variable(side as Side), `${width}px`]),
  ) as CSSProperties;
  const save = (side: Side, width: number | undefined) =>
    setWidths((before) => {
      const next = { ...before };
      if (width === undefined) delete next[side];
      else next[side] = clamp(width);
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        // Without storage the width lasts until the page closes.
      }
      return next;
    });
  return { widths, style, save };
}

export function ResizeHandle({
  side,
  label,
  width,
  grid,
  onResize,
}: {
  side: Side;
  label: string;
  width: number | undefined;
  grid: RefObject<HTMLElement | null>;
  onResize: (width: number | undefined) => void;
}) {
  const current = width ?? DEFAULTS[side];
  const direction = side === 'setup' ? 1 : -1;
  function start(event: PointerEvent<HTMLDivElement>) {
    const box = grid.current;
    if (!box || event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const { left, right } = box.getBoundingClientRect();
    const widthAt = (x: number) => clamp(Math.min(side === 'setup' ? x - left : right - x, (right - left) * 0.45));
    let latest = current;
    box.setAttribute('data-resizing', side);
    const move = (moved: globalThis.PointerEvent) => {
      latest = widthAt(moved.clientX);
      box.style.setProperty(variable(side), `${latest}px`);
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      box.removeAttribute('data-resizing');
      onResize(latest);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }
  function key(event: KeyboardEvent<HTMLDivElement>) {
    const change: Record<string, number | null | undefined> = {
      ArrowLeft: current - STEP * direction,
      ArrowRight: current + STEP * direction,
      Home: direction === 1 ? MIN : MAX,
      End: direction === 1 ? MAX : MIN,
      Enter: null,
    };
    if (!(event.key in change)) return;
    event.preventDefault();
    const next = change[event.key];
    onResize(next === null ? undefined : next);
  }
  return (
    <div
      className="resize-handle"
      data-side={side}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      aria-valuenow={current}
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
      onPointerDown={start}
      onKeyDown={key}
      onDoubleClick={() => onResize(undefined)}
    />
  );
}
