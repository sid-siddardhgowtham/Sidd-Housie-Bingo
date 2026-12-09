import React, { useEffect, useMemo, useState } from "react";
import { io } from "socket.io-client";

const socket = io("/", { autoConnect: false });
const emptyRoom = { players: [], calledNumbers: [], status: "waiting", interval: 6, currentNumber: null, winner: null, claims: {}, gameType: "bingo", maxNumber: 100 };
function makeLocalMarkKey(code, playerId) { return `party-marks-${code}-${playerId}`; }
const housiePrizes = [
  ["earlyFive", "Early Five"], ["topLine", "Top Line"], ["middleLine", "Middle Line"],
  ["bottomLine", "Bottom Line"], ["fullHouse", "Full House"]
];

export default function App() {
  const [screen, setScreen] = useState("home");
  const [role, setRole] = useState(null);
  const [name, setName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [gameType, setGameType] = useState("bingo");
  const [room, setRoom] = useState(emptyRoom);
  const [code, setCode] = useState("");
  const [playerId, setPlayerId] = useState("");
  const [hostToken, setHostToken] = useState("");
  const [card, setCard] = useState([]);
  const [manualMarks, setManualMarks] = useState([]);
  const [sound, setSound] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const onJoined = data => {
      setRole(data.role); setCode(data.code); setPlayerId(data.playerId);
      setHostToken(data.hostToken || ""); setCard(data.card); setRoom(data.room);
      setManualMarks([]); setError(""); setNotice(""); setScreen("game");
    };
    const onUpdate = data => setRoom(data);
    const onError = message => setError(message);
    const onCard = data => { setCard(data.card); setManualMarks([]); };
    const onReset = data => setNotice(data.message);
    const onWinner = winner => { setRoom(prev => ({ ...prev, winner, status: "finished" })); setNotice(`${winner.name} won the game!`); };
    const onHousieClaim = claim => setNotice(`${claim.name} claimed ${housiePrizes.find(([key]) => key === claim.claimType)?.[1] || "a prize"}!`);
    const onClosed = message => { setError(message); leaveRoom(); };
    const onNumber = ({ number }) => {
      if (sound && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(String(number));
        utterance.rate = 0.9;
        window.speechSynthesis.speak(utterance);
      }
    };
    socket.on("room:joined", onJoined); socket.on("room:update", onUpdate);
    socket.on("app:error", onError); socket.on("card:update", onCard);
    socket.on("game:reset", onReset); socket.on("game:winner", onWinner);
    socket.on("housie:claim", onHousieClaim); socket.on("room:closed", onClosed);
    socket.on("number:called", onNumber);
    return () => {
      socket.off("room:joined", onJoined); socket.off("room:update", onUpdate);
      socket.off("app:error", onError); socket.off("card:update", onCard);
      socket.off("game:reset", onReset); socket.off("game:winner", onWinner);
      socket.off("housie:claim", onHousieClaim); socket.off("room:closed", onClosed);
      socket.off("number:called", onNumber);
    };
  }, [sound]);

  useEffect(() => {
    if (!code || !playerId) return;
    try { setManualMarks(JSON.parse(localStorage.getItem(makeLocalMarkKey(code, playerId)) || "[]")); }
    catch { setManualMarks([]); }
  }, [code, playerId]);

  const calledSet = useMemo(() => new Set(room.calledNumbers || []), [room.calledNumbers]);
  function connect() {
    setError("");
    if (!name.trim()) { setError("Please enter your name."); return false; }
    if (!socket.connected) socket.connect();
    return true;
  }
  function createRoom() { if (connect()) socket.emit("room:create", { name, gameType }); }
  function joinRoom() {
    if (!connect()) return;
    if (!/^\d{6}$/.test(joinCode.trim())) { setError("Enter the six-digit room passcode."); return; }
    socket.emit("room:join", { name, code: joinCode.trim() });
  }
  function hostAction(event, extra = {}) { socket.emit(event, { code, hostToken, ...extra }); }
  function toggleMark(value) {
    // Players may only mark a number after the caller has announced it.
    // Announcing a number never marks it automatically; the player must tap it.
    if (value === "FREE" || value == null || !calledSet.has(value)) return;
    setManualMarks(prev => {
      const next = prev.includes(value) ? prev.filter(n => n !== value) : [...prev, value];
      localStorage.setItem(makeLocalMarkKey(code, playerId), JSON.stringify(next));
      return next;
    });
  }
  // Only the player's own manual selection is shown as marked.
  function isMarked(value) { return value === "FREE" || manualMarks.includes(value); }
  function leaveRoom() {
    if (socket.connected) socket.disconnect();
    setScreen("home"); setRole(null); setCode(""); setPlayerId(""); setHostToken("");
    setRoom(emptyRoom); setCard([]); setManualMarks([]);
  }
  async function copyInvite() {
    const url = window.location.origin;
    try { await navigator.clipboard.writeText(`Join my ${gameTitle} game: ${url}\nRoom passcode: ${code}`); setNotice("Invite link and passcode copied!"); }
    catch { setNotice(`Share this website: ${url} | Room passcode: ${code}`); }
  }
  const isHost = role === "host";
  const isHousie = room.gameType === "housie";
  const gameTitle = isHousie ? "Housie" : "Bingo";

  if (screen === "home") return (
    <main className="page">
      <header className="brand home-brand"><div className="brand-icon">S</div><div><h1>Sidd</h1></div></header>
      <section className="game-picker">
        <button type="button" className={`game-choice ${gameType === "housie" ? "selected" : ""}`} onClick={() => setGameType("housie")}>
          <span className="choice-icon">H</span><strong>Housie</strong>
        </button>
        <button type="button" className={`game-choice ${gameType === "bingo" ? "selected" : ""}`} onClick={() => setGameType("bingo")}>
          <span className="choice-icon">B</span><strong>Bingo</strong>
        </button>
      </section>
      <section className="entry-grid">
        <div className="panel">
          <div className="panel-icon host-icon">♛</div><h3>Create a room</h3>
          <label>Your name</label>
          <input value={name} onChange={e=>setName(e.target.value)} placeholder="Enter host name" maxLength={20}/>
          <button className="primary full" onClick={createRoom}>Create {gameType === "housie" ? "Housie" : "Bingo"} room <span>→</span></button>
        </div>
        <div className="panel">
          <div className="panel-icon player-icon">♟</div><h3>Join a room</h3>
          <label>Your name</label>
          <input value={name} onChange={e=>setName(e.target.value)} placeholder="Enter player name" maxLength={20}/>
          <label>Room passcode</label>
          <input value={joinCode} onChange={e=>setJoinCode(e.target.value.replace(/\D/g,"").slice(0,6))} placeholder="6-digit passcode" inputMode="numeric" maxLength={6}/>
          <button className="secondary full" onClick={joinRoom}>Join game <span>→</span></button>
        </div>
      </section>
      {error && <div className="toast error">{error}</div>}
    </main>
  );

  return (
    <main className="page game-page">
      <header className="topbar">
        <div className="brand small"><div className="brand-icon">{isHousie ? "H" : "B"}</div><div><h1>{gameTitle} Party</h1><p>Room {code}</p></div></div>
        <div className="top-actions"><span className={`status ${room.status}`}>{room.status}</span><button className="ghost" onClick={leaveRoom}>Leave</button></div>
      </header>
      {isHost && <section className="host-banner">
        <div><span className="eyebrow">HOST CONTROL ROOM · {gameTitle.toUpperCase()}</span><h2>Your room is ready</h2><p>Share the code with your friends so they can join.</p></div>
        <div className="passcode"><span>ROOM PASSCODE</span><strong>{code}</strong><button onClick={copyInvite}>Copy invite ↗</button></div>
      </section>}

      <div className="game-layout">
        <section className="main-column">
          <div className="panel current-panel">
            <div className="section-heading"><div><span className="eyebrow">LIVE CALLER · {gameTitle.toUpperCase()}</span><h3>{isHost ? "Current number" : "Latest called number"}</h3></div><span className="live-dot">{room.status === "running" ? "● LIVE" : "● " + room.status.toUpperCase()}</span></div>
            <div className="current-number">{room.currentNumber ?? "—"}</div>
            <p className="muted center">{room.calledNumbers.length} of {room.maxNumber} numbers called</p>
            {isHost && <div className="host-controls">
              <div className="interval-control"><label htmlFor="interval">Call interval</label><select id="interval" value={room.interval} onChange={e=>hostAction("host:set-interval",{interval:Number(e.target.value)})}>{[5,6,7,8,9,10].map(n=><option key={n} value={n}>{n} seconds</option>)}</select></div>
              <div className="control-buttons">
                {room.status === "waiting" && <button className="primary" onClick={()=>hostAction("host:start")}>▶ Start game</button>}
                {(room.status === "running" || room.status === "paused") && <button className="primary" onClick={()=>hostAction(room.status === "running" ? "host:pause" : "host:resume")}>{room.status === "running" ? "Ⅱ Pause" : "▶ Continue"}</button>}
                <button className="outline" onClick={()=>{if(window.confirm("Reset the game and deal new cards to everyone?")) hostAction("host:reset");}}>↻ Reset</button>
              </div>
            </div>}
            {!isHost && <div className="player-message">{room.status === "waiting" ? "You're in! Waiting for the host to start." : room.status === "paused" ? "The host has paused the game." : room.status === "finished" ? "This game has finished." : "Watch the numbers and mark your ticket."}</div>}
          </div>

          <div className="panel">
            <div className="section-heading"><div><span className="eyebrow">YOUR {isHousie ? "TICKET" : "CARD"}</span><h3>{isHost ? `Host ${gameTitle} ${isHousie ? "ticket" : "card"}` : `Your ${gameTitle} ${isHousie ? "ticket" : "card"}`}</h3></div><span className="small-muted">Tap to mark</span></div>
            {isHousie ? <HousieCard card={card} isMarked={isMarked} onToggle={toggleMark}/> : <BingoCard card={card} isMarked={isMarked} onToggle={toggleMark}/>}
            <div className="card-legend"><span><i className="legend-called"/> Called numbers can be marked</span><span><i className="legend-manual"/> Your mark</span>{!isHousie && <span><i className="legend-free"/> Free space</span>}</div>
            {isHousie ? <div className="housie-claims">
              <h4>Claim your prize</h4>
              <div className="claim-grid">{housiePrizes.map(([key, label]) => <button key={key} className="outline claim-button" disabled={!!room.claims?.[key] || room.status === "waiting"} onClick={() => socket.emit("player:claim-housie", { code, claimType: key })}>{room.claims?.[key] ? `${label}: ${room.claims[key].name}` : label}</button>)}</div>
              <p className="tiny muted">The server checks each claim against your ticket and the numbers called.</p>
            </div> : <>
              <button className="bingo-button" disabled={!!room.winner || room.calledNumbers.length === 0} onClick={()=>socket.emit("player:claim-bingo",{code})}>BINGO! Claim your win</button>
              <p className="tiny muted">Bingo is checked automatically for a complete row, column or diagonal.</p>
            </>}
          </div>

          <div className="panel">
            <div className="section-heading"><div><span className="eyebrow">NUMBER HISTORY</span><h3>Numbers called</h3></div><strong className="count-pill">{room.calledNumbers.length}</strong></div>
            {room.calledNumbers.length ? <div className="called-grid">{room.calledNumbers.map((n,i)=><span key={`${n}-${i}`} className={i===room.calledNumbers.length-1?"latest":""}>{n}</span>)}</div> : <p className="empty-state">No numbers called yet. The host will start the game shortly.</p>}
          </div>
        </section>

        <aside className="side-column">
          <div className="panel players-panel">
            <div className="section-heading"><div><span className="eyebrow">ROOM MEMBERS</span><h3>Players</h3></div><strong className="count-pill">{room.players.length}/10</strong></div>
            <div className="player-list">{room.players.map(p=><div className="player-row" key={p.id}><span className="avatar">{p.name.slice(0,1).toUpperCase()}</span><div><strong>{p.name}</strong><small>{p.isHost ? "Room host" : "Player"}</small></div>{p.isHost && <span className="crown">♛</span>}</div>)}</div>
            {isHost && <p className="tiny muted">The host can also play with their own card.</p>}
          </div>
          {isHousie && <div className="panel"><span className="eyebrow">HOUSIE PRIZE BOARD</span><div className="prize-list">{housiePrizes.map(([key,label])=><div key={key}><span>{label}</span><strong>{room.claims?.[key]?.name || "—"}</strong></div>)}</div></div>}
          <div className="panel sound-panel"><div><strong>Voice announcements</strong><p className="tiny muted">Speak each called number on this device.</p></div><label className="switch"><input type="checkbox" checked={sound} onChange={e=>setSound(e.target.checked)}/><span/></label></div>
          {room.winner && <div className="winner-panel"><div className="winner-cup">🏆</div><span className="eyebrow">{isHousie ? "FULL HOUSE WINNER" : "BINGO WINNER"}</span><h3>{room.winner.name}</h3><p>Congratulations!</p></div>}
          {notice && <div className="toast">{notice}</div>}{error && <div className="toast error">{error}</div>}
        </aside>
      </div>
      <footer className="game-footer">Sidd · Have fun and play fair.</footer>
    </main>
  );
}

function BingoCard({ card, isMarked, onToggle }) {
  if (!card?.length) return <div className="empty-state">Preparing your Bingo card…</div>;
  return <div className="bingo-card">{["B","I","N","G","O"].map(letter=><div className="bingo-head" key={letter}>{letter}</div>)}{card.flatMap((row,r)=>row.map((value,c)=><button key={`${r}-${c}`} onClick={()=>onToggle(value)} className={`bingo-cell ${value==="FREE"?"free":""} ${isMarked(value)?"marked":""}`} disabled={value==="FREE"}>{value}</button>))}</div>;
}

function HousieCard({ card, isMarked, onToggle }) {
  if (!card?.length) return <div className="empty-state">Preparing your Housie ticket…</div>;
  return <div className="housie-ticket">{card.flatMap((row,r)=>row.map((value,c)=><button key={`${r}-${c}`} onClick={()=>onToggle(value)} className={`housie-cell ${value == null ? "blank" : ""} ${isMarked(value) ? "marked" : ""}`} disabled={value == null}>{value ?? ""}</button>))}</div>;
}
