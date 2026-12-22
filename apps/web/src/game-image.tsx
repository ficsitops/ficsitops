import { useState, type ReactNode } from 'react';

declare const __GAME_DATA_ID__: string | null;
declare const __GAME_IMAGES__: boolean;

export function GameImage({ id, size, fallback = null }: { id: string; size: number; fallback?: ReactNode }) {
  const [missing, setMissing] = useState<string | null>(null);
  if (!__GAME_IMAGES__ || missing === id) return fallback;
  return (
    <img
      className="game-image"
      src={`/game-data/icons/${encodeURIComponent(id)}.webp?v=${encodeURIComponent(__GAME_DATA_ID__ ?? '')}`}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      onError={() => setMissing(id)}
    />
  );
}
