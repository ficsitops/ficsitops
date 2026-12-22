import { flushSync } from 'react-dom';

export function transition(change: () => void) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!document.startViewTransition || calm) return change();
  document.startViewTransition(() => flushSync(change));
}
