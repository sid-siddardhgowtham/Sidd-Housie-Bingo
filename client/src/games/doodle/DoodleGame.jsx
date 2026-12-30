import React, { useEffect, useRef, useState } from "react";

const COLORS = ["#101828", "#ffffff", "#ef4444", "#facc15", "#22c55e", "#3b82f6", "#a855f7"];

function drawStroke(ctx, stroke) {
  if (!stroke?.from || !stroke?.to) return;
  ctx.beginPath();
  ctx.moveTo(stroke.from.x * 1000, stroke.from.y * 620);
  ctx.lineTo(stroke.to.x * 1000, stroke.to.y * 620);
  ctx.strokeStyle = stroke.tool === "eraser" ? "#ffffff" : stroke.color;
  ctx.lineWidth = stroke.width * 2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke();
}

function DrawingCanvas({ canDraw, socket, code, roundId, strokes = [] }) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const lastPoint = useRef(null);
  const strokeId = useRef(null);
  const [tool, setTool] = useState("brush");
  const [color, setColor] = useState(COLORS[0]);
  const [brushSize, setBrushSize] = useState(4);
  const [eraserSize, setEraserSize] = useState(22);

  // Full redraw only when the authoritative stroke list changes (round start,
  // undo, redo or clear). Individual pointer moves are drawn immediately below.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    strokes.forEach(stroke => drawStroke(ctx, stroke));
  }, [strokes]);

  useEffect(() => {
    const onRemoteStroke = ({ stroke, drawerId }) => {
      // The drawer already painted this segment locally; don't paint it twice.
      if (!stroke || drawerId === socket.id) return;
      const ctx = canvasRef.current?.getContext("2d");
      if (ctx) drawStroke(ctx, stroke);
    };
    socket.on("doodle:stroke", onRemoteStroke);
    return () => socket.off("doodle:stroke", onRemoteStroke);
  }, [socket]);

  function pointFromEvent(event) {
    const rect = canvasRef.current.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
    };
  }
  function begin(event) {
    if (!canDraw) return;
    drawing.current = true;
    lastPoint.current = pointFromEvent(event);
    strokeId.current = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    canvasRef.current?.setPointerCapture(event.pointerId);
  }
  function move(event) {
    if (!canDraw || !drawing.current || !lastPoint.current) return;
    const next = pointFromEvent(event);
    const stroke = {
      id: strokeId.current, from: lastPoint.current, to: next,
      color, tool, width: tool === "eraser" ? eraserSize : brushSize
    };
    // Paint locally first for zero perceived network delay.
    const ctx = canvasRef.current?.getContext("2d");
    if (ctx) drawStroke(ctx, stroke);
    socket.emit("doodle:stroke", { code, roundId, stroke });
    lastPoint.current = next;
  }
  function end() { drawing.current = false; lastPoint.current = null; strokeId.current = null; }
  function action(eventName) { if (canDraw) socket.emit(eventName, { code, roundId }); }

  return <div className="drawing-wrap">
    <canvas ref={canvasRef} width="1000" height="620" className={canDraw ? "drawing-canvas can-draw" : "drawing-canvas"}
      onPointerDown={begin} onPointerMove={move} onPointerUp={end} onPointerCancel={end}/>
    {canDraw && <div className="drawing-tools drawing-tools-expanded">
      <div className="drawing-tool-actions">
        <button type="button" className={tool === "brush" ? "tool-active" : "outline"} onClick={() => setTool("brush")}>Brush</button>
        <button type="button" className={tool === "eraser" ? "tool-active" : "outline"} onClick={() => setTool("eraser")}>Eraser</button>
        <button type="button" className="outline" onClick={() => action("doodle:undo")}>↶ Undo</button>
        <button type="button" className="outline" onClick={() => action("doodle:redo")}>↷ Redo</button>
        <button type="button" className="outline" onClick={() => action("doodle:clear")}>Clear canvas</button>
      </div>
      <div className="drawing-colors">{COLORS.map(c => <button type="button" key={c} aria-label={`Choose ${c}`} className={`color-dot ${color === c ? "active" : ""}`} style={{ background: c }} onClick={() => { setColor(c); setTool("brush"); }}/>)}</div>
      {tool === "brush" ? <label>Brush size <input type="range" min="2" max="14" value={brushSize} onChange={e => setBrushSize(Number(e.target.value))}/><b>{brushSize}</b></label>
        : <label>Eraser size <input type="range" min="8" max="60" value={eraserSize} onChange={e => setEraserSize(Number(e.target.value))}/><b>{eraserSize}</b></label>}
    </div>}
  </div>;
}

export default function DoodleGame({ room, socket, code, playerId, isHost, hostToken }) {
  const [myWord, setMyWord] = useState("");
  const [wordOptions, setWordOptions] = useState([]);
  const [selectedWord, setSelectedWord] = useState("");
  const [selectionEndsAt, setSelectionEndsAt] = useState(null);
  const [selectionRemaining, setSelectionRemaining] = useState(15);
  const [guess, setGuess] = useState("");
  const [remaining, setRemaining] = useState(0);
  const [toast, setToast] = useState("");
  const [toastKind, setToastKind] = useState("correct");
  const [hasGuessedCorrectly, setHasGuessedCorrectly] = useState(false);
  const game = room.doodle || {};
  const players = room.players || [];
  const currentDrawer = game.currentDrawer;
  const isDrawer = currentDrawer?.id === playerId;
  const phase = game.phase || "lobby";
  const roundId = game.roundId;
  const myGuess = game.guesses?.find(item => item.playerId === playerId && item.correct);
  const canGuess = phase === "drawing" && !isDrawer && !myGuess && !hasGuessedCorrectly;
  const correctGuesses = game.guesses?.filter(g => g.correct) || [];
  const allGuessers = Math.max(0, players.length - 1);
  const me = players.find(player => player.id === playerId);
  const allReady = players.length >= 2 && players.length <= 10 && players.every(player => player.ready);

  useEffect(() => {
    const onRound = () => {
      setGuess(""); setToast(""); setMyWord(""); setHasGuessedCorrectly(false);
      setWordOptions([]); setSelectedWord(""); setSelectionEndsAt(null); setSelectionRemaining(15);
    };
    const onWord = data => { setMyWord(data.word); };
    const onWordOptions = data => {
      if (data.roundId !== roundId) return;
      setWordOptions(data.words || []);
      setSelectedWord(current => (data.words || []).includes(current) ? current : (data.words || [])[0] || "");
      setSelectionEndsAt(data.endsAt);
    };
    const onGuess = data => {
      if (data.playerId !== playerId) return;
      if (data.correct) {
        setHasGuessedCorrectly(true);
        setToast(`Bale guess chesav mowa — ${data.timeTakenSeconds}s lo guess chesav!`);
        setToastKind("correct");
      } else {
        setToast("Ni bondha ra");
        setToastKind("wrong");
      }
    };
    socket.on("doodle:round", onRound);
    socket.on("doodle:your-word", onWord);
    socket.on("doodle:word-options", onWordOptions);
    socket.on("doodle:guess-result", onGuess);
    return () => {
      socket.off("doodle:round", onRound);
      socket.off("doodle:your-word", onWord);
      socket.off("doodle:word-options", onWordOptions);
      socket.off("doodle:guess-result", onGuess);
    };
  }, [socket, roundId, playerId]);

  useEffect(() => {
    if (!selectionEndsAt || phase !== "word-selection") return;
    const tick = () => setSelectionRemaining(Math.max(0, Math.ceil((selectionEndsAt - Date.now()) / 1000)));
    tick(); const timer = setInterval(tick, 200); return () => clearInterval(timer);
  }, [selectionEndsAt, phase]);

  useEffect(() => {
    if (!game.endsAt || phase !== "drawing") { setRemaining(0); return; }
    const tick = () => setRemaining(Math.max(0, Math.ceil((game.endsAt - Date.now()) / 1000)));
    tick(); const timer = setInterval(tick, 250); return () => clearInterval(timer);
  }, [game.endsAt, phase]);

  function submitGuess(event) {
    event.preventDefault();
    if (!guess.trim() || !canGuess) return;
    socket.emit("doodle:guess", { code, roundId, guess: guess.trim() });
    setGuess("");
  }

  const isLastPlayer = game.roundIndex === players.length - 1;

  return <div className="doodle-game">
    <div className="doodle-heading"><div><span className="eyebrow">DOODLE DETECTIVE · GAME {game.gameNumber || 1}</span><h2>{phase === "lobby" ? "Waiting for the game" : phase === "finished" ? "Game completed" : `Round ${game.roundNumber || 1}`}</h2></div><div className={`doodle-timer ${(phase === "drawing" ? remaining : selectionRemaining) <= 10 ? "urgent" : ""}`}>{phase === "word-selection" && isDrawer ? `00:${String(selectionRemaining).padStart(2, "0")}` : phase === "drawing" ? `00:${String(remaining).padStart(2, "0")}` : phase === "revealed" ? "ROUND OVER" : phase === "finished" ? "FINISHED" : phase === "word-selection" ? "CHOOSING" : "READY"}</div></div>

    {phase === "lobby" && <div className="doodle-waiting"><div className="doodle-big-icon">✎</div><h3>Ready to draw?</h3><p>Each player gets one turn to draw a secret word while everyone else guesses.</p><div className="doodle-lobby-meta"><span>{players.length}/10 players</span><span>{game.roundTime || 60} seconds per round</span><span>{players.filter(p => p.ready).length}/{players.length} ready</span></div><div className="doodle-ready-list">{players.map(p => <span key={p.id} className={p.ready ? "is-ready" : "not-ready"}>{p.name}: {p.ready ? "Ready" : "Not ready"}</span>)}</div>
      {!isHost && <button className="secondary" onClick={() => socket.emit("doodle:ready", { code, ready: !me?.ready })}>{me?.ready ? "Cancel ready" : "I'm ready"}</button>}
      {isHost && <button className="primary" disabled={!allReady} onClick={() => socket.emit("doodle:host-start", { code, hostToken })}>Start game {!allReady ? "(waiting for players)" : "→"}</button>}
      {players.length < 2 && <p className="tiny muted">At least 2 players are required. Invite a friend using the room code.</p>}
    </div>}

    {phase === "word-selection" && <div className="doodle-word-selection">
      {isDrawer ? <>
        <div className="word-selection-heading"><div><span className="eyebrow">YOUR TURN · PICK A WORD</span><h3>Choose something you can draw</h3><p>You have up to 15 seconds. Select any word to start drawing immediately.</p></div><div className="word-selection-countdown">00:{String(selectionRemaining).padStart(2, "0")}</div></div>
        <div className="doodle-word-grid">{wordOptions.map(word => <button type="button" key={word} className={`doodle-word-option ${selectedWord === word ? "selected" : ""}`} onClick={() => setSelectedWord(word)}>{word}{selectedWord === word && <span>✓</span>}</button>)}</div>
        <div className="word-selection-actions"><button type="button" className="secondary" onClick={() => socket.emit("doodle:word-refresh", { code, roundId })}>↻ Next / Refresh</button><button type="button" className="primary" disabled={!selectedWord} onClick={() => socket.emit("doodle:word-select", { code, roundId, word: selectedWord })}>Start drawing →</button></div>
      </> : <div className="word-selection-waiting"><div className="doodle-big-icon">✎</div><h3>{currentDrawer?.name} is choosing a word</h3><p>The drawing round will begin as soon as they select one.</p></div>}
    </div>}

    {phase === "drawing" && <>
      <div className="doodle-turn-banner">{isDrawer ? <><strong>Your turn to draw!</strong><span>Your secret word: <b>{myWord}</b></span></> : <><strong>{currentDrawer?.name} is drawing</strong><span>Guess the drawing before time runs out.</span></>}</div>
      <div className="doodle-play-layout">
        <section className="doodle-left-column">
          <div className="doodle-board-panel"><DrawingCanvas canDraw={isDrawer} socket={socket} code={code} roundId={roundId} strokes={game.strokes || []}/></div>
          {canGuess && <form className="guess-form doodle-live-guess-form" onSubmit={submitGuess}><input value={guess} onChange={e => setGuess(e.target.value)} placeholder="Type your guess…" maxLength={40}/><button className="primary" type="submit">Guess</button></form>}
          {toast && <p className={`guess-feedback ${toastKind}`}>{toast}</p>}
        </section>
        <aside className="doodle-guess-panel"><div className="section-heading"><div><span className="eyebrow">LIVE CORRECT GUESSES</span><h3>Players</h3></div><span className="count-pill">{correctGuesses.length} / {allGuessers} correct</span></div>
          <div className="doodle-guesses">{players.filter(p => p.id !== currentDrawer?.id).map(p => {
            const result = correctGuesses.find(item => item.playerId === p.id);
            return <div className={`doodle-guess-row ${result ? "guessed-correctly" : ""}`} key={p.id}><span className="avatar">{p.name.slice(0, 1).toUpperCase()}</span><div><strong>{p.name}</strong><small>{result ? `✓ Guessed correctly · ${result.timeTakenSeconds}s` : "Not guessed yet"}</small></div>{result && <span className="guess-correct-mark">✓</span>}</div>;
          })}</div>
        </aside>
      </div>
    </>}

    {phase === "revealed" && <div className="doodle-round-result"><h3>The word was <span>{game.revealedWord}</span></h3><p>{correctGuesses.length} of {allGuessers} players guessed correctly.</p><div className="round-times">{game.guesses?.filter(g => g.correct).sort((a, b) => a.timeTakenSeconds - b.timeTakenSeconds).map(g => <span key={g.playerId}>{g.name} · {g.timeTakenSeconds}s</span>)}</div>{correctGuesses.length === 0 && <p>No correct guesses this round.</p>}{isHost && <button className="primary" onClick={() => socket.emit("doodle:host-next", { code, hostToken })}>{isLastPlayer ? "Finish game" : "Next player →"}</button>}</div>}

    {phase === "finished" && <div className="doodle-round-result"><h2>Game completed!</h2><p>Everyone has had a drawing turn. Great game!</p>{isHost ? <button className="primary" onClick={() => socket.emit("doodle:host-restart", { code, hostToken })}>Start next game →</button> : <p className="tiny muted">The host can start the next game.</p>}</div>}
  </div>;
}
