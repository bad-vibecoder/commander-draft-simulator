# Commander Draft Simulator

A cross-platform desktop **Magic: The Gathering Commander Draft Simulator** built with Electron, React, TypeScript, and WebSockets (`ws`). Designed for **4-player FFA** groups connecting privately over **Tailscale**, with **Scryfall** card art lookup, a built-in **post-draft deckbuilder**, and **Cockatrice** `.cod` / `.dec` export.

## Features
- **Custom Card List Import**: Import `.txt`, `.dec`, Cockatrice `.cod` XML, or CubeCobra `.csv` lists (or load the built-in 240-card Commander sample cube).
- **Random Pack Generation**: Generates random packs from your flat card list (defaults to 3 packs of 20 cards, pick 2 per pass, passing Left → Right → Left).
- **Configurable Lobby**: Host controls player count (2–8), pack count, pack size, picks per pass, and optional pick timer. Includes bot seats for testing solo or filling empty spots.
- **Strictly Private Picks over Tailscale**: Authoritative WebSocket server embedded in the host app only sends each player their own active pack and drafted pool—never anyone else's cards.
- **Auto-Detected Tailscale IP**: Automatically detects your `100.x.y.z` Tailscale IPv4 address for one-click sharing.
- **Scryfall Art & Offline Resilience**: Fetches and caches card art, mana costs, color identity, and double-faced card flips locally. Still works cleanly as stylized text cards if offline.
- **Post-Draft Deckbuilder**: Set 1–2 Commanders (Partner/Background supported), check Color Identity legality, cut cards to sideboard, auto-fill basic lands to 60 or 100 cards, and inspect your mana curve.
- **Cockatrice Export**: Export `.cod` XML (with Commanders placed in Sideboard by default per Cockatrice convention), `.dec` text lists, clipboard copy, or the full drafted pool.

## Running in Development
```bash
npm install
npm start
```

For hot-reloading UI development:
```bash
npm run dev
```

## Testing & Building
```bash
npm test          # Run unit & WebSocket privacy integration tests
npm run build     # Compile Electron backend & Vite React frontend
npm run dist      # Build distributable packages via electron-builder
```

## Playing Over Tailscale
1. Make sure all 4 players have **Tailscale** installed, signed into the same tailnet, and running the **Commander Draft** desktop app.
2. One player clicks **Host New Draft** (default port `4242`) and shares the displayed **Tailscale Address** (e.g., `100.101.102.103:4242`).
3. The other 3 players enter their display name, paste the host's Tailscale IP and port, and click **Join Draft Table**.
4. The host imports a card list (at least `players × packs × cards per pack` — 240 cards for 4×3×20) and clicks **Start Commander Draft**.
5. Once the draft ends, everyone builds their deck and exports a `.cod` or `.dec` file.

## Opening in Cockatrice
1. In Cockatrice, go to **Deck Editor → Load Deck from File…**
2. Select your exported `.cod` (or `.dec`) file.
3. By default, your Commander(s) are placed in the **Sideboard** so they don't get shuffled into your library. When starting your 4-player FFA game, move your Commander to the Command Zone.
