import { useState, type ReactNode } from 'react';

export function useShowMore<T>(
  items: readonly T[],
  first: number,
): { shown: readonly T[]; more: (noun: string) => ReactNode } {
  const [open, setOpen] = useState(false);
  const clipped = !open && items.length > first + 2;
  return {
    shown: clipped ? items.slice(0, first) : items,
    more: (noun) =>
      items.length > first + 2 && (
        <button type="button" className="show-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {(open ? `Show fewer ${noun}` : `+${items.length - first} more ${noun}`).trim()}
        </button>
      ),
  };
}
