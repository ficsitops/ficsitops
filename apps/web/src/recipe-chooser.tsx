import { MachineIcon } from './icons';
import { machineKey } from './machines';
import { ArrowRight, X } from 'lucide-react';
import { useDeferredValue, useId, useMemo, useState } from 'react';
import { amount, withArticle } from './format';
import { useShowMore } from './show-more';
import { findRecipes, type RecipeGroup, type RecipeLine } from './recipe-groups';

const NAMED = 12;
type Show = 'all' | 'on' | 'used';

export function RecipeChooser({
  groups,
  chosen,
  standard,
  used,
  label,
  unitOf,
  onChange,
}: {
  groups: readonly RecipeGroup[];
  chosen: ReadonlySet<string>;
  standard: ReadonlySet<string>;
  used?: ReadonlySet<string>;
  label: (id: string) => string;
  unitOf: (itemId: string) => string;
  onChange: (recipeIds: Set<string>) => void;
}) {
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query);
  const [show, setShow] = useState<Show>('all');
  const found = useMemo(() => findRecipes(groups, deferred, label), [groups, deferred, label]);
  const shown =
    show === 'all'
      ? found
      : found
          .map((group) => ({
            ...group,
            recipes: group.recipes.filter(({ id }) => (show === 'on' ? chosen.has(id) : used?.has(id))),
          }))
          .filter(({ recipes }) => recipes.length > 0);
  const all = useMemo(() => groups.flatMap(({ recipes }) => recipes), [groups]);
  const alternatesOn = all.filter(({ id, alternate }) => alternate && chosen.has(id));
  const unused = used ? alternatesOn.filter(({ id }) => !used.has(id)) : [];
  const named = alternatesOn.length > NAMED && used ? alternatesOn.filter(({ id }) => used.has(id)) : alternatesOn;
  const { shown: chips, more: moreChips } = useShowMore(named, NAMED);
  const id = useId();
  const set = (recipeIds: Iterable<string>, on: boolean) => {
    const next = new Set(chosen);
    for (const recipeId of recipeIds) {
      if (on) next.add(recipeId);
      else next.delete(recipeId);
    }
    onChange(next);
  };
  const line = (lines: RecipeLine[]) =>
    lines.map(({ itemId, perMinute }, index) => (
      <span key={itemId}>
        {index > 0 && ' + '}
        <b>{amount(perMinute)}</b> {label(itemId)}
        <small>{unitOf(itemId)}</small>
      </span>
    ));

  return (
    <div className="recipe-chooser">
      <div className="chosen" aria-label="Alternates on" role="group">
        {alternatesOn.length === 0 ? (
          <p className="card-note">No alternates on. Switch on the ones you have from Hard Drives.</p>
        ) : (
          chips.map((recipe) => (
            <span key={recipe.id} className="chip">
              {recipe.label.replace(/^Alternate: /, '')}
              <button type="button" aria-label={`Switch off ${recipe.label}`} onClick={() => set([recipe.id], false)}>
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          ))
        )}
        {moreChips('')}
      </div>
      {used && unused.length > 0 && (
        <p className="card-note recipe-trim">
          {named.length < alternatesOn.length ? `The plan uses the ${named.length} above. ` : ''}
          {unused.length} {unused.length === 1 ? 'alternate is' : 'alternates are'} on but not used: the plan found
          nothing better from {unused.length === 1 ? 'it' : 'them'}.{' '}
          <button
            type="button"
            className="link"
            onClick={() =>
              set(
                unused.map(({ id }) => id),
                false,
              )
            }
          >
            Switch off the {unused.length} unused
          </button>
        </p>
      )}
      <div className="step-actions">
        <button
          type="button"
          className="quiet"
          onClick={() =>
            set(
              all.filter(({ alternate }) => alternate).map(({ id }) => id),
              true,
            )
          }
        >
          Every alternate on
        </button>
        <button type="button" className="quiet" onClick={() => onChange(new Set(standard))}>
          Standard only
        </button>
      </div>
      <div className="recipe-find">
        <input
          type="search"
          aria-label="Find a recipe"
          placeholder="Find a recipe or item"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="segmented" role="group" aria-label="Show recipes">
          <button type="button" aria-pressed={show === 'all'} onClick={() => setShow('all')}>
            All
          </button>
          <button type="button" aria-pressed={show === 'on'} onClick={() => setShow('on')}>
            On
          </button>
          {used && (
            <button type="button" aria-pressed={show === 'used'} onClick={() => setShow('used')}>
              In this plan
            </button>
          )}
        </div>
      </div>
      <div className="recipes" role="group" aria-label="Recipes the plan may use" tabIndex={0}>
        {shown.length === 0 && (
          <p className="card-note">
            {deferred.trim() ? `No recipe uses or makes “${deferred.trim()}”.` : 'No recipes to show.'}
          </p>
        )}
        {shown.map((group) => {
          const on = group.recipes.filter(({ id }) => chosen.has(id)).length;
          return (
            <section key={group.itemId} className="recipe-group" aria-labelledby={`${id}-${group.itemId}`}>
              <h4 id={`${id}-${group.itemId}`}>
                {group.label}{' '}
                <small>
                  {on} of {group.recipes.length} on
                </small>
              </h4>
              {group.recipes.map((recipe) => (
                <label key={recipe.id} className="recipe-option" data-on={chosen.has(recipe.id)}>
                  <input
                    type="checkbox"
                    checked={chosen.has(recipe.id)}
                    aria-labelledby={`${id}-${recipe.id}-name`}
                    aria-describedby={`${id}-${recipe.id}`}
                    onChange={(event) => set([recipe.id], event.target.checked)}
                  />
                  <span className="recipe-name" id={`${id}-${recipe.id}-name`}>
                    <span
                      className="recipe-machine"
                      data-machine={machineKey(recipe.buildingId)}
                      title={label(recipe.buildingId)}
                      aria-hidden="true"
                    >
                      <MachineIcon buildingId={recipe.buildingId} size={13} />
                    </span>
                    {recipe.label}
                    {recipe.alternate && !recipe.label.startsWith('Alternate') && <small> Alternate</small>}
                    {used?.has(recipe.id) && <small className="recipe-used"> In plan</small>}
                  </span>
                  <span className="recipe-io" id={`${id}-${recipe.id}`}>
                    {line(recipe.inputs)}
                    {recipe.inputs.length > 0 && <ArrowRight size={12} aria-label="makes" />}
                    {line(recipe.outputs)}
                    <span className="visually-hidden">, in {withArticle(label(recipe.buildingId))}</span>
                  </span>
                </label>
              ))}
            </section>
          );
        })}
      </div>
      <p className="card-note">{chosen.size} recipes on.</p>
    </div>
  );
}
