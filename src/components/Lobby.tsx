import { useState } from 'react';
import { MAX_PLAYERS, MIN_PLAYERS } from '../engine';
import type { ClientMessage, RoomView } from '../protocol';

export default function Lobby({ room, send }: { room: RoomView; send: (msg: ClientMessage) => void }) {
  const [copied, setCopied] = useState(false);
  const isHost = room.hostId === room.you;
  const count = room.members.length;
  const link = `${location.origin}/sala?c=${room.code}`;

  const share = async () => {
    if (navigator.share) {
      await navigator.share({ title: 'Únete a mi partida', url: link }).catch(() => {});
      return;
    }
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <main className="centered">
      <div className="panel lobby">
        <h2>Sala de espera</h2>
        <p className="muted">Comparte el enlace o el código con tus amigos.</p>
        <div className="share">
          <code className="big-code">{room.code}</code>
          <button className="btn" onClick={share}>
            {copied ? '¡Copiado!' : 'Compartir enlace'}
          </button>
        </div>

        <ul className="members">
          {room.members.map((m) => (
            <li key={m.id}>
              <span className={`dot ${m.connected ? 'on' : 'off'}`} />
              {m.name}
              {m.id === room.you && <small> (tú)</small>}
              {m.id === room.hostId && <span className="tag">Anfitrión</span>}
            </li>
          ))}
          {Array.from({ length: MAX_PLAYERS - count }, (_, i) => (
            <li key={`empty${i}`} className="muted">
              Lugar libre
            </li>
          ))}
        </ul>

        {isHost ? (
          <button className="btn primary big" disabled={count < MIN_PLAYERS} onClick={() => send({ type: 'start' })}>
            {count < MIN_PLAYERS ? `Esperando jugadores (${count}/${MIN_PLAYERS})` : `Empezar partida (${count} jugadores)`}
          </button>
        ) : (
          <p className="muted">Esperando a que el anfitrión empiece…</p>
        )}
      </div>
    </main>
  );
}
