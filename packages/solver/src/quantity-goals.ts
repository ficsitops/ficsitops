export function quantityGoals(
  bill: readonly { itemId: string; count: number }[],
  minutes: number,
): { itemId: string; perMinute: number }[] {
  if (!Number.isFinite(minutes) || minutes <= 0) throw new RangeError('Production window must be positive and finite');
  const totals = new Map<string, number>();
  for (const { itemId, count } of bill) {
    if (!itemId.trim()) throw new RangeError('Each quantity goal needs an item ID');
    if (!Number.isFinite(count) || count <= 0) throw new RangeError('Each quantity must be positive and finite');
    totals.set(itemId, (totals.get(itemId) ?? 0) + count);
  }
  return [...totals].map(([itemId, count]) => {
    const perMinute = count / minutes;
    if (!Number.isFinite(perMinute) || perMinute <= 0)
      throw new RangeError('Delivery rate must be positive and finite');
    return { itemId, perMinute };
  });
}
