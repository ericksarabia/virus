import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMessage, RoomView, ServerMessage } from '../protocol';

const TOKEN_KEY = 'malware:token';
const NAME_KEY = 'malware:name';

/** One random token per browser identifies the player's seat, so reloads and dropped connections rejoin it. */
export function getToken(): string {
  let token = localStorage.getItem(TOKEN_KEY);
  if (!token) {
    token = crypto.randomUUID().replaceAll('-', '');
    localStorage.setItem(TOKEN_KEY, token);
  }
  return token;
}

export const getSavedName = () => localStorage.getItem(NAME_KEY) ?? '';
export const saveName = (name: string) => localStorage.setItem(NAME_KEY, name.trim());

export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

/** Close codes the server uses for errors that retrying will not fix. */
const FATAL_CODES = new Set([4003, 4004]);

export function useRoom(code: string, name: string) {
  const [room, setRoom] = useState<RoomView | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [error, setError] = useState<{ message: string; at: number } | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let attempt = 0;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastError = '';

    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${location.host}/api/rooms/${code}/ws`);
      wsRef.current = ws;
      ws.onopen = () => {
        attempt = 0;
        setStatus('open');
        ws.send(JSON.stringify({ type: 'hello', token: getToken(), name } satisfies ClientMessage));
      };
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data) as ServerMessage;
        if (msg.type === 'room') setRoom(msg.room);
        else {
          lastError = msg.message;
          setError({ message: msg.message, at: Date.now() });
        }
      };
      ws.onclose = (e) => {
        if (stopped) return;
        if (FATAL_CODES.has(e.code)) {
          setFatal(lastError || 'No se pudo entrar a la sala.');
          setStatus('closed');
          return;
        }
        setStatus('reconnecting');
        timer = setTimeout(connect, Math.min(1000 * 2 ** attempt++, 10_000));
      };
    };

    connect();
    // Phones drop sockets in the background; reconnect as soon as the tab is visible again.
    const onVisible = () => {
      if (document.visibilityState === 'visible' && wsRef.current?.readyState === WebSocket.CLOSED && !stopped) {
        clearTimeout(timer);
        attempt = 0;
        connect();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      wsRef.current?.close();
    };
  }, [code, name]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
    else setError({ message: 'Sin conexión, reintentando…', at: Date.now() });
  }, []);

  return { room, status, error, fatal, send };
}
