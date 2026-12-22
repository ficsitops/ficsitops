import { useMemo, useState } from 'react';
import type { Loaded, PlanDraft } from './game-data';
import { completeThroughTier, unlockChoices, unlockContents, type UnlockChoice } from './unlocks';

const groups = [
  { title: 'Milestones', includes: ({ kind }: UnlockChoice) => kind === 'milestone' || kind === 'tutorial' },
  { title: 'Alternates', includes: ({ kind }: UnlockChoice) => kind === 'hardDriveAlternate' },
  { title: 'MAM research', includes: ({ kind }: UnlockChoice) => kind === 'mam' },
  {
    title: 'Other',
    includes: ({ kind }: UnlockChoice) => !['milestone', 'tutorial', 'hardDriveAlternate', 'mam'].includes(kind),
  },
];

export function UnlockPanel({
  loaded,
  label,
  draft,
  onChange,
  wide = false,
}: {
  loaded: Loaded;
  label: (id: string) => string;
  draft: PlanDraft;
  onChange: (part: Partial<PlanDraft>) => void;
  wide?: boolean;
}) {
  const contents = useMemo(() => unlockContents(loaded), [loaded]);
  const [filter, setFilter] = useState('');
  const choices = useMemo(() => unlockChoices(loaded), [loaded]);
  const { completed } = draft;
  const tiers = [
    ...new Set(choices.flatMap(({ kind, tier }) => (kind === 'milestone' && tier !== null ? [tier] : []))),
  ].sort((a, b) => a - b);
  function toggle(choice: UnlockChoice, on: boolean) {
    const next = new Set(completed);
    if (!on) next.delete(choice.id);
    else next.add(choice.id);
    const recipeIds =
      on && choice.kind === 'hardDriveAlternate'
        ? new Set([
            ...draft.recipeIds,
            ...loaded.dataset.schematics[choice.id].grantsRecipes.filter((id) =>
              Object.hasOwn(loaded.dataset.recipes, id),
            ),
          ])
        : draft.recipeIds;
    onChange({ completed: next, recipeIds });
  }
  if (choices.length === 0 && completed === null) return null;
  const wanted = filter.trim().toLowerCase();
  return (
    <div className="unlocks">
      <label>
        <input
          type="checkbox"
          checked={completed !== null}
          onChange={(event) => onChange({ completed: event.target.checked ? new Set() : null })}
        />{' '}
        Use only what I have unlocked
      </label>
      {completed && choices.length > 0 && (
        <>
          {tiers.length > 0 && (
            <label>
              Mark all milestones up to
              <select
                value=""
                onChange={(event) =>
                  onChange({ completed: completeThroughTier(choices, completed, Number(event.target.value)) })
                }
              >
                <option value="" disabled>
                  Choose a tier
                </option>
                {tiers.map((tier) => (
                  <option key={tier} value={tier}>
                    Tier {tier}
                  </option>
                ))}
              </select>
            </label>
          )}
          <input
            type="search"
            aria-label="Find an unlock"
            placeholder="Find an unlock"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
          {wide ? (
            <WideUnlocks
              choices={choices}
              completed={completed}
              wanted={wanted}
              label={label}
              contents={contents}
              toggle={toggle}
              setTier={(ids, on) => {
                const next = new Set(completed);
                for (const id of ids)
                  if (on) next.add(id);
                  else next.delete(id);
                onChange({ completed: next });
              }}
            />
          ) : (
            <div className="recipes" role="group" aria-label="Unlocked in the game" tabIndex={0}>
              {groups.map(({ title, includes }) => {
                const rows = choices
                  .filter(includes)
                  .map((choice) => ({ choice, name: label(choice.id) }))
                  .filter(({ name }) => name.toLowerCase().includes(wanted))
                  .sort((a, b) => (a.choice.tier ?? 0) - (b.choice.tier ?? 0) || a.name.localeCompare(b.name));
                return (
                  rows.length > 0 && (
                    <section key={title} className="recipes-group">
                      <h4>{title}</h4>
                      {rows.map(({ choice, name }) => (
                        <label key={choice.id}>
                          <input
                            type="checkbox"
                            checked={completed.has(choice.id)}
                            onChange={(event) => toggle(choice, event.target.checked)}
                          />
                          <span>
                            {name}
                            {choice.kind === 'milestone' && choice.tier !== null && <small> Tier {choice.tier}</small>}
                          </span>
                        </label>
                      ))}
                    </section>
                  )
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

type Contents = ReturnType<typeof unlockContents>;
const capabilityNames: Record<string, string> = { overclock: 'Overclocking', amplification: 'Somersloops' };

function gives(contents: Contents, id: string, label: (id: string) => string) {
  const found = contents.get(id);
  if (!found) return '';
  const names = [
    ...found.capabilities.map((name) => capabilityNames[name] ?? name),
    ...found.buildings.map(label),
    ...found.recipes.map(label),
  ];
  const unique = [...new Set(names)];
  return unique.length > 5 ? `${unique.slice(0, 5).join(', ')} and ${unique.length - 5} more` : unique.join(', ');
}

function WideUnlocks({
  choices,
  completed,
  wanted,
  label,
  contents,
  toggle,
  setTier,
}: {
  choices: readonly UnlockChoice[];
  completed: ReadonlySet<string>;
  wanted: string;
  label: (id: string) => string;
  contents: Contents;
  toggle: (choice: UnlockChoice, on: boolean) => void;
  setTier: (ids: readonly string[], on: boolean) => void;
}) {
  const milestone = ({ kind }: UnlockChoice) => kind === 'milestone' || kind === 'tutorial';
  const cards = [
    ...[...new Set(choices.filter(milestone).map(({ tier }) => tier ?? 0))]
      .sort((a, b) => a - b)
      .map((tier) => ({
        title: tier === 0 ? 'HUB upgrades' : `Tier ${tier}`,
        rows: choices.filter((choice) => milestone(choice) && (choice.tier ?? 0) === tier),
      })),
    ...groups.slice(1).map(({ title, includes }) => ({ title, rows: choices.filter(includes) })),
  ];
  return (
    <div className="unlock-grid">
      {cards.map(({ title, rows }) => {
        const shown = rows
          .map((choice) => ({ choice, name: label(choice.id), detail: gives(contents, choice.id, label) }))
          .filter(({ name, detail }) => `${name} ${detail}`.toLowerCase().includes(wanted))
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        if (shown.length === 0) return null;
        const done = rows.filter(({ id }) => completed.has(id)).length;
        return (
          <section key={title} className="unlock-card" aria-label={title}>
            <header>
              <h4>{title}</h4>
              <span>
                {done} of {rows.length}
              </span>
              <button
                type="button"
                className="quiet"
                onClick={() =>
                  setTier(
                    rows.map(({ id }) => id),
                    done < rows.length,
                  )
                }
              >
                {done < rows.length ? `Mark all of ${title}` : `Clear ${title}`}
              </button>
            </header>
            {shown.map(({ choice, name, detail }) => (
              <label key={choice.id}>
                <input
                  type="checkbox"
                  checked={completed.has(choice.id)}
                  onChange={(event) => toggle(choice, event.target.checked)}
                />
                <span>
                  {name}
                  {detail && <small>{detail}</small>}
                </span>
              </label>
            ))}
          </section>
        );
      })}
    </div>
  );
}
