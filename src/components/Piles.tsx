import CardBack from './CardBack';

interface DeckProps {
  count: number;
  canDraw: boolean;
  onDraw: () => void;
  bind: Pick<React.HTMLAttributes<HTMLElement>, 'onPointerDown' | 'onClickCapture'>;
}

export function Deck({ count, canDraw, onDraw, bind }: DeckProps) {
  const layers = count === 0 ? 0 : Math.min(5, Math.ceil(count / 10));
  return (
    <div
      className={`pile deck${canDraw ? ' can-draw' : ''}`}
      data-deck
      role={canDraw ? 'button' : undefined}
      aria-label={canDraw ? 'Tomar una carta del mazo' : `Mazo: ${count} cartas`}
      onClick={canDraw ? onDraw : undefined}
      {...(canDraw ? bind : {})}
    >
      <div className="pile-stack">
        {count === 0 && <div className="pile-empty" />}
        {Array.from({ length: layers }, (_, i) => (
          <div key={i} className="pile-layer" style={{ transform: `translate(${-i * 1.5}px, ${-i * 2}px)` }}>
            <CardBack />
          </div>
        ))}
      </div>
      <span className="pile-count">{count}</span>
      <span className="pile-label">{canDraw ? 'Toma una carta' : 'Mazo'}</span>
    </div>
  );
}

// Fixed "random" angles so the pile looks tossed but does not jitter between renders.
const TOSS = [
  [-9, -4, 3],
  [6, 5, -2],
  [-3, -2, -5],
  [11, 3, 4],
  [-14, -6, 1],
  [2, 6, -4],
];

interface DiscardProps {
  count: number;
  /** A card is being dragged: show the pile as a drop zone. */
  ready: boolean;
  hover: boolean;
  onClick?: () => void;
}

export function DiscardPile({ count, ready, hover, onClick }: DiscardProps) {
  const layers = Math.min(TOSS.length, count);
  return (
    <div
      className={`pile discard${ready ? ' drop-ready' : ''}${hover ? ' drop-hover' : ''}`}
      data-discard-pile
      data-drop-discard
      onClick={onClick}
      role={onClick ? 'button' : undefined}
    >
      <div className="pile-stack">
        <div className="pile-empty" />
        {Array.from({ length: layers }, (_, i) => {
          const [rot, x, y] = TOSS[(count - layers + i) % TOSS.length];
          return (
            <div key={i} className="pile-layer" style={{ transform: `translate(${x}px, ${y}px) rotate(${rot}deg)` }}>
              <CardBack />
            </div>
          );
        })}
      </div>
      <span className="pile-count">{count}</span>
      <span className="pile-label">{ready ? 'Suelta para descartar' : 'Descarte'}</span>
    </div>
  );
}
