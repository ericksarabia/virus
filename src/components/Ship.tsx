import { slotStatus, type PublicPlayer, type Slot, type SlotRef } from '../engine';
import { COLOR_INFO, STATUS_LABEL } from '../client/theme';
import CardBack from './CardBack';

interface Props {
  player: PublicPlayer;
  name: string;
  connected: boolean;
  isYou: boolean;
  isTurn: boolean;
  isWinner: boolean;
  /** Opponents sit around the table with smaller cards. */
  compact?: boolean;
  /** Whether a slot can be clicked as a target of the selected card. */
  slotState: (ref: SlotRef) => 'target' | 'picked' | null;
  onSlot: (ref: SlotRef) => void;
  /** Whole-body targeting (mutiny card). */
  shipTarget: boolean;
  onShip: () => void;
  /** While dragging: the whole ship accepts the dragged card. */
  dropZone?: boolean;
  /** While dragging: the legal target currently under the pointer. */
  hoverSlotId?: string | null;
  hoverShip?: boolean;
  /** Components still flying onto the table. */
  hiddenSlots: Set<string>;
  /** Cards drawn by this opponent that are still flying to their hand. */
  backsInFlight?: number;
}

const STATUS_BADGE = { healthy: '', infected: '⚠️', protected: '🛡️', immune: '🔒' } as const;

export default function Ship(props: Props) {
  const { player, name, connected, isYou, isTurn, isWinner, compact, slotState, onSlot, shipTarget, onShip } = props;
  const cls = [
    'ship',
    isYou ? 'you' : 'rival',
    compact ? 'compact' : '',
    isTurn ? 'turn' : '',
    shipTarget || props.dropZone ? 'ship-target' : '',
    props.hoverShip ? 'drop-hover' : '',
    isWinner ? 'winner' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const backs = Math.max(0, player.handCount - (props.backsInFlight ?? 0));

  return (
    <section className={cls} onClick={shipTarget ? onShip : undefined} data-ship-id={player.id}>
      {!isYou && (
      <header className="seat-head">
        <span className={`dot ${connected ? 'on' : 'off'}`} title={connected ? 'Conectado' : 'Desconectado'} />
        <span className="seat-name">
          {name}
          {isYou && <small> (tú)</small>}
        </span>
        {isTurn && <span className="turn-badge">Turno</span>}
        {!isYou && (
          <div className="backs" data-hand-of={player.id} title={`${player.handCount} cartas en mano`}>
            {Array.from({ length: backs }, (_, i) => (
              <div key={i} className="back-mini" style={{ transform: `rotate(${(i - (backs - 1) / 2) * 12}deg)` }}>
                <CardBack />
              </div>
            ))}
          </div>
        )}
      </header>
      )}
      <div className="slots">
        {player.body.length === 0 && <p className="empty">{isYou ? 'Arrastra aquí tus componentes' : 'Sin componentes'}</p>}
        {player.body.map((slot) => {
          const ref = { playerId: player.id, slotId: slot.module.id };
          const state = slotState(ref);
          return (
            <SlotView
              key={slot.module.id}
              slot={slot}
              state={state}
              playerId={player.id}
              hover={props.hoverSlotId === slot.module.id}
              hidden={props.hiddenSlots.has(slot.module.id)}
              onClick={
                state
                  ? (e) => {
                      e.stopPropagation();
                      onSlot(ref);
                    }
                  : undefined
              }
            />
          );
        })}
      </div>
    </section>
  );
}

interface SlotProps {
  slot: Slot;
  state: 'target' | 'picked' | null;
  playerId: string;
  hover: boolean;
  hidden: boolean;
  onClick?: (e: React.MouseEvent) => void;
}

/** A component card on the table, with virus/antivirus cards tucked underneath. */
function SlotView({ slot, state, playerId, hover, hidden, onClick }: SlotProps) {
  const info = COLOR_INFO[slot.module.color];
  const status = slotStatus(slot);
  return (
    <div
      className={['slot-wrap', state ?? '', hover ? 'drop-hover' : ''].filter(Boolean).join(' ')}
      data-player-id={playerId}
      data-slot-id={slot.module.id}
      style={{ '--c': info.hex, visibility: hidden ? 'hidden' : undefined } as React.CSSProperties}
    >
      {slot.attachments.map((a, i) => (
        <span
          key={a.id}
          className={`tuck ${a.kind} ${a.color === 'wild' ? 'wild' : ''}`}
          style={{ '--c': COLOR_INFO[a.color].hex, '--i': i } as React.CSSProperties}
          aria-hidden
        >
          {a.kind === 'fault' ? '👾' : '🛡️'}
        </span>
      ))}
      <button
        type="button"
        className={`slot status-${status} ${slot.module.color === 'wild' ? 'wild' : ''}`}
        onClick={onClick}
        disabled={!onClick}
        title={`${info.module}: ${STATUS_LABEL[status]}`}
      >
        <span className="slot-face">
          <span className="slot-icon" aria-hidden>
            {info.icon}
          </span>
          <span className="slot-name">{info.module}</span>
        </span>
        <span className="slot-status">{STATUS_LABEL[status]}</span>
        {STATUS_BADGE[status] && <span className="slot-badge">{STATUS_BADGE[status]}</span>}
      </button>
    </div>
  );
}
