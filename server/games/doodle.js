import crypto from "crypto";

// Curated fallback words. Datamuse suggestions are added to this pool at runtime.
const WORDS = [
  "cow", "cat", "dog", "bee", "ant", "owl", "fox", "pig", "hen", "bat", "lion", "tiger", "horse", "sheep", "monkey", "rabbit", "turtle", "penguin", "elephant", "octopus", "dolphin", "zebra", "giraffe", "panda",
  "egg", "tea", "cake", "pizza", "apple", "bread", "burger", "popcorn", "noodles", "carrot", "tomato", "banana", "orange", "cookie", "cheese", "mango",
  "pen", "cup", "book", "chair", "table", "phone", "camera", "guitar", "pencil", "candle", "umbrella", "toothbrush", "mirror", "bottle", "bucket", "pillow", "window",
  "sun", "sky", "moon", "star", "tree", "cloud", "river", "flower", "rainbow", "volcano", "snowman", "beach", "forest", "island", "mountain",
  "car", "bus", "train", "truck", "rocket", "bicycle", "airplane", "helicopter", "scooter", "subway",
  "hat", "crown", "robot", "dragon", "balloon", "castle", "football", "butterfly", "jellyfish", "waterfall", "pirate", "basket", "puzzle", "drum", "dancer"
].filter(word => /^[a-z]{3,8}$/.test(word));

const TOPICS = ["animals", "food", "household objects", "nature", "vehicles", "toys", "sports", "musical instruments"];
const BLOCKED_WORDS = new Set(["sex", "drug", "nazi", "kill"]);
const apiWordCache = new Set();

function cleanWord(value) {
  return String(value || "").toLowerCase().trim();
}

function isUsableWord(value) {
  const word = cleanWord(value);
  return /^[a-z]{3,8}$/.test(word) && !BLOCKED_WORDS.has(word);
}

async function fetchDatamuseWords() {
  const requests = TOPICS.map(async topic => {
    const params = new URLSearchParams({ ml: topic, topics: topic, max: "35", md: "p" });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      const response = await fetch(`https://api.datamuse.com/words?${params}`, { signal: controller.signal });
      if (!response.ok) return [];
      const data = await response.json();
      return Array.isArray(data)
        ? data.filter(item => Array.isArray(item.tags) && item.tags.includes("n")).map(item => cleanWord(item.word)).filter(isUsableWord)
        : [];
    } catch {
      return [];
    } finally {
      clearTimeout(timeout);
    }
  });
  const results = await Promise.all(requests);
  results.flat().forEach(word => apiWordCache.add(word));
  return [...apiWordCache];
}

function pickSixWords(exclude = []) {
  const excluded = new Set(exclude.map(cleanWord));
  const combined = [...new Set([...WORDS, ...apiWordCache])].filter(word => isUsableWord(word) && !excluded.has(word));
  const shuffled = combined.sort(() => Math.random() - 0.5);
  if (shuffled.length >= 6) return shuffled.slice(0, 6);
  return [...shuffled, ...WORDS.filter(word => !shuffled.includes(word))].slice(0, 6);
}

function freshStats(players) {
  return Object.fromEntries(players.map(player => [player.id, { correctGuesses: 0, totalGuessSeconds: 0, points: 0 }]));
}

export function createDoodleState(players, roundTime) {
  return {
    phase: "lobby", roundTime, roundIndex: 0, roundNumber: 0, gameNumber: 1,
    roundId: null, currentDrawerId: null, currentDrawer: null,
    endsAt: null, startedAt: null, word: null, revealedWord: null, guesses: [],
    wordOptions: [], wordSelectionEndsAt: null, wordSelectionTimer: null,
    scores: freshStats(players), strokes: [], redoStack: [], timer: null
  };
}

export function publicDoodle(room) {
  const game = room.doodle;
  if (!game) return null;
  return {
    phase: game.phase, roundTime: game.roundTime, roundNumber: game.roundNumber, roundIndex: game.roundIndex,
    gameNumber: game.gameNumber, roundId: game.roundId, currentDrawer: game.currentDrawer,
    endsAt: game.endsAt, revealedWord: game.revealedWord,
    // During drawing, publish only successful guesses so everyone can see who solved it.
    // Reveal the complete successful-guess list and the word when the round ends.
    guesses: game.guesses.filter(g => g.correct).map(g => ({
      playerId: g.playerId, name: g.name, correct: true,
      timeTakenSeconds: g.timeTakenSeconds ?? null
    })),
    scores: game.scores, strokes: game.strokes,
    leaderboard: makeLeaderboard(room)
  };
}

export function makeLeaderboard(room) {
  const game = room.doodle;
  return [...room.players.values()].map(player => {
    const stats = game?.scores?.[player.id] || { correctGuesses: 0, totalGuessSeconds: 0, points: 0 };
    return {
      playerId: player.id, name: player.name, isHost: player.isHost,
      correctGuesses: stats.correctGuesses || 0,
      totalGuessSeconds: stats.totalGuessSeconds || 0,
      points: stats.points || 0
    };
  }).sort((a, b) => b.correctGuesses - a.correctGuesses || a.totalGuessSeconds - b.totalGuessSeconds || b.points - a.points);
}

function beginDrawing(room, io, word) {
  const game = room.doodle;
  if (!game || game.phase !== "word-selection" || !isUsableWord(word)) return;
  if (game.wordSelectionTimer) clearTimeout(game.wordSelectionTimer);
  game.wordSelectionTimer = null;
  game.wordSelectionEndsAt = null;
  game.word = cleanWord(word);
  game.phase = "drawing";
  game.startedAt = Date.now();
  game.endsAt = game.startedAt + game.roundTime * 1000;
  room.status = "running";
  io.to(game.currentDrawerId).emit("doodle:your-word", { roundId: game.roundId, word: game.word });
  io.to(room.code).emit("doodle:drawing-started", { roundId: game.roundId, endsAt: game.endsAt });
  io.to(room.code).emit("room:update", publicRoomForDoodle(room));
  game.timer = setTimeout(() => finishDoodleRound(room, io), game.roundTime * 1000);
}

export function startDoodleRound(room, io) {
  const game = room.doodle;
  if (game.timer) clearTimeout(game.timer);
  if (game.wordSelectionTimer) clearTimeout(game.wordSelectionTimer);
  // Everyone participates in the drawing rotation, including the host.
  // Keep non-host players first so the first guest gets the opening turn;
  // the host then receives a normal drawing turn at the end of the rotation.
  const players = [...room.players.values()];
  const drawers = [
    ...players.filter(player => !player.isHost),
    ...players.filter(player => player.isHost)
  ];
  if (drawers.length < 2) {
    game.phase = "lobby"; game.endsAt = null; game.currentDrawer = null;
    game.currentDrawerId = null;
    room.status = "waiting"; io.to(room.code).emit("room:update", publicRoomForDoodle(room));
    return;
  }
  if (game.roundIndex >= drawers.length) {
    game.phase = "finished"; game.endsAt = null; game.currentDrawer = null; game.currentDrawerId = null;
    game.word = null; game.revealedWord = null; room.status = "finished";
    io.to(room.code).emit("room:update", publicRoomForDoodle(room));
    return;
  }
  const drawer = drawers[game.roundIndex];
  if (!drawer) return;
  game.phase = "word-selection";
  game.roundNumber += 1;
  game.roundId = crypto.randomUUID();
  game.currentDrawerId = drawer.id;
  game.currentDrawer = { id: drawer.id, name: drawer.name };
  game.word = null; game.revealedWord = null; game.guesses = []; game.strokes = []; game.redoStack = [];
  game.wordOptions = pickSixWords();
  game.wordSelectionEndsAt = Date.now() + 15000;
  game.startedAt = null; game.endsAt = null;
  room.status = "running";
  io.to(room.code).emit("doodle:round", { roundId: game.roundId, roundNumber: game.roundNumber, drawer: game.currentDrawer });
  io.to(drawer.id).emit("doodle:word-options", { roundId: game.roundId, words: game.wordOptions, endsAt: game.wordSelectionEndsAt });
  io.to(room.code).emit("room:update", publicRoomForDoodle(room));

  const roundId = game.roundId;
  game.wordSelectionTimer = setTimeout(() => {
    if (game.phase === "word-selection" && game.roundId === roundId) {
      beginDrawing(room, io, game.wordOptions[0] || WORDS[0]);
    }
  }, 15000);

  // Fetch more choices in the background. The drawer can select immediately from
  // the fallback set; refreshed API results never reset the 15-second deadline.
  fetchDatamuseWords().then(() => {
    if (game.phase !== "word-selection" || game.roundId !== roundId) return;
    game.wordOptions = pickSixWords(game.wordOptions);
    io.to(drawer.id).emit("doodle:word-options", { roundId, words: game.wordOptions, endsAt: game.wordSelectionEndsAt });
  });
}

export async function refreshDoodleWords(room, io, playerId, roundId) {
  const game = room?.doodle;
  if (!game || game.phase !== "word-selection" || game.currentDrawerId !== playerId || game.roundId !== roundId) return;
  const previous = game.wordOptions || [];
  await fetchDatamuseWords();
  if (game.phase !== "word-selection" || game.currentDrawerId !== playerId || game.roundId !== roundId) return;
  game.wordOptions = pickSixWords(previous);
  io.to(playerId).emit("doodle:word-options", { roundId, words: game.wordOptions, endsAt: game.wordSelectionEndsAt });
}

export function chooseDoodleWord(room, io, playerId, roundId, word) {
  const game = room?.doodle;
  if (!game || game.phase !== "word-selection" || game.currentDrawerId !== playerId || game.roundId !== roundId) return false;
  if (!(game.wordOptions || []).includes(cleanWord(word))) return false;
  beginDrawing(room, io, word);
  return true;
}

export function finishDoodleRound(room, io) {
  const game = room.doodle;
  if (!game || game.phase !== "drawing") return;
  if (game.timer) clearTimeout(game.timer);
  const correctCount = game.guesses.filter(g => g.correct).length;
  game.scores[game.currentDrawerId] ||= { correctGuesses: 0, totalGuessSeconds: 0, points: 0 };
  game.scores[game.currentDrawerId].points += correctCount * 50;
  game.phase = "revealed"; game.endsAt = null; game.revealedWord = game.word;
  io.to(room.code).emit("doodle:round-ended", { roundId: game.roundId, word: game.word, correctCount });
  io.to(room.code).emit("room:update", publicRoomForDoodle(room));
}

export function publicRoomForDoodle(room) {
  return {
    code: room.code, gameType: room.gameType, maxNumber: room.maxNumber,
    status: room.status, interval: room.interval, calledNumbers: room.calledNumbers,
    currentNumber: room.calledNumbers.at(-1) ?? null,
    players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, isHost: p.isHost, ready: p.ready })),
    winner: room.winner, claims: room.claims, doodle: publicDoodle(room)
  };
}

export function normalizeGuess(value) {
  return String(value || "").toLowerCase().trim().replace(/[^a-z0-9]/g, "");
}
