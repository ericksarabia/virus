# Malware

Online card game for 2–4 players: build a computer with 4 healthy components before anyone else.

## Stack

- **Astro + React**: static site (`src/pages`, `src/components`).
- **Cloudflare Worker + Durable Objects** (`worker/index.ts`): one Durable Object per room holds the authoritative game state and talks to players over WebSockets (Hibernation API, so idle rooms cost nothing).
- **Rules engine** (`src/engine`): pure TypeScript, shared by server (validation) and client (highlighting legal moves). No I/O.

A single Worker serves both: `/api/*` hits the Worker, everything else is served from `dist/` as static assets.

```
src/engine/     rules: types, deck, validation, turn logic, per-player view
src/protocol.ts client <-> server WebSocket messages
src/client/     WebSocket hook (reconnects, seat token) and theme (all card names/icons)
src/components/ Home, Lobby, Game, Ship, Card
worker/         Worker entry + Room Durable Object
```

## Development

Requires pnpm. The project pins Node via `devEngines` (pnpm downloads it automatically).

```sh
pnpm install
pnpm dev        # Astro on :4321 (proxies /api to wrangler dev on :8787)
pnpm test       # engine unit tests + 2000 random games checking invariants
pnpm typecheck
```

To test the production build locally: `pnpm preview` (http://localhost:8787).

## Deploy

```sh
pnpm wrangler login   # once
pnpm deploy           # astro build && wrangler deploy
```

Durable Objects with SQLite storage are available on the Workers free plan.

## Re-skinning

All game names, icons and colors live in `src/client/theme.ts`. Code uses neutral terms:
`module` (computer component), `fault` (attack), `repair` (defense), and specials `swap`, `steal`, `contagion`, `emp`, `mutiny`.
