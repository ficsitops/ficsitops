import { GameImage } from './game-image';
import type { Choice } from './item-picker';
import { popularItemIds } from './popular-items';

const SHOWN = 18;
const elevatorPart = /^Desc_SpaceElevatorPart_(\d+)_C$/;
const partNumber = ({ id }: Choice) => Number(elevatorPart.exec(id)?.[1]);

export function ProductGrid({ made, onPick }: { made: readonly Choice[]; onPick: (itemId: string) => void }) {
  const byId = new Map(made.map((choice) => [choice.id, choice]));
  const common = popularItemIds.flatMap((id) => (elevatorPart.test(id) ? [] : (byId.get(id) ?? [])));
  const parts = made.filter(({ id }) => elevatorPart.test(id)).sort((a, b) => partNumber(a) - partNumber(b));
  const groups = [
    { title: 'Common parts', items: common.length ? common : made.slice(0, SHOWN) },
    { title: 'Space Elevator parts', items: parts },
  ];
  return groups
    .filter(({ items }) => items.length > 0)
    .map(({ title, items }) => (
      <section key={title} className="product-group" aria-label={title}>
        <h3>{title}</h3>
        <ul>
          {items.map(({ id, label }) => (
            <li key={id}>
              <button onClick={() => onPick(id)}>
                <GameImage id={id} size={48} />
                {label}
              </button>
            </li>
          ))}
        </ul>
      </section>
    ));
}
