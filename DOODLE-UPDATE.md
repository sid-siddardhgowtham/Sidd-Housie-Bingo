# Doodle Detective update

## Included
- 2–10 player start validation.
- Shared undo/redo drawing history (undo removes one complete pointer stroke).
- Brush and adjustable eraser tools.
- Adjustable brush size and clear canvas.
- Correct feedback: “Bale guess chesav mowa”.
- Wrong feedback: “Ni bondha ra”.
- Server-recorded guess time and correct-guess count.
- Leaderboard sorted by correct guesses (descending), then total guess time (ascending).
- Host can advance each drawer and start another full game cycle after completion.
- A player can leave; if the host leaves, host control transfers to another player.

## Run
From the folder containing `package.json`:

```powershell
npm install
npm run dev
```

Then open `http://localhost:5173`.

## Notes
- Doodle game state is held in server memory, like the existing app. Restarting the Node server clears active rooms.
- Undo/redo is synchronized to every player in the room and is available only to the current drawer.
- The frontend production build could not be run in this environment because npm dependency installation did not complete. Server files passed Node syntax checks.


## Word selection + Datamuse
- Each drawer gets a private 15-second word-selection phase before drawing.
- Six options are shown at once; the drawer can refresh the list without resetting the countdown.
- Selecting a word starts the drawing timer immediately.
- If the drawer does not choose in 15 seconds, the server automatically starts drawing with the first available option.
- The server supplements its curated fallback list with noun suggestions from the Datamuse API, filtering to alphabetic words of 3–8 letters.
- Secret word options are sent only to the current drawer; other players see a waiting message.
- Datamuse does not supply Easy/Medium difficulty labels, so API suggestions are category-based and length-filtered rather than guaranteed difficulty-rated.


### Host/admin drawing restriction
The room host/admin controls starting the game and advancing rounds, but is excluded from the drawer rotation. The first non-host player gets the first word-selection turn; subsequent non-host players take turns. The host remains in the room as a guesser.
