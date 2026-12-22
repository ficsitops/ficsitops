import type { MachineRow } from '../../../packages/solver/src/schedule-machines.ts';

export const number = (value: number, digits = 2) => value.toLocaleString(undefined, { maximumFractionDigits: digits });
export const amount = (value: number) =>
  value < 0.01 ? value.toLocaleString(undefined, { maximumSignificantDigits: 3 }) : number(value);
export const clockPercent = (ratio: number, digits = 4) => `${number(Math.ceil(ratio * 1e6 - 1e-3) / 1e4, digits)}%`;
export const withArticle = (name: string) => `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
export const megawatts = (power: MachineRow['power']) =>
  !power
    ? 'Unknown'
    : power.averageMw === null
      ? `up to ${number(power.maxMw, 1)} MW`
      : `${number(power.averageMw, 1)} MW`;
export const duration = (minutes: number) => {
  if (minutes < 1) return `${Math.max(1, Math.round(minutes * 60))} s`;
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes - hours * 60);
  return rest === 0 || (hours >= 10 && rest < 5)
    ? `${hours} h`
    : rest === 60
      ? `${hours + 1} h`
      : `${hours} h ${rest} min`;
};
