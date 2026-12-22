import { Gem, Zap } from 'lucide-react';
import type { MachineRow } from '../../../packages/solver/src/schedule-machines';
import { clockPercent, megawatts, number } from './format';

export function MachineCard({ row, exact, highest }: { row: MachineRow; exact: number; highest: number }) {
  const { machines, clockRatio, final } = row;
  const running = (ratio: number, used: number) =>
    used < 0.9999 ? `${clockPercent(ratio)}, working ${number(used * 100, 1)}% of the time` : clockPercent(ratio);
  const machineWord = (count: number) => (count === 1 ? 'machine' : 'machines');
  return (
    <div className="machine-card">
      <dl className="machine-facts">
        <div>
          <dt>Exact</dt>
          <dd>{number(exact, 2)}</dd>
        </div>
        <div>
          <dt>To build</dt>
          <dd>{number(machines)}</dd>
        </div>
        <div>
          <dt>{final ? 'Final machine' : 'Clock'}</dt>
          <dd>{clockPercent((final ?? row).clockRatio, 1)}</dd>
        </div>
      </dl>
      <MachineBlocks row={row} highest={highest} limit={60} />
      <p>
        {final ? (
          <>
            {number(machines - 1)} {machineWord(machines - 1)} at {clockPercent(clockRatio)} + 1 machine at{' '}
            {running(final.clockRatio, final.utilization)}
          </>
        ) : (
          <>
            {number(machines)} {machineWord(machines)} at {running(clockRatio, row.utilization)}
          </>
        )}
      </p>
      <dl className="machine-costs">
        <div>
          <dt>
            <Zap size={14} aria-hidden="true" />
            Power
          </dt>
          <dd>{megawatts(row.power)}</dd>
        </div>
        <div>
          <dt>
            <Gem size={14} aria-hidden="true" />
            Power Shards
          </dt>
          <dd>{number(row.shards)}</dd>
        </div>
      </dl>
    </div>
  );
}

export function MachineBlocks({
  row,
  highest,
  limit,
  small = false,
}: {
  row: MachineRow;
  highest: number;
  limit: number;
  small?: boolean;
}) {
  const { machines, final } = row;
  const blocks = Math.min(machines, limit);
  return (
    <div className={small ? 'machine-blocks small' : 'machine-blocks'} aria-hidden="true">
      {Array.from({ length: blocks }, (_, index) => {
        const last = final && index === machines - 1 ? final : row;
        return (
          <span key={index}>
            <i style={{ inlineSize: `${Math.min(1, (last.clockRatio * last.utilization) / highest) * 100}%` }} />
          </span>
        );
      })}
      {machines > blocks && <small>+{number(machines - blocks)}</small>}
    </div>
  );
}
