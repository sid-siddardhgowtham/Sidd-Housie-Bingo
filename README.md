# Siddardh Gowtham — Multiplayer Party Games

A React + Vite + Node.js + Socket.IO multiplayer party-game platform. The server keeps active rooms in memory; there is no database, login system, or permanent player storage.

## Games

- **Housie** — 1–100 number caller, player tickets, manual marking, and prize claims.
- **Bingo** — 1–100 number caller, player cards, manual marking, and Bingo claims.
- **Doodle Detective** — 6–10 players. Each player takes one drawing turn; the drawer gets a private word, other players submit guesses, and the host advances rounds. The host selects 40, 60, 90, or 120 seconds per round.

## Requirements

- Node.js 18 or newer
- npm
- IntelliJ IDEA or another editor

## Run locally

From the project root:

```bash
npm install
npm run dev
```

Open the Vite URL printed in the terminal (normally `http://localhost:5173`). The Socket.IO server runs on port `3001` and Vite proxies `/socket.io` to it.

For local phone testing, connect the laptop and phones to the same Wi-Fi and open the laptop's LAN IP with port `5173` on each phone.

## Project structure

```text
client/src/
  config/gameRegistry.js       # Client game catalogue and component registration
  components/                  # Shared UI components (future shared screens)
  games/
    HousieGame.jsx             # Housie ticket UI
    BingoGame.jsx              # Bingo card UI
    doodle/DoodleGame.jsx      # Doodle Detective gameplay UI and drawing canvas
  App.jsx                      # Shared home, room creation/joining, and room shell
  style.css                    # Shared platform and game styles

server/
  index.js                     # Socket.IO room lifecycle and game event routing
  games/doodle.js              # Doodle Detective state, scoring, round lifecycle, public state
```

## Adding a future game

1. Add a client component under `client/src/games/<game-id>/`.
2. Register its ID, title, subtitle, icon, and component in `client/src/config/gameRegistry.js`.
3. Add its server-side state and rules under `server/games/<game-id>.js`.
4. Add room creation/join validation and Socket.IO events in `server/index.js` (or extract a `register<NewGame>Handlers` function into that game module).
5. Keep private game data out of `publicRoom()`; send secrets only to the intended player's socket.

The shared home page reads from `GAME_REGISTRY`, so a registered game automatically appears as a selectable game card.

## Notes

- Room state is stored in server RAM and is lost when the server restarts.
- Doodle Detective requires at least 6 players and allows up to 10.
- The host must wait for all players to mark themselves ready before starting Doodle Detective.
- The host controls the next-round transition.
