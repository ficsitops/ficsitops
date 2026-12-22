import { newRow, type RateRow } from './game-data.ts';

export function simpleRate(perMinute: number): number {
  return perMinute >= 1 ? Math.round(perMinute) : Math.max(0.1, Math.round(perMinute * 10) / 10);
}

export function typedRate(perMinute: number, round: 'down' | 'nearest' = 'nearest'): number {
  const cents = round === 'down' ? Math.floor(perMinute * 100 + 1e-9) : Math.round(perMinute * 100);
  return Math.max(1, cents) / 100;
}

export const tidySaved = (rate: string) =>
  /\.\d{5,}/.test(rate) && Number.isFinite(Number(rate)) ? String(typedRate(Number(rate))) : rate;

export function duration(minutes: number): string {
  const whole = Math.ceil(minutes - 1e-9);
  const hours = Math.floor(whole / 60),
    rest = whole % 60;
  return [hours && `${hours.toLocaleString()} h`, rest && `${rest} min`].filter(Boolean).join(' ') || '0 min';
}

const plain = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 });

export function goalTargets(
  goal: string,
  bill: readonly { itemId: string; count: number }[],
  minutes: number,
): RateRow[] {
  return bill.map(({ itemId, count }) => {
    const exact = count / minutes;
    const rate = simpleRate(exact);
    const time = duration(count / rate);
    const changed =
      Math.abs(rate - exact) > 1e-9 ? ` Exactly ${duration(minutes)} would need ${plain(exact)} a minute.` : '';
    return newRow(
      itemId,
      String(rate),
      `${goal} needs ${count.toLocaleString()}. At ${plain(rate)} a minute, that takes ${time}.${changed}`,
    );
  });
}
