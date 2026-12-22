export const MACHINE_LIFT_M = 10;
export const PUMPS = [
  { name: 'Pipeline Pump Mk.1', liftM: 20, mw: 4 },
  { name: 'Pipeline Pump Mk.2', liftM: 50, mw: 8 },
] as const;

export function pumpsFor(heightM: number, liftM: number, startM = MACHINE_LIFT_M): number {
  if (!(heightM > startM)) return 0;
  return Math.ceil((heightM - startM) / liftM - 1e-9);
}
