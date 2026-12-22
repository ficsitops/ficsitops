import { ChevronDown, FilePlus2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { planFileSchema, type PlanFile } from './saved-plan';
import { listPlans, removePlan } from './store';

type Entry = { id: string; title: string; note: string; file: PlanFile | null };

export function planTitle(
  name: string | undefined,
  targets: readonly { itemId: string }[],
  label: (id: string) => string,
) {
  const items = targets.filter(({ itemId }) => itemId).map(({ itemId }) => label(itemId));
  if (name?.trim()) return name;
  return !items.length
    ? 'Untitled plan'
    : items.length > 2
      ? `${items[0]} and ${items.length - 1} more`
      : items.join(' and ');
}

export function PlansMenu({
  planId,
  name,
  title,
  gameVersion,
  label,
  onRename,
  onOpen,
  onNew,
  onDelete,
}: {
  planId: string;
  name: string;
  title: string;
  gameVersion: string;
  label: (id: string) => string;
  onRename: (name: string) => void;
  onOpen: (id: string, file: PlanFile) => void;
  onNew: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<readonly Entry[] | null>([]);
  const refresh = () =>
    listPlans().then(
      (plans) =>
        setEntries(
          plans
            .filter(({ id }) => id !== planId)
            .map(({ id, plan, savedAt }) => {
              const file = planFileSchema.safeParse(plan).data ?? null;
              const date = new Date(savedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
              return {
                id,
                file,
                title: file ? planTitle(file.name, file.targets, label) : 'Plan from a newer version of the app',
                note: file && file.gameVersion !== gameVersion ? `${date}, game ${file.gameVersion}` : date,
              };
            }),
        ),
      () => setEntries(null),
    );
  const close = (action: () => void) => {
    setOpen(false);
    action();
  };
  async function remove(id: string, text: string) {
    if (!confirm(`Delete “${text}”? This cannot be undone.`)) return;
    await removePlan(id).catch(() => undefined);
    await refresh();
  }
  return (
    <details
      className="plans"
      open={open}
      onToggle={({ currentTarget }) => {
        if (currentTarget.open && !open) void refresh();
        setOpen(currentTarget.open);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setOpen(false);
      }}
    >
      <summary aria-label={`Plans. Open now: ${title}`}>
        <span>{title}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </summary>
      <div className="plans-panel">
        <label>
          Plan name
          <input
            type="text"
            maxLength={100}
            value={name}
            placeholder={title}
            onChange={(event) => onRename(event.target.value)}
          />
        </label>
        <div className="plan-actions">
          <button className="quiet" onClick={() => close(onNew)}>
            <FilePlus2 size={14} aria-hidden="true" />
            New plan
          </button>
          <button
            className="quiet"
            onClick={() => {
              if (confirm(`Delete “${title}”? This cannot be undone.`)) close(onDelete);
            }}
          >
            <Trash2 size={14} aria-hidden="true" />
            Delete this plan
          </button>
        </div>
        <h2>Other plans</h2>
        {entries === null ? (
          <p>Saved plans could not be read.</p>
        ) : entries.length === 0 ? (
          <p>None yet. Every plan you make is kept here.</p>
        ) : (
          <ul>
            {entries.map(({ id, title: text, note, file }) => (
              <li key={id}>
                <button className="plan-entry" disabled={!file} onClick={() => close(() => onOpen(id, file!))}>
                  {text}
                  <small>{note}</small>
                </button>
                <button className="quiet" aria-label={`Delete ${text}`} onClick={() => void remove(id, text)}>
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
