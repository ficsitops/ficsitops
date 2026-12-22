import type { ReactNode } from 'react';
import type { buildProgress, remainingMaterials } from './build-progress';
import { GameImage } from './game-image';
import { number } from './format';

export function BuildProgress({
  progress,
  materials,
  unplaced,
  label,
  onReset,
  children,
}: {
  progress: ReturnType<typeof buildProgress>;
  materials: ReturnType<typeof remainingMaterials>;
  unplaced: readonly (readonly [string, number])[];
  label: (id: string) => string;
  onReset: () => void;
  children: ReactNode;
}) {
  return (
    <>
      <div className="build-head">
        <h3>Factory construction</h3>
        <strong>{Math.floor((progress.builtMachines / progress.machines) * 100)}%</strong>
        {progress.builtMachines > 0 && (
          <button
            className="quiet"
            onClick={() => {
              if (confirm('Clear everything marked as built in this plan?')) onReset();
            }}
          >
            Reset
          </button>
        )}
      </div>
      <progress
        className="build-bar"
        aria-label="Machines built"
        max={progress.machines}
        value={progress.builtMachines}
      />
      <dl className="totals" aria-label="Build progress">
        <div>
          <dt>Lines finished</dt>
          <dd>
            {number(progress.finishedRows)} of {number(progress.rows)}
          </dd>
        </div>
        <div>
          <dt>Machines built</dt>
          <dd>
            {number(progress.builtMachines)} of {number(progress.machines)}
          </dd>
        </div>
      </dl>
      {unplaced.length > 0 && (
        <div className="notice">
          <p>
            This plan was saved without the building for these counts, so they are not used. Enter them again to count
            them:
          </p>
          <ul>
            {unplaced.map(([recipeId, count]) => (
              <li key={recipeId}>
                {label(recipeId)}: {number(count)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {children}
      <section className="materials" aria-labelledby="materials-heading">
        <h3 id="materials-heading">Materials for the machines left to build</h3>
        {materials.items.length > 0 ? (
          <ul>
            {materials.items
              .map((item) => ({ ...item, name: label(item.itemId) }))
              .sort((a, b) => a.name.localeCompare(b.name))
              .map(({ itemId, name, amount: count }) => (
                <li key={itemId}>
                  <span className="pictured">
                    <GameImage id={itemId} size={24} />
                    {name}
                  </span>
                  <span>{number(count)}</span>
                </li>
              ))}
          </ul>
        ) : (
          materials.unknown.length === 0 && <p>Everything is built.</p>
        )}
        {materials.unknown.length > 0 && (
          <p>Not included, because the cost is not certain: {materials.unknown.map(label).join(', ')}.</p>
        )}
        <p>Belts, pipes, power lines, generators and the extractors on resource wells are not included.</p>
      </section>
    </>
  );
}
