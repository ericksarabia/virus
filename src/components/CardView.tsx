import type { Card } from '../engine';
import { COLOR_INFO, cardColor, cardIcon, cardText, cardTitle } from '../client/theme';

interface Props {
  card: Card;
  selected?: boolean;
  dimmed?: boolean;
  /** This card is the one being dragged (its ghost follows the pointer). */
  dragging?: boolean;
  draggable?: boolean;
  onClick?: () => void;
  onPointerDown?: (e: React.PointerEvent<HTMLElement>) => void;
  onClickCapture?: (e: React.MouseEvent) => void;
}

/** A physical-looking card: paper frame, colored face, big icon, title and rules text. */
export default function CardView({ card, selected, dimmed, dragging, draggable, onClick, onPointerDown, onClickCapture }: Props) {
  const color = cardColor(card);
  const style = color ? ({ '--c': COLOR_INFO[color].hex } as React.CSSProperties) : undefined;
  const cls = [
    'card',
    `kind-${card.kind}`,
    color === 'wild' ? 'wild' : '',
    color ? 'colored' : 'special',
    selected ? 'selected' : '',
    dimmed ? 'dimmed' : '',
    dragging ? 'dragging' : '',
    draggable ? 'can-drag' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const icon = cardIcon(card);
  return (
    <button
      type="button"
      className={cls}
      style={style}
      onClick={onClick}
      onPointerDown={onPointerDown}
      onClickCapture={onClickCapture}
      title={cardText(card)}
    >
      <span className="card-face">
        <span className="card-corner" aria-hidden>
          {icon}
        </span>
        <span className="card-art" aria-hidden>
          <span className="card-icon">{icon}</span>
        </span>
        <span className="card-title">{cardTitle(card)}</span>
        <span className="card-text">{cardText(card)}</span>
      </span>
    </button>
  );
}
