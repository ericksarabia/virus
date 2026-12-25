import { useEffect, useState, type FormEvent } from 'react';
import { MAX_NAME_LENGTH, ROOM_CODE_LENGTH, ROOM_CODE_RE } from '../protocol';
import { getSavedName, saveName } from '../client/useRoom';
import { GAME_ICON, GAME_NAME } from '../client/theme';

export default function Home() {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => setName(getSavedName()), []);

  const requireName = () => {
    if (!name.trim()) {
      setError('Escribe tu nombre primero.');
      return false;
    }
    saveName(name);
    return true;
  };

  const create = async () => {
    if (!requireName()) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/rooms', { method: 'POST' });
      const body = (await res.json()) as { code?: string; error?: string };
      if (!res.ok || !body.code) throw new Error(body.error ?? 'No se pudo crear la sala.');
      location.href = `/sala?c=${body.code}`;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la sala.');
      setBusy(false);
    }
  };

  const join = (e: FormEvent) => {
    e.preventDefault();
    if (!requireName()) return;
    const c = code.trim().toUpperCase();
    if (!ROOM_CODE_RE.test(c)) return setError(`El código tiene ${ROOM_CODE_LENGTH} caracteres.`);
    location.href = `/sala?c=${c}`;
  };

  return (
    <main className="home">
      <h1 className="logo">
        <span aria-hidden>{GAME_ICON}</span> {GAME_NAME}
      </h1>
      <p className="tagline">Arma tu computadora con 4 componentes sanos antes que nadie. De 2 a 4 jugadores.</p>

      <div className="panel home-panel">
        <label className="field">
          <span>Tu nombre</span>
          <input value={name} maxLength={MAX_NAME_LENGTH} onChange={(e) => setName(e.target.value)} placeholder="Ana" autoFocus />
        </label>

        <button className="btn primary big" onClick={create} disabled={busy}>
          {busy ? 'Creando…' : 'Crear sala'}
        </button>

        <div className="divider">o únete con un código</div>

        <form className="join" onSubmit={join}>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            maxLength={ROOM_CODE_LENGTH}
            placeholder="ABCDE"
            className="code-input"
            autoCapitalize="characters"
          />
          <button className="btn" type="submit">
            Unirme
          </button>
        </form>

        {error && <p className="error-text">{error}</p>}
      </div>

      <details className="panel rules">
        <summary>¿Cómo se juega?</summary>
        <ul>
          <li>En tu turno juegas <b>una carta</b> o descartas de 1 a 3. Luego robas hasta tener 3.</li>
          <li>Instala componentes en tu computadora. No puedes repetir tipo. El <b>Chip comodín</b> vale por cualquiera.</li>
          <li><b>Virus 👾</b> infectan componentes rivales del mismo color. Un segundo virus los destruye.</li>
          <li><b>Antivirus 🛡️</b> eliminan un virus o protegen el componente. Con dos queda <b>encriptado</b> para siempre.</li>
          <li>Las cartas especiales roban, intercambian y causan caos.</li>
          <li>Gana quien tenga <b>4 componentes distintos sin virus</b>.</li>
        </ul>
      </details>
    </main>
  );
}
