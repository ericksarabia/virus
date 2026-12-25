import { DurableObject } from 'cloudflare:workers';
import { MAX_PLAYERS, MIN_PLAYERS, applyAction, createGame, skipTurn, viewFor, type GameState, type Rng } from '../src/engine';
import {
  MAX_NAME_LENGTH,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  ROOM_CODE_RE,
  type ClientMessage,
  type RoomView,
  type ServerMessage,
} from '../src/protocol';

const MAX_MESSAGE_BYTES = 8_192;

const rng: Rng = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH));
  return Array.from(bytes, (b) => ROOM_CODE_ALPHABET[b % ROOM_CODE_ALPHABET.length]).join('');
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/rooms' && request.method === 'POST') {
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = randomCode();
        if (await env.ROOMS.getByName(code).open(code)) return json({ code });
      }
      return json({ error: 'No se pudo crear la sala.' }, 503);
    }

    const ws = url.pathname.match(/^\/api\/rooms\/([^/]+)\/ws$/);
    if (ws) {
      const code = ws[1].toUpperCase();
      if (!ROOM_CODE_RE.test(code)) return json({ error: 'Código inválido.' }, 400);
      if (request.headers.get('Upgrade') !== 'websocket') return json({ error: 'Se esperaba un WebSocket.' }, 426);
      return env.ROOMS.getByName(code).fetch(request);
    }

    return json({ error: 'No encontrado.' }, 404);
  },
} satisfies ExportedHandler<Env>;

interface Member {
  id: string;
  token: string;
  name: string;
}

interface RoomData {
  code: string | null;
  members: Member[];
  hostId: string | null;
  game: GameState | null;
}

interface SocketTag {
  memberId: string | null;
}

/**
 * One instance per room. Holds members and the authoritative game state,
 * persisted to storage so it survives hibernation and redeploys.
 * Uses the WebSocket Hibernation API: idle rooms cost nothing.
 */
export class Room extends DurableObject<Env> {
  private data: RoomData = { code: null, members: [], hostId: null, game: null };

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.data = (await ctx.storage.get<RoomData>('room')) ?? this.data;
    });
  }

  /** Claims this room for `code`. False when it already exists (code collision). */
  async open(code: string): Promise<boolean> {
    if (this.data.code) return false;
    this.data.code = code;
    await this.save();
    return true;
  }

  async fetch(): Promise<Response> {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ memberId: null } satisfies SocketTag);
    if (!this.data.code) {
      this.send(server, { type: 'error', message: 'Esa sala no existe.' });
      server.close(4004, 'room not found');
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_BYTES) return;
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    try {
      await this.handle(ws, msg);
    } catch (err) {
      console.error('message failed', err);
      this.send(ws, { type: 'error', message: 'Movimiento inválido.' });
    }
  }

  async webSocketClose(ws: WebSocket) {
    const { memberId } = ws.deserializeAttachment() as SocketTag;
    if (!memberId) return;
    // In the lobby a seat is only held while connected; during a game it is kept for reconnection.
    if (!this.data.game && !this.isConnected(memberId, ws)) {
      this.data.members = this.data.members.filter((m) => m.id !== memberId);
      if (this.data.hostId === memberId) this.data.hostId = this.data.members[0]?.id ?? null;
      await this.save();
    }
    this.broadcast(ws);
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }

  private async handle(ws: WebSocket, msg: ClientMessage) {
    const tag = ws.deserializeAttachment() as SocketTag;

    if (msg.type === 'hello') {
      const token = String(msg.token ?? '').slice(0, 64);
      if (token.length < 16) return this.send(ws, { type: 'error', message: 'Token inválido.' });
      const name = String(msg.name ?? '').trim().slice(0, MAX_NAME_LENGTH);
      let member = this.data.members.find((m) => m.token === token);
      if (member) {
        if (name) member.name = name;
      } else {
        if (this.data.game) return this.reject(ws, 'La partida ya empezó.');
        if (this.data.members.length >= MAX_PLAYERS) return this.reject(ws, 'La sala está llena.');
        member = { id: crypto.randomUUID(), token, name: name || `Jugador ${this.data.members.length + 1}` };
        this.data.members.push(member);
        this.data.hostId ??= member.id;
      }
      ws.serializeAttachment({ memberId: member.id } satisfies SocketTag);
      await this.save();
      return this.broadcast();
    }

    const me = tag.memberId;
    if (!me) return this.send(ws, { type: 'error', message: 'Primero únete a la sala.' });
    const isHost = this.data.hostId === me;

    switch (msg.type) {
      case 'start':
      case 'rematch': {
        if (!isHost) return this.send(ws, { type: 'error', message: 'Solo el anfitrión puede iniciar.' });
        if (msg.type === 'start' && this.data.game) return;
        if (msg.type === 'rematch') {
          if (!this.data.game?.winner) return;
          // Players who left do not get dealt into the rematch.
          this.data.members = this.data.members.filter((m) => this.isConnected(m.id));
        }
        const ids = this.data.members.map((m) => m.id);
        if (ids.length < MIN_PLAYERS) return this.send(ws, { type: 'error', message: `Se necesitan al menos ${MIN_PLAYERS} jugadores.` });
        this.data.game = createGame(ids, rng);
        break;
      }
      case 'action': {
        if (!this.data.game) return;
        const res = applyAction(this.data.game, me, msg.action, rng);
        if (!res.ok) return this.send(ws, { type: 'error', message: res.error });
        this.data.game = res.state;
        break;
      }
      case 'skip': {
        const g = this.data.game;
        if (!g || g.winner || !isHost) return;
        const current = g.players[g.turn].id;
        if (this.isConnected(current)) return this.send(ws, { type: 'error', message: 'Ese jugador sigue conectado.' });
        this.data.game = skipTurn(g, rng);
        break;
      }
      default:
        return;
    }
    await this.save();
    this.broadcast();
  }

  private isConnected(memberId: string, except?: WebSocket): boolean {
    return this.ctx.getWebSockets().some((s) => s !== except && (s.deserializeAttachment() as SocketTag).memberId === memberId);
  }

  private viewFor(memberId: string, except?: WebSocket): RoomView {
    const { game } = this.data;
    return {
      code: this.data.code!,
      you: memberId,
      hostId: this.data.hostId,
      members: this.data.members.map((m) => ({ id: m.id, name: m.name, connected: this.isConnected(m.id, except) })),
      phase: !game ? 'lobby' : game.winner ? 'finished' : 'playing',
      game: game ? viewFor(game, memberId) : null,
    };
  }

  /** Sends every connected player their own filtered view. */
  private broadcast(except?: WebSocket) {
    for (const s of this.ctx.getWebSockets()) {
      if (s === except) continue;
      const { memberId } = s.deserializeAttachment() as SocketTag;
      if (memberId) this.send(s, { type: 'room', room: this.viewFor(memberId, except) });
    }
  }

  private reject(ws: WebSocket, message: string) {
    this.send(ws, { type: 'error', message });
    ws.close(4003, 'rejected');
  }

  private send(ws: WebSocket, msg: ServerMessage) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Socket already closing.
    }
  }

  private save() {
    return this.ctx.storage.put('room', this.data);
  }
}
