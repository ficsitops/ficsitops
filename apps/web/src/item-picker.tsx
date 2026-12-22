import { useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { ItemIcon } from './icons';
import { matchScore } from './item-match';

type Form = Parameters<typeof ItemIcon>[0]['form'];
export type Choice = { id: string; label: string };
export type Describe = (id: string) => { form: Form; group: string };

const RECENT_KEY = 'ficsitops.recent';
const RECENT_MAX = 6;

function recentIds(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}
function remember(id: string) {
  try {
    localStorage.setItem(
      RECENT_KEY,
      JSON.stringify([id, ...recentIds().filter((other) => other !== id)].slice(0, RECENT_MAX)),
    );
  } catch {
    // Without storage there is simply no recent list.
  }
}

function marked(label: string, query: string): ReactNode {
  const typed = query.trim();
  const at = typed ? label.toLowerCase().indexOf(typed.toLowerCase()) : -1;
  if (at < 0) return label;
  return (
    <>
      {label.slice(0, at)}
      <mark>{label.slice(at, at + typed.length)}</mark>
      {label.slice(at + typed.length)}
    </>
  );
}

export function ItemPicker({
  label,
  value,
  choices,
  describe,
  placeholder = 'Choose an item',
  onChange,
}: {
  label: string;
  value: string;
  choices: readonly Choice[];
  describe?: Describe;
  placeholder?: string;
  onChange: (id: string) => void;
}) {
  const id = useId();
  const anchor = `--pick-${id.replace(/[^a-zA-Z0-9]/g, '')}`;
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const chosen = choices.find((choice) => choice.id === value);
  const open = query !== null;

  const sections = useMemo(() => {
    if (!open) return [];
    if (query.trim()) {
      const ranked = choices
        .flatMap((choice) => {
          const score = matchScore(choice.label, query);
          return score === null ? [] : [{ choice, score }];
        })
        .sort(
          (a, b) =>
            a.score - b.score ||
            a.choice.label.length - b.choice.label.length ||
            a.choice.label.localeCompare(b.choice.label),
        );
      return [
        {
          title: ranked.length ? `${ranked.length} ${ranked.length === 1 ? 'match' : 'matches'}` : 'No matches',
          items: ranked.map(({ choice }) => choice),
        },
      ];
    }
    const byId = new Map(choices.map((choice) => [choice.id, choice]));
    const recent = recentIds()
      .map((recentId) => byId.get(recentId))
      .filter((choice) => choice !== undefined);
    const groups = new Map<string, Choice[]>();
    for (const choice of choices) {
      const group = describe?.(choice.id).group ?? 'Items';
      groups.set(group, [...(groups.get(group) ?? []), choice]);
    }
    return [
      ...(recent.length ? [{ title: 'Recent', items: recent }] : []),
      ...[...groups].map(([title, items]) => ({ title, items })),
    ];
  }, [open, query, choices, describe]);
  const flat = sections.flatMap(({ items }) => items);
  const optionId = (index: number) => `${id}-option-${index}`;

  function show() {
    if (open) return;
    setQuery('');
    setActive(
      Math.max(
        0,
        choices.findIndex((choice) => choice.id === value),
      ),
    );
    list.current?.showPopover?.();
  }
  function close() {
    setQuery(null);
    try {
      list.current?.hidePopover?.();
    } catch {
      // Already closed.
    }
  }
  function pick(choice: Choice | undefined) {
    if (!choice) return;
    remember(choice.id);
    onChange(choice.id);
    close();
  }
  function move(to: number) {
    const next = Math.max(0, Math.min(flat.length - 1, to));
    setActive(next);
    list.current?.querySelector(`#${CSS.escape(optionId(next))}`)?.scrollIntoView({ block: 'nearest' });
  }

  let index = -1;
  return (
    <div className="picker" data-open={open || undefined} style={{ anchorName: anchor } as CSSProperties}>
      <span className="picker-icon" aria-hidden="true">
        {open ? (
          <Search size={15} />
        ) : chosen && describe ? (
          <ItemIcon form={describe(chosen.id).form} size={15} />
        ) : (
          <Search size={15} />
        )}
      </span>
      <input
        ref={field}
        id={`${id}-field`}
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && flat.length ? optionId(active) : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={chosen?.label ?? placeholder}
        value={open ? query : (chosen?.label ?? '')}
        onFocus={show}
        onClick={show}
        onBlur={close}
        onChange={(event) => {
          if (!open) list.current?.showPopover?.();
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) return show();
            move(active + (event.key === 'ArrowDown' ? 1 : -1));
          } else if (event.key === 'PageDown' || event.key === 'PageUp') {
            event.preventDefault();
            move(active + (event.key === 'PageDown' ? 8 : -8));
          } else if (event.key === 'Home' && open) {
            event.preventDefault();
            move(0);
          } else if (event.key === 'End' && open) {
            event.preventDefault();
            move(flat.length - 1);
          } else if (event.key === 'Enter' && open) {
            event.preventDefault();
            pick(flat[active]);
          } else if (event.key === 'Escape' && open) {
            event.preventDefault();
            close();
          }
        }}
      />
      <ChevronDown className="picker-chevron" size={15} aria-hidden="true" />
      <div
        ref={list}
        id={`${id}-list`}
        role="listbox"
        aria-label={label}
        popover="manual"
        className="picker-list"
        style={{ positionAnchor: anchor } as CSSProperties}
        onMouseDown={(event) => event.preventDefault()}
      >
        {sections.map(({ title, items }) => (
          <div key={title} role="group" aria-label={title} className="picker-group">
            <div className="picker-title" aria-hidden="true">
              {title}
            </div>
            {items.map((choice) => {
              index += 1;
              const at = index;
              const kind = describe?.(choice.id);
              return (
                <div
                  key={`${title}-${choice.id}`}
                  id={optionId(at)}
                  role="option"
                  aria-selected={at === active}
                  data-chosen={choice.id === value || undefined}
                  className="picker-option"
                  onClick={() => pick(choice)}
                  onMouseMove={() => at !== active && setActive(at)}
                >
                  {kind && (
                    <span className="picker-option-icon" data-form={kind.form}>
                      <ItemIcon form={kind.form} size={14} />
                    </span>
                  )}
                  <span className="picker-name">{marked(choice.label, query ?? '')}</span>
                  {choice.id === value ? (
                    <Check size={14} aria-hidden="true" />
                  ) : (
                    kind &&
                    title !== kind.group && (
                      <span className="picker-kind" aria-hidden="true">
                        {kind.group}
                      </span>
                    )
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
