import { imageSource } from './game-image';
import type { Point } from './link-layout';

export const BADGE_WIDTH = 104;
export const BADGE_HEIGHT = 20;
const CHARACTER = 5.8;

export type Badge = { itemId: string; rate: string; tier: number | null; lines: number };

const carrierText = ({ tier, lines }: Badge) => (tier === null ? '' : `${lines > 1 ? `${lines}×` : ''}Mk.${tier}`);
const leadOf = ({ itemId }: Badge) => (imageSource(itemId) ? 21 : 7);

export function badgeWidth(badge: Badge) {
  const carrier = carrierText(badge);
  return leadOf(badge) + (badge.rate.length + carrier.length) * CHARACTER + (carrier ? 13 : 6);
}

export function LinkBadge({ badge, spot: [x, y] }: { badge: Badge; spot: Point }) {
  const picture = imageSource(badge.itemId);
  const lead = leadOf(badge);
  const width = badgeWidth(badge);
  const carrier = carrierText(badge);
  return (
    <g className="link-badge" transform={`translate(${x - width / 2} ${y - BADGE_HEIGHT / 2})`}>
      <rect width={width} height={BADGE_HEIGHT} rx={6} />
      {picture && <image href={picture} x={3} y={2} width={16} height={16} />}
      <text x={lead} y={13.5} className="link-rate">
        {badge.rate}
      </text>
      {carrier && (
        <text x={lead + badge.rate.length * CHARACTER + 6} y={13.5} className="link-tier" data-tier={badge.tier}>
          {carrier}
        </text>
      )}
    </g>
  );
}
