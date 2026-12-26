import type { Card } from '../engine';
import CardView from './CardView';

interface Props {
  cards: Card[];
  isSelected: (id: string) => boolean;
  isDimmed: (id: string) => boolean;
  draggingId: string | null;
  /** Cards still flying in from the deck. */
  hidden: Set<string>;
  draggable: boolean;
  /** Picking cards to throw away: chosen cards are marked instead of lifted high. */
  discarding?: boolean;
  onCard: (id: string) => void;
  bind: (id: string) => Pick<React.ComponentProps<typeof CardView>, 'onPointerDown' | 'onClickCapture'>;
}

/** Your cards held in a fan, like in real life. */
export default function Hand({ cards, isSelected, isDimmed, draggingId, hidden, draggable, discarding, onCard, bind }: Props) {
  const mid = (cards.length - 1) / 2;
  return (
    <div className={`hand${discarding ? ' discarding' : ''}`} data-drop-hand>
      {cards.map((c, i) => {
        const off = i - mid;
        return (
          <div
            key={c.id}
            className="fan-item"
            data-hand-card={c.id}
            style={{
              transform: `rotate(${off * 7}deg) translateY(${Math.abs(off) * 12}px)`,
              zIndex: i + 1,
              visibility: hidden.has(c.id) ? 'hidden' : undefined,
            }}
          >
            <CardView
              card={c}
              selected={isSelected(c.id)}
              dimmed={isDimmed(c.id)}
              dragging={c.id === draggingId}
              draggable={draggable}
              onClick={() => onCard(c.id)}
              {...bind(c.id)}
            />
          </div>
        );
      })}
      {cards.length === 0 && <p className="empty">Sin cartas en la mano</p>}
    </div>
  );
}
