import { useEffect, useState, type FormEvent } from 'react';
import { MAX_NAME_LENGTH, ROOM_CODE_RE } from '../protocol';
import { getSavedName, saveName, useRoom } from '../client/useRoom';
import { GAME_ICON, GAME_NAME } from '../client/theme';
import Game from './Game';
import Lobby from './Lobby';

export default function RoomApp() {
  const code = (new URLSearchParams(location.search).get('c') ?? '').toUpperCase();
  const [name, setName] = useState(getSavedName());

  if (!ROOM_CODE_RE.test(code)) {
    return (
      <Centered>
        <p>Ese enlace de sala no es válido.</p>
        <a className="btn" href="/">
          Volver al inicio
        </a>
      </Centered>
    );
  }
  if (!name) return <NamePrompt onDone={setName} />;
  return <Connected code={code} name={name} />;
}

function Connected({ code, name }: { code: string; name: string }) {
  const { room, status, error, fatal, send } = useRoom(code, name);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!error) return;
    setToast(error.message);
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [error]);

  if (fatal) {
    return (
      <Centered>
        <p>{fatal}</p>
        <a className="btn" href="/">
          Volver al inicio
        </a>
      </Centered>
    );
  }

  return (
    <div className="room">
      <header className="topbar">
        <a href="/" className="logo small">
          {GAME_ICON} {GAME_NAME}
        </a>
        <span className="room-code">
          Sala <b>{code}</b>
        </span>
        {status !== 'open' && <span className="conn">{status === 'connecting' ? 'Conectando…' : 'Reconectando…'}</span>}
        {/* Game screens put their own buttons here. */}
        <div id="topbar-actions" className="topbar-actions" />
      </header>

      {!room ? (
        <Centered>
          <p className="muted">Entrando a la sala…</p>
        </Centered>
      ) : room.phase === 'lobby' ? (
        <Lobby room={room} send={send} />
      ) : (
        <Game room={room} send={send} />
      )}

      {toast && (
        <div className="toast" role="alert">
          {toast}
        </div>
      )}
    </div>
  );
}

function NamePrompt({ onDone }: { onDone: (name: string) => void }) {
  const [value, setValue] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    saveName(value);
    onDone(value.trim());
  };
  return (
    <Centered>
      <form className="panel home-panel" onSubmit={submit}>
        <label className="field">
          <span>¿Cómo te llamas?</span>
          <input value={value} maxLength={MAX_NAME_LENGTH} onChange={(e) => setValue(e.target.value)} autoFocus />
        </label>
        <button className="btn primary big" type="submit">
          Entrar a la sala
        </button>
      </form>
    </Centered>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <main className="centered">{children}</main>;
}
