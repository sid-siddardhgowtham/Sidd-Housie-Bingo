import express from "express";
import http from "http";
import { Server } from "socket.io";
import path from "path";
import { fileURLToPath } from "url";
import crypto from "crypto";
import { chooseDoodleWord, createDoodleState, finishDoodleRound, normalizeGuess, publicRoomForDoodle, refreshDoodleWords, startDoodleRound } from "./games/doodle.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer, { cors: { origin: true, methods: ["GET", "POST"] } });
const PORT = process.env.PORT || 3001;
const MAX_PLAYERS = 10;
const rooms = new Map();

const makeCode = () => String(Math.floor(100000 + Math.random() * 900000));
const makeId = () => crypto.randomBytes(18).toString("hex");
const range = (start, end) => Array.from({ length: end - start + 1 }, (_, i) => start + i);

function makeBingoCard() {
  const columns = [range(1, 20), range(21, 40), range(41, 60), range(61, 80), range(81, 100)];
  return Array.from({ length: 5 }, (_, row) => columns.map((col, column) => {
    if (row === 2 && column === 2) return "FREE";
    return col.splice(Math.floor(Math.random() * col.length), 1)[0];
  }));
}

// Housie ticket: 3 rows x 10 columns, 15 numbers total from 1–100.
// Every row has 5 numbers and every column has at least 1 number.
function makeHousieCard() {
  let pattern;
  do {
    pattern = Array.from({ length: 3 }, () => {
      const row = Array(10).fill(false);
      const chosen = new Set();
      while (chosen.size < 5) chosen.add(Math.floor(Math.random() * 10));
      for (const col of chosen) row[col] = true;
      return row;
    });
  } while (Array.from({ length: 10 }, (_, c) => pattern.filter(row => row[c]).length).some(count => count === 0 || count > 3));

  const card = Array.from({ length: 3 }, () => Array(10).fill(null));
  for (let c = 0; c < 10; c++) {
    const rows = [0, 1, 2].filter(r => pattern[r][c]);
    const min = c * 10 + 1;
    const max = c * 10 + 10;
    const numbers = range(min, max).sort(() => Math.random() - 0.5).slice(0, rows.length).sort((a, b) => a - b);
    rows.forEach((r, i) => { card[r][c] = numbers[i]; });
  }
  return card;
}

function makeCard(gameType) {
  return gameType === "housie" ? makeHousieCard() : makeBingoCard();
}

function publicRoom(room) {
  if (room.gameType === "doodle") return publicRoomForDoodle(room);
  return {
    code: room.code,
    gameType: room.gameType,
    maxNumber: room.maxNumber,
    status: room.status,
    interval: room.interval,
    calledNumbers: room.calledNumbers,
    currentNumber: room.calledNumbers.at(-1) ?? null,
    players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, isHost: p.isHost, ready: p.ready })),
    winner: room.winner,
    claims: room.claims
  };
}
function emitRoom(room) { io.to(room.code).emit("room:update", publicRoom(room)); }
function stopTimer(room) { if (room.timer) clearInterval(room.timer); room.timer = null; }
function callNumber(room) {
  if (room.status !== "running") return;
  const remaining = range(1, room.maxNumber).filter(n => !room.calledNumbers.includes(n));
  if (!remaining.length) {
    room.status = "finished";
    stopTimer(room);
    emitRoom(room);
    return;
  }
  const number = remaining[Math.floor(Math.random() * remaining.length)];
  room.calledNumbers.push(number);
  io.to(room.code).emit("number:called", { number, calledNumbers: room.calledNumbers });
  if (room.calledNumbers.length === room.maxNumber) {
    room.status = "finished";
    stopTimer(room);
  }
  emitRoom(room);
}
function startTimer(room) { stopTimer(room); room.timer = setInterval(() => callNumber(room), room.interval * 1000); }
function sendError(socket, message) { socket.emit("app:error", message); }

function isBingoWinner(card, called) {
  const marked = value => value === "FREE" || called.includes(value);
  const lines = [];
  for (let r = 0; r < 5; r++) lines.push(card[r]);
  for (let c = 0; c < 5; c++) lines.push(card.map(row => row[c]));
  lines.push(card.map((row, i) => row[i]));
  lines.push(card.map((row, i) => row[4 - i]));
  return lines.some(line => line.every(marked));
}

function housieClaimIsValid(card, called, claimType) {
  const numbers = card.flat().filter(Number.isInteger);
  const calledSet = new Set(called);
  if (claimType === "earlyFive") return numbers.filter(n => calledSet.has(n)).length >= 5;
  if (claimType === "topLine") return card[0].filter(Number.isInteger).every(n => calledSet.has(n));
  if (claimType === "middleLine") return card[1].filter(Number.isInteger).every(n => calledSet.has(n));
  if (claimType === "bottomLine") return card[2].filter(Number.isInteger).every(n => calledSet.has(n));
  if (claimType === "fullHouse") return numbers.every(n => calledSet.has(n));
  return false;
}

io.on("connection", socket => {
  socket.on("room:create", ({ name, gameType, roundTime }) => {
    const cleanName = String(name || "").trim().slice(0, 20);
    const requestedGame = String(gameType || "").toLowerCase();
    const selectedGame = ["housie", "bingo", "doodle"].includes(requestedGame) ? requestedGame : "bingo";
    const selectedRoundTime = Number(roundTime);
    const safeRoundTime = [40, 60, 90, 120].includes(selectedRoundTime) ? selectedRoundTime : 60;
    if (!cleanName) return sendError(socket, "Enter your name first.");
    let code = makeCode();
    while (rooms.has(code)) code = makeCode();
    const hostToken = makeId();
    const player = { id: socket.id, name: cleanName, isHost: true, ready: true, card: selectedGame === "doodle" ? null : makeCard(selectedGame), hostToken };
    const room = {
      code, gameType: selectedGame, maxNumber: 100,
      hostId: socket.id, hostToken, players: new Map([[socket.id, player]]),
      status: "waiting", interval: 6, calledNumbers: [], timer: null, winner: null, claims: {},
      doodle: selectedGame === "doodle" ? createDoodleState([player], safeRoundTime) : null
    };
    rooms.set(code, room);
    socket.join(code);
    socket.emit("room:joined", { role: "host", code, playerId: socket.id, hostToken, card: player.card, room: publicRoom(room) });
    emitRoom(room);
  });

  socket.on("room:join", ({ name, code }) => {
    const cleanName = String(name || "").trim().slice(0, 20);
    const cleanCode = String(code || "").trim();
    if (!cleanName || !cleanCode) return sendError(socket, "Enter your name and room passcode.");
    const room = rooms.get(cleanCode);
    if (!room) return sendError(socket, "Room not found. Check the passcode.");
    if (room.status !== "waiting") return sendError(socket, "This game has already started. Ask the host to reset it.");
    if (room.players.size >= MAX_PLAYERS) return sendError(socket, "This room is full (maximum 10 players).");
    const player = { id: socket.id, name: cleanName, isHost: false, ready: room.gameType !== "doodle", card: room.gameType === "doodle" ? null : makeCard(room.gameType), hostToken: null };
    room.players.set(socket.id, player);
    socket.join(room.code);
    socket.emit("room:joined", { role: "player", code: room.code, playerId: socket.id, card: player.card, room: publicRoom(room) });
    emitRoom(room);
  });

  socket.on("host:set-interval", ({ code, hostToken, interval }) => {
    const room = rooms.get(String(code || ""));
    if (!room || room.hostToken !== hostToken || room.hostId !== socket.id) return sendError(socket, "Host permission required.");
    const seconds = Number(interval);
    if (!Number.isInteger(seconds) || seconds < 5 || seconds > 10) return sendError(socket, "Choose an interval from 5 to 10 seconds.");
    room.interval = seconds;
    if (room.status === "running") startTimer(room);
    emitRoom(room);
  });

  socket.on("host:start", ({ code, hostToken }) => {
    const room = rooms.get(String(code || ""));
    if (!room || room.hostToken !== hostToken || room.hostId !== socket.id) return sendError(socket, "Host permission required.");
    if (room.status === "finished") return sendError(socket, "This game is finished. Reset to play again.");
    if (room.status === "running") return;
    room.status = "running";
    callNumber(room);
    if (room.status === "running") startTimer(room);
    emitRoom(room);
  });
  socket.on("host:pause", ({ code, hostToken }) => {
    const room = rooms.get(String(code || ""));
    if (!room || room.hostToken !== hostToken || room.hostId !== socket.id) return sendError(socket, "Host permission required.");
    if (room.status !== "running") return;
    room.status = "paused"; stopTimer(room); emitRoom(room);
  });
  socket.on("host:resume", ({ code, hostToken }) => {
    const room = rooms.get(String(code || ""));
    if (!room || room.hostToken !== hostToken || room.hostId !== socket.id) return sendError(socket, "Host permission required.");
    if (room.status !== "paused") return;
    room.status = "running"; startTimer(room); emitRoom(room);
  });
  socket.on("host:reset", ({ code, hostToken }) => {
    const room = rooms.get(String(code || ""));
    if (!room || room.hostToken !== hostToken || room.hostId !== socket.id) return sendError(socket, "Host permission required.");
    stopTimer(room); room.status = "waiting"; room.calledNumbers = []; room.winner = null; room.claims = {};
    for (const player of room.players.values()) player.card = makeCard(room.gameType);
    io.to(room.code).emit("game:reset", { message: "The host reset the game. New cards have been dealt." });
    for (const player of room.players.values()) io.to(player.id).emit("card:update", { card: player.card });
    emitRoom(room);
  });

  socket.on("player:claim-bingo", ({ code }) => {
    const room = rooms.get(String(code || ""));
    if (!room || room.gameType !== "bingo" || !room.players.has(socket.id)) return sendError(socket, "You are not in a Bingo room.");
    if (room.winner) return sendError(socket, `${room.winner.name} has already won.`);
    const player = room.players.get(socket.id);
    if (!isBingoWinner(player.card, room.calledNumbers)) return sendError(socket, "Not Bingo yet! Check your card.");
    room.winner = { id: player.id, name: player.name };
    room.status = "finished"; stopTimer(room);
    io.to(room.code).emit("game:winner", room.winner); emitRoom(room);
  });

  socket.on("player:claim-housie", ({ code, claimType }) => {
    const room = rooms.get(String(code || ""));
    const validTypes = ["earlyFive", "topLine", "middleLine", "bottomLine", "fullHouse"];
    if (!room || room.gameType !== "housie" || !room.players.has(socket.id)) return sendError(socket, "You are not in a Housie room.");
    if (!validTypes.includes(claimType)) return sendError(socket, "Unknown Housie prize category.");
    if (room.claims[claimType]) return sendError(socket, "This prize has already been claimed.");
    const player = room.players.get(socket.id);
    if (!housieClaimIsValid(player.card, room.calledNumbers, claimType)) return sendError(socket, "That Housie claim is not valid yet. Check your ticket.");
    const claim = { id: player.id, name: player.name, claimType };
    room.claims[claimType] = claim;
    io.to(room.code).emit("housie:claim", claim);
    if (claimType === "fullHouse") { room.winner = claim; room.status = "finished"; stopTimer(room); }
    emitRoom(room);
  });

  socket.on("doodle:ready", ({ code, ready }) => {
    const room = rooms.get(String(code || ""));
    if (!room || room.gameType !== "doodle" || room.doodle.phase !== "lobby" || !room.players.has(socket.id)) return;
    const player = room.players.get(socket.id);
    player.ready = Boolean(ready);
    emitRoom(room);
  });

  socket.on("doodle:host-start", ({ code, hostToken }) => {
    const room = rooms.get(String(code || ""));
    if (!room || room.gameType !== "doodle" || room.hostToken !== hostToken || room.hostId !== socket.id) return sendError(socket, "Host permission required.");
    if (room.doodle.phase !== "lobby") return sendError(socket, "The Doodle Detective game has already started.");
    if (room.players.size < 2 || room.players.size > 10) return sendError(socket, "Doodle Detective needs 2 to 10 players to start.");
    if ([...room.players.values()].some(player => !player.ready)) return sendError(socket, "Wait until every player is ready.");
    room.doodle.scores = Object.fromEntries([...room.players.values()].map(player => [player.id, { correctGuesses: 0, totalGuessSeconds: 0, points: 0 }]));
    room.doodle.roundIndex = 0;
    startDoodleRound(room, io);
  });

  socket.on("doodle:word-refresh", async ({ code, roundId }) => {
    const room = rooms.get(String(code || ""));
    if (!room || room.gameType !== "doodle" || !room.players.has(socket.id)) return;
    await refreshDoodleWords(room, io, socket.id, roundId);
  });

  socket.on("doodle:word-select", ({ code, roundId, word }) => {
    const room = rooms.get(String(code || ""));
    if (!room || room.gameType !== "doodle" || !room.players.has(socket.id)) return;
    const selected = chooseDoodleWord(room, io, socket.id, roundId, word);
    if (!selected) return sendError(socket, "That word is no longer available. Please choose one of the displayed words.");
  });

  socket.on("doodle:stroke", ({ code, roundId, stroke }) => {
    const room = rooms.get(String(code || ""));
    const game = room?.doodle;
    if (!room || room.gameType !== "doodle" || game?.phase !== "drawing" || game.roundId !== roundId || game.currentDrawerId !== socket.id) return;
    if (!stroke?.from || !stroke?.to || !Number.isFinite(stroke.from.x) || !Number.isFinite(stroke.from.y) || !Number.isFinite(stroke.to.x) || !Number.isFinite(stroke.to.y)) return;
    const safeStroke = {
      id: String(stroke.id || crypto.randomUUID()).slice(0, 80),
      from: { x: Math.max(0, Math.min(1, stroke.from.x)), y: Math.max(0, Math.min(1, stroke.from.y)) },
      to: { x: Math.max(0, Math.min(1, stroke.to.x)), y: Math.max(0, Math.min(1, stroke.to.y)) },
      tool: stroke.tool === "eraser" ? "eraser" : "brush",
      color: /^#[0-9a-f]{6}$/i.test(stroke.color) ? stroke.color : "#101828",
      width: Math.max(1, Math.min(60, Number(stroke.width) || 4))
    };
    game.strokes.push(safeStroke);
    game.redoStack = [];
    // Broadcast only the new segment. A full room:update on every pointer
    // movement forced every player to re-render and redraw the entire canvas.
    io.to(room.code).emit("doodle:stroke", { stroke: safeStroke, drawerId: socket.id });
  });

  socket.on("doodle:undo", ({ code, roundId }) => {
    const room = rooms.get(String(code || ""));
    const game = room?.doodle;
    if (!room || room.gameType !== "doodle" || game?.phase !== "drawing" || game.roundId !== roundId || game.currentDrawerId !== socket.id) return;
    if (!game.strokes.length) return;
    const lastId = game.strokes[game.strokes.length - 1].id;
    const removed = [];
    while (game.strokes.length && game.strokes[game.strokes.length - 1].id === lastId) removed.unshift(game.strokes.pop());
    game.redoStack.push(removed);
    emitRoom(room);
  });

  socket.on("doodle:redo", ({ code, roundId }) => {
    const room = rooms.get(String(code || ""));
    const game = room?.doodle;
    if (!room || room.gameType !== "doodle" || game?.phase !== "drawing" || game.roundId !== roundId || game.currentDrawerId !== socket.id) return;
    const restored = game.redoStack.pop();
    if (!restored) return;
    game.strokes.push(...restored);
    emitRoom(room);
  });

  socket.on("doodle:clear", ({ code, roundId }) => {
    const room = rooms.get(String(code || ""));
    const game = room?.doodle;
    if (!room || room.gameType !== "doodle" || game?.phase !== "drawing" || game.roundId !== roundId || game.currentDrawerId !== socket.id) return;
    game.strokes = []; game.redoStack = [];
    emitRoom(room);
  });

  socket.on("doodle:guess", ({ code, roundId, guess }) => {
    const room = rooms.get(String(code || ""));
    const game = room?.doodle;
    if (!room || room.gameType !== "doodle" || game?.phase !== "drawing" || game.roundId !== roundId) return;
    if (!room.players.has(socket.id) || socket.id === game.currentDrawerId) return;
    if (game.guesses.some(item => item.playerId === socket.id && item.correct)) return;
    const cleanGuess = String(guess || "").trim().slice(0, 40);
    if (!cleanGuess) return;
    const correct = normalizeGuess(cleanGuess) === normalizeGuess(game.word);
    const player = room.players.get(socket.id);
    const elapsedSeconds = Math.max(0, Math.min(game.roundTime, Math.ceil((Date.now() - game.startedAt) / 1000)));
    let points = 0;
    if (correct) {
      points = 100 + Math.max(0, (game.roundTime - elapsedSeconds) * 2);
      const stats = game.scores[socket.id] ||= { correctGuesses: 0, totalGuessSeconds: 0, points: 0 };
      stats.correctGuesses += 1;
      stats.totalGuessSeconds += elapsedSeconds;
      stats.points += points;
    }
    const previous = game.guesses.find(item => item.playerId === socket.id);
    if (previous) {
      previous.lastGuessCorrect = correct;
      if (correct) Object.assign(previous, { correct: true, points, timeTakenSeconds: elapsedSeconds });
    } else {
      game.guesses.push({ playerId: socket.id, name: player.name, correct, lastGuessCorrect: correct, points, timeTakenSeconds: correct ? elapsedSeconds : null });
    }
    socket.emit("doodle:guess-result", { playerId: socket.id, correct, points, timeTakenSeconds: elapsedSeconds });
    emitRoom(room);

    // Finish immediately once every non-drawing player has guessed correctly.
    // The word and all guess times are revealed only after the round is finished.
    const guesserCount = Math.max(0, room.players.size - 1);
    const correctCount = game.guesses.filter(item => item.correct).length;
    if (guesserCount > 0 && correctCount >= guesserCount) {
      finishDoodleRound(room, io);
    }
  });

  socket.on("doodle:host-next", ({ code, hostToken }) => {
    const room = rooms.get(String(code || ""));
    if (!room || room.gameType !== "doodle" || room.hostToken !== hostToken || room.hostId !== socket.id) return sendError(socket, "Host permission required.");
    if (room.doodle.phase !== "revealed") return sendError(socket, "Wait until the current round is complete.");
    room.doodle.roundIndex += 1;
    startDoodleRound(room, io);
  });

  socket.on("doodle:host-restart", ({ code, hostToken }) => {
    const room = rooms.get(String(code || ""));
    if (!room || room.gameType !== "doodle" || room.hostToken !== hostToken || room.hostId !== socket.id) return sendError(socket, "Host permission required.");
    if (room.doodle.phase !== "finished") return sendError(socket, "Finish the current game before starting another.");
    const game = room.doodle;
    game.gameNumber += 1;
    game.roundIndex = 0;
    game.roundNumber = 0;
    game.revealedWord = null;
    game.word = null;
    game.guesses = [];
    game.strokes = [];
    game.redoStack = [];
    // A new match starts with a clean scoreboard, but everyone stays in the room.
    game.scores = Object.fromEntries([...room.players.values()].map(player => [
      player.id, { correctGuesses: 0, totalGuessSeconds: 0, points: 0 }
    ]));
    for (const player of room.players.values()) player.ready = true;
    startDoodleRound(room, io);
  });

  function removePlayerFromRoom(room, playerId, leavingSocket) {
    const player = room.players.get(playerId);
    if (!player) return;
    const departedIndex = [...room.players.keys()].indexOf(playerId);
    room.players.delete(playerId);
    if (player.isHost && room.players.size) {
      const nextHost = room.players.values().next().value;
      nextHost.isHost = true;
      room.hostId = nextHost.id;
      room.hostToken = makeId();
      io.to(nextHost.id).emit("room:host-changed", { hostToken: room.hostToken });
    }
    if (room.gameType === "doodle" && room.doodle) {
      const game = room.doodle;
      delete game.scores[playerId];
      game.guesses = game.guesses.filter(item => item.playerId !== playerId);
      if ((game.phase === "drawing" || game.phase === "word-selection") && game.currentDrawerId === playerId) {
        if (game.timer) clearTimeout(game.timer);
        if (game.wordSelectionTimer) clearTimeout(game.wordSelectionTimer);
        game.phase = "revealed"; game.endsAt = null; game.revealedWord = game.word;
        game.roundIndex = Math.max(-1, game.roundIndex - 1);
        if (game.word) io.to(room.code).emit("doodle:round-ended", { roundId: game.roundId, word: game.word, correctCount: game.guesses.filter(g => g.correct).length });
      } else if (game.phase === "drawing" || game.phase === "word-selection") {
        if (departedIndex < game.roundIndex) game.roundIndex = Math.max(0, game.roundIndex - 1);
        // Keep the round open until its configured timer expires.
      } else if ((game.phase === "revealed" || game.phase === "finished") && departedIndex < game.roundIndex) {
        game.roundIndex = Math.max(0, game.roundIndex - 1);
      }
      if ((game.phase === "drawing" || game.phase === "word-selection") && room.players.size < 2) {
        if (game.timer) clearTimeout(game.timer);
        if (game.wordSelectionTimer) clearTimeout(game.wordSelectionTimer);
        game.phase = "lobby"; room.status = "waiting"; game.endsAt = null;
      }
      if (game.phase === "revealed" && game.roundIndex >= room.players.size) game.roundIndex = room.players.size - 1;
    }
    if (!room.players.size) {
      stopTimer(room);
      if (room.doodle?.timer) clearTimeout(room.doodle.timer);
      rooms.delete(room.code);
    } else {
      emitRoom(room);
    }
  }

  socket.on("room:leave", ({ code }) => {
    const room = rooms.get(String(code || ""));
    if (!room || !room.players.has(socket.id)) return;
    socket.leave(room.code);
    removePlayerFromRoom(room, socket.id, socket);
    socket.emit("room:left");
  });

  socket.on("disconnect", () => {
    for (const room of rooms.values()) {
      if (!room.players.has(socket.id)) continue;
      removePlayerFromRoom(room, socket.id, socket);
      break;
    }
  });
});

app.get("/health", (_req, res) => res.json({ ok: true, rooms: rooms.size }));
if (process.env.NODE_ENV === "production") {
  const distPath = path.join(__dirname, "..", "dist");
  app.use(express.static(distPath));
  app.get("*", (_req, res) => res.sendFile(path.join(distPath, "index.html")));
}
httpServer.listen(PORT, "0.0.0.0", () => console.log(`Game server running on port ${PORT}`));
