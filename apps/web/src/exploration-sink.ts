export const EXPLORATION_SINK: Readonly<Record<string, number>> = { Desc_AlienDNACapsule_C: 1000 };

export function explorationCoupons(points: number): number {
  let coupons = 0;
  let left = points;
  for (let cost = 1000; left >= cost && coupons < 3000; cost += 1000) {
    for (let repeat = 0; repeat < 3 && left >= cost; repeat++) {
      left -= cost;
      coupons++;
    }
  }
  return coupons;
}
