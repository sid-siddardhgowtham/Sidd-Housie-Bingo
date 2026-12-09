# Sidd — Multiplayer Housie & Bingo (No Database)

A React + Vite + Node.js + Socket.IO project with two multiplayer game modes for up to 10 people: Housie and Bingo. The host chooses the game type before creating a room. The server stores room state only in RAM. There is no database, login, or permanent player storage.

## Requirements
- Node.js 18 or newer
- IntelliJ IDEA (JavaScript/Node.js support) or WebStorm
- All phones and the host laptop connected to the same Wi-Fi for local play

## Open in IntelliJ
1. Extract `bingo-party.zip`.
2. IntelliJ: **File → Open** and select the `bingo-party` folder.
3. Open the IntelliJ terminal at the project root.
4. Run:

   ```bash
   npm install
   npm run dev
   ```

5. Open `http://localhost:5173` on the host laptop.

## Let phones join on the same Wi-Fi
1. Find your laptop's local IPv4 address:
   - Windows: open Command Prompt and run `ipconfig`
   - Look for **IPv4 Address** under the active Wi-Fi adapter, e.g. `192.168.1.8`.
2. On each phone connected to the same Wi-Fi, open:
   `http://192.168.1.8:5173` (replace with your laptop IP).
3. Host selects **Housie** or **Bingo**, chooses **Create a room**, enters a name, and shares the six-digit passcode.
4. Friends choose **Join a room**, enter their names and the passcode.
5. Host starts the game when everyone has joined.

If Windows Firewall asks whether Node.js can communicate on the private network, allow it for **Private networks**. Do not expose the development server to public networks.

## Production build
```bash
npm run build
npm start
```
The production server serves the built React site and Socket.IO from port 3001.
Open `http://localhost:3001`. For other devices on the same Wi-Fi, use
`http://YOUR-LAPTOP-IP:3001`.

## Game behavior
- Up to 10 people total per room, including the host.
- Host alone can start, pause, resume, change the 5–10 second interval, and reset.
- The host also receives a personal card/ticket and can participate.
- **Bingo:** numbers 1–100; each player receives a random 5×5 card with a FREE center. A valid win is a complete row, column, or diagonal.
- **Housie:** numbers 1–100; each player receives a 3×10 ticket with 15 numbers. The server validates Early Five, Top Line, Middle Line, Bottom Line, and Full House claims. The first valid claim for each prize category is recorded.
- Called numbers are broadcast to all connected clients.
- Each browser can speak the called number; use the Voice announcements toggle.
- Reset creates new cards for everyone.
- Rooms and game state disappear when the server stops or the host disconnects.

## Important notes
- This is a local-network starter project, not a hardened public service.
- For a deployed public website, run the Node server on a host that supports persistent WebSocket connections. Static-only hosting such as a plain Netlify site cannot host the Socket.IO server itself.
- The passcode is a room join code, not strong authentication. The server separately checks a private host token for host controls.
- Browsers may block spoken audio until the player interacts with the page. If speech does not start immediately, tap the page once and keep Voice announcements enabled.
- The game requires the host's server process and laptop to remain running.
