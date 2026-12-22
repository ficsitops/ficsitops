import { useState, type ReactNode } from 'react';

declare const __GAME_DATA_ID__: string | null;
declare const __GAME_IMAGES__: boolean;

export const imageSource = (id: string) =>
  __GAME_IMAGES__
    ? `/game-data/icons/${encodeURIComponent(id)}.webp?v=${encodeURIComponent(__GAME_DATA_ID__ ?? '')}`
    : null;

export function GameImage({ id, size, fallback = null }: { id: string; size: number; fallback?: ReactNode }) {
  const [missing, setMissing] = useState<string | null>(null);
  const source = imageSource(id);
  if (!source || missing === id) return fallback;
  return (
    <img
      className="game-image"
      src={source}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setMissing(id)}
    />
  );
}
