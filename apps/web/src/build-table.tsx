import { useState } from 'react';
import type { MachineRow } from '../../../packages/solver/src/schedule-machines';
import { builtCount, type Built } from './build-progress';
import { clockPercent, megawatts, number } from './format';
import { MachineIcon } from './icons';
import { MachineBlocks } from './machine-card';
import { byMachine, machineKey } from './machines';

type Group = { key: string; title: string; buildingId?: string; rows: readonly MachineRow[]; note?: string };

export function BuildTable({
  stages,
  mined,
  factories = [],
  exact,
  highest,
  built,
  traced,
  label,
  onSelect,
  onBuilt,
}: {
  stages: readonly { stage: number; title: string; rows: readonly MachineRow[] }[];
  mined: readonly MachineRow[];
  factories?: readonly { key: string; title: string; rows: readonly MachineRow[] }[];
  exact: (row: MachineRow) => number;
  highest: (row: MachineRow) => number;
  built: Built;
  traced: (row: MachineRow) => boolean | undefined;
  label: (id: string) => string;
  onSelect: (row: MachineRow) => void;
  onBuilt: (row: MachineRow, count: number) => void;
}) {
  const [choice, setBy] = useState<'stage' | 'machine' | 'factory'>('stage');
  const by = choice === 'factory' && factories.length < 2 ? 'stage' : choice;
  const [only, setOnly] = useState<string | null>(null);
  const machines = byMachine(
    stages.flatMap(({ rows }) => rows),
    exact,
  );
  const shown = machines.some(({ buildingId }) => buildingId === only) ? only : null;
  const keep = (rows: readonly MachineRow[]) => rows.filter(({ buildingId }) => !shown || buildingId === shown);
  const groups: Group[] =
    by === 'stage'
      ? stages.map(({ stage, title, rows }) => ({
          key: `stage ${stage}`,
          title: stage ? `Stage ${stage} · ${title}` : title,
          rows: keep(rows),
        }))
      : by === 'factory'
        ? [{ key: 'mined', title: 'Mining and extraction', rows: mined }, ...factories].map(({ key, title, rows }) => ({
            key,
            title,
            rows: keep(rows),
          }))
        : machines
            .filter(({ buildingId }) => !shown || buildingId === shown)
            .map(({ buildingId, rows, machines: count, exact: needed }) => ({
              key: buildingId,
              buildingId,
              title: label(buildingId),
              rows,
              note: `${number(count)} to build · ${number(needed, 2)} exact`,
            }));
  return (
    <>
      <div className="build-by" role="group" aria-label="Group the list">
        <button aria-pressed={by === 'stage'} onClick={() => setBy('stage')}>
          By stage
        </button>
        <button aria-pressed={by === 'machine'} onClick={() => setBy('machine')}>
          By machine
        </button>
        {factories.length > 1 && (
          <button aria-pressed={by === 'factory'} onClick={() => setBy('factory')}>
            By factory
          </button>
        )}
      </div>
      <ul className="machine-key" aria-label="Machine key">
        {machines.map(({ buildingId, machines: count }) => (
          <li key={buildingId} data-machine={machineKey(buildingId)}>
            <button
              aria-pressed={shown === buildingId}
              aria-label={`${number(count)} ${label(buildingId)}, show only these`}
              onClick={() => setOnly(shown === buildingId ? null : buildingId)}
            >
              <span className="machine-badge">
                <MachineIcon buildingId={buildingId} size={15} />
              </span>
              <b>{number(count)}</b>
              {label(buildingId)}
            </button>
          </li>
        ))}
      </ul>
      <div className="table-scroll" role="region" aria-label="Build list" tabIndex={0}>
        <table>
          <caption className="visually-hidden">Machines to build{shown ? `, ${label(shown)} only` : ''}</caption>
          <thead>
            <tr>
              <th scope="col">Recipe</th>
              <th scope="col">Machines</th>
              <th scope="col">Clock</th>
              <th scope="col">Shards</th>
              <th scope="col">Power</th>
              <th scope="col">Built</th>
            </tr>
          </thead>
          {groups
            .filter(({ rows }) => rows.length)
            .map(({ key, title, buildingId, rows, note }) => {
              const left = rows.reduce((sum, row) => sum + Math.max(0, row.machines - builtCount(built, row)), 0);
              return (
                <tbody key={key}>
                  <tr className="stage" data-machine={buildingId && machineKey(buildingId)}>
                    <th scope="rowgroup" colSpan={6}>
                      <span>
                        {buildingId && (
                          <span className="machine-badge">
                            <MachineIcon buildingId={buildingId} size={14} />
                          </span>
                        )}
                        {title}
                      </span>
                      {note && <small>{note}</small>}
                      <small>{left ? `${number(left)} left` : 'Done'}</small>
                    </th>
                  </tr>
                  {rows.map((row) => (
                    <tr
                      key={`${row.recipeId}/${row.buildingId}`}
                      data-machine={machineKey(row.buildingId)}
                      data-traced={traced(row)}
                      data-finished={builtCount(built, row) >= row.machines}
                    >
                      <th scope="row">
                        <button className="link" onClick={() => onSelect(row)}>
                          {label(row.recipeId)}
                        </button>
                      </th>
                      <td>
                        {number(row.machines)} × {label(row.buildingId)}
                        <small className="exact">{number(exact(row), 2)} exact</small>
                        <MachineBlocks row={row} highest={highest(row)} limit={20} small />
                      </td>
                      <td>
                        {clockPercent(row.clockRatio)}
                        {row.final && <small className="last-clock">last {clockPercent(row.final.clockRatio)}</small>}
                      </td>
                      <td>{number(row.shards)}</td>
                      <td>{megawatts(row.power)}</td>
                      <td>
                        <div className="built">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            inputMode="numeric"
                            aria-label={`${label(row.recipeId)} machines built`}
                            value={builtCount(built, row)}
                            onChange={(event) => onBuilt(row, event.target.valueAsNumber)}
                          />
                          <input
                            type="checkbox"
                            aria-label={`${label(row.recipeId)} finished`}
                            checked={builtCount(built, row) >= row.machines}
                            onChange={(event) => onBuilt(row, event.target.checked ? row.machines : 0)}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              );
            })}
        </table>
      </div>
    </>
  );
}
