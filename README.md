# Holy Grail War

An unofficial fan-made Holy Grail War simulation game.

- Play: https://holygrailwargame.cupnight.workers.dev/
- `public/` — game files. Cloudflare Workers serves this folder as is. (Sprites are in `public/assets/sprites/`)
- `src/worker.js` — server code handling `/api/` requests
- `wrangler.jsonc` — Cloudflare configuration
- Root `index.html`, `sw.js` — a notice page that carries over the records of people arriving at the old address (GitHub Pages) and sends them to the new address
- `docs/GAME_STATE.md` — where the co-op fork stands now and what comes next (read this first)
