import React, { useEffect, useMemo, useState } from "react";
import { io } from "socket.io-client";
import { GAME_LIST, GAME_REGISTRY } from "./config/gameRegistry.js";

const socket = io("/", { autoConnect: false });
const emptyRoom = { players: [], calledNumbers: [], status: "waiting", interval: 6, currentNumber: null, winner: null, claims: {}, gameType: "bingo", maxNumber: 100, doodle: null };
function makeLocalMarkKey(code, playerId) { return `party-marks-${code}-${playerId}`; }
const housiePrizes = [["earlyFive", "Early Five"], ["topLine", "Top Line"], ["middleLine", "Middle Line"], ["bottomLine", "Bottom Line"], ["fullHouse", "Full House"]];

export default function App() {
  const [screen, setScreen] = useState("home");
  const [role, setRole] = useState(null);
  const [name, setName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [gameType, setGameType] = useState("housie");
  const [roundTime, setRoundTime] = useState(60);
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
      setRole(data.role); setCode(data.code); setPlayerId(data.playerId); setHostToken(data.hostToken || "");
      setCard(data.card || []); setRoom(data.room); setManualMarks([]); setError(""); setNotice(""); setScreen("game");
    };
    const onUpdate = data => setRoom(data);
    const onError = message => setError(message);
    const onCard = data => { setCard(data.card); setManualMarks([]); };
    const onReset = data => setNotice(data.message);
    const onWinner = winner => { setRoom(prev => ({ ...prev, winner, status: "finished" })); setNotice(`${winner.name} won the game!`); };
    const onHousieClaim = claim => setNotice(`${claim.name} claimed ${housiePrizes.find(([key]) => key === claim.claimType)?.[1] || "a prize"}!`);
    const onClosed = message => { setError(message); setScreen("home"); setRole(null); setCode(""); setRoom(emptyRoom); };
    const onHostChanged = data => { setRole("host"); setHostToken(data.hostToken); setNotice("You are now the room host."); };
    const onRoomLeft = () => { setScreen("home"); setRole(null); setCode(""); setPlayerId(""); setHostToken(""); setRoom(emptyRoom); setCard([]); setManualMarks([]); };
    const onNumber = ({ number }) => {
      if (sound && "speechSynthesis" in window) { window.speechSynthesis.cancel(); const utterance = new SpeechSynthesisUtterance(String(number)); utterance.rate = 0.9; window.speechSynthesis.speak(utterance); }
    };
    socket.on("room:joined", onJoined); socket.on("room:update", onUpdate); socket.on("app:error", onError);
    socket.on("card:update", onCard); socket.on("game:reset", onReset); socket.on("game:winner", onWinner);
    socket.on("housie:claim", onHousieClaim); socket.on("room:closed", onClosed); socket.on("number:called", onNumber);
    socket.on("room:host-changed", onHostChanged); socket.on("room:left", onRoomLeft);
    return () => {
      socket.off("room:joined", onJoined); socket.off("room:update", onUpdate); socket.off("app:error", onError);
      socket.off("card:update", onCard); socket.off("game:reset", onReset); socket.off("game:winner", onWinner);
      socket.off("housie:claim", onHousieClaim); socket.off("room:closed", onClosed); socket.off("number:called", onNumber);
      socket.off("room:host-changed", onHostChanged); socket.off("room:left", onRoomLeft);
    };
  }, [sound]);

  useEffect(() => {
    if (!code || !playerId) return;
    try { setManualMarks(JSON.parse(localStorage.getItem(makeLocalMarkKey(code, playerId)) || "[]")); } catch { setManualMarks([]); }
  }, [code, playerId]);

  const calledSet = useMemo(() => new Set(room.calledNumbers || []), [room.calledNumbers]);
  const isHost = room.players?.some(player => player.id === playerId && player.isHost) || role === "host";
  const game = GAME_REGISTRY[room.gameType] || GAME_REGISTRY.bingo;
  const isDoodle = room.gameType === "doodle";
  const isHousie = room.gameType === "housie";

  function connect() {
    setError("");
    if (!name.trim()) { setError("Please enter your name."); return false; }
    if (!socket.connected) socket.connect();
    return true;
  }
  function createRoom() { if (connect()) socket.emit("room:create", { name, gameType, roundTime }); }
  function joinRoom() {
    if (!connect()) return;
    if (!/^\d{6}$/.test(joinCode.trim())) { setError("Enter the six-digit room passcode."); return; }
    socket.emit("room:join", { name, code: joinCode.trim() });
  }
  function hostAction(event, extra = {}) { socket.emit(event, { code, hostToken, ...extra }); }
  function toggleMark(value) {
    if (value === "FREE" || value == null || !calledSet.has(value)) return;
    setManualMarks(prev => { const next = prev.includes(value) ? prev.filter(n => n !== value) : [...prev, value]; localStorage.setItem(makeLocalMarkKey(code, playerId), JSON.stringify(next)); return next; });
  }
  function isMarked(value) { return value === "FREE" || manualMarks.includes(value); }
  function leaveRoom() {
    if (socket.connected && code) socket.emit("room:leave", { code });
    if (socket.connected) socket.disconnect();
    setScreen("home"); setRole(null); setCode(""); setPlayerId(""); setHostToken(""); setRoom(emptyRoom); setCard([]); setManualMarks([]);
  }
  async function copyInvite() {
    const url = window.location.origin;
    try { await navigator.clipboard.writeText(`Join my ${game.title} game: ${url}\nRoom passcode: ${code}`); setNotice("Invite link and passcode copied!"); }
    catch { setNotice(`Share this website: ${url} | Room passcode: ${code}`); }
  }

  if (screen === "home") return <main className="page home-page">
<header className="brand home-brand">
  <div>
    <h1>GAME BOX</h1>
    <p>© Siddardh Gowtham</p>
  </div>
</header>
    <section className="home-intro"><span className="eyebrow">PLAY TOGETHER · HAVE FUN</span><h2>Pick your <em>game</em></h2><p>Create a room, invite your friends, and let the games begin.</p></section>
    <section className="game-picker game-picker-three">{GAME_LIST.map(item=><button type="button" key={item.id} className={`game-choice game-choice-${item.id} ${gameType===item.id?"selected":""}`} onClick={()=>setGameType(item.id)}><span className={`choice-icon icon-${item.id}`}>
                                                                                                                                                                                                                                          {item.id === "housie" && (
                                                                                                                                                                                                                                            <svg viewBox="0 0 100 75" fill="none">
                                                                                                                                                                                                                                              <path d="M12 17 L80 5 L91 55 L23 68 L12 17Z"
                                                                                                                                                                                                                                                stroke="#FF922E" strokeWidth="5" strokeLinejoin="round"/>
                                                                                                                                                                                                                                              <path d="M20 24 L74 14 L82 51 L28 61 Z"
                                                                                                                                                                                                                                                stroke="#FF922E" strokeWidth="2.5"/>
                                                                                                                                                                                                                                              <text x="50" y="44" textAnchor="middle"
                                                                                                                                                                                                                                                fill="#FFAD45" fontSize="14" fontWeight="900"
                                                                                                                                                                                                                                                transform="rotate(-10 50 44)">HOUSIE</text>
                                                                                                                                                                                                                                            </svg>
                                                                                                                                                                                                                                          )}

                                                                                                                                                                                                                                          {item.id === "bingo" && (
                                                                                                                                                                                                                                            <svg viewBox="0 0 100 75" fill="none">
                                                                                                                                                                                                                                              <rect x="13" y="9" width="74" height="57" rx="7"
                                                                                                                                                                                                                                                stroke="#39BDF8" strokeWidth="5"
                                                                                                                                                                                                                                                transform="rotate(-8 50 37)"/>
                                                                                                                                                                                                                                              <text x="50" y="29" textAnchor="middle"
                                                                                                                                                                                                                                                fill="#58CFFF" fontSize="17" fontWeight="900"
                                                                                                                                                                                                                                                transform="rotate(-8 50 29)">BINGO</text>
                                                                                                                                                                                                                                              <g stroke="#39BDF8" strokeWidth="3">
                                                                                                                                                                                                                                                <path d="M24 39 L76 32 M27 52 L79 45 M42 36 L45 57 M60 34 L63 54"/>
                                                                                                                                                                                                                                              </g>
                                                                                                                                                                                                                                            </svg>
                                                                                                                                                                                                                                          )}

                                                                                                                                                                                                                                          {item.id === "doodle" && (
                                                                                                                                                                                                                                            <svg viewBox="0 0 100 75" fill="none">
                                                                                                                                                                                                                                              <path d="M8 60 Q23 45 31 53 Q40 65 52 49"
                                                                                                                                                                                                                                                stroke="#FFD52E" strokeWidth="4"
                                                                                                                                                                                                                                                strokeLinecap="round"/>
                                                                                                                                                                                                                                              <path d="M49 49 L77 13 L88 22 L61 57 L48 62 Z"
                                                                                                                                                                                                                                                stroke="#FFD52E" strokeWidth="4"
                                                                                                                                                                                                                                                strokeLinejoin="round"/>
                                                                                                                                                                                                                                              <path d="M72 20 L82 28"
                                                                                                                                                                                                                                                stroke="#FFD52E" strokeWidth="4"/>
                                                                                                                                                                                                                                            </svg>
                                                                                                                                                                                                                                          )}
                                                                                                                                                                                                                                        </span>
                                                                                                                                                                                                                                        <strong>{item.title}</strong><small>{item.subtitle}</small></button>)}</section>
    <section className="entry-grid">
      <div className="panel"><div className="panel-icon host-icon">♛</div><h3>Create a room</h3><label>Your name</label><input value={name} onChange={e=>setName(e.target.value)} placeholder="Enter host name" maxLength={20}/>
        {gameType === "doodle" && <><label htmlFor="round-time">Drawing time per round</label><select id="round-time" className="home-select" value={roundTime} onChange={e=>setRoundTime(Number(e.target.value))}>{[40,60,90,120].map(n=><option key={n} value={n}>{n} seconds</option>)}</select><p className="tiny muted">Doodle Detective rooms support 2–10 players.</p></>}
        <button className="primary full" onClick={createRoom}>Create {GAME_REGISTRY[gameType].title} room <span>→</span></button></div>
      <div className="panel"><div className="panel-icon player-icon">♟</div><h3>Join a room</h3><label>Your name</label><input value={name} onChange={e=>setName(e.target.value)} placeholder="Enter player name" maxLength={20}/><label>Room passcode</label><input value={joinCode} onChange={e=>setJoinCode(e.target.value.replace(/\D/g,"").slice(0,6))} placeholder="6-digit passcode" inputMode="numeric" maxLength={6}/><button className="secondary full" onClick={joinRoom}>Join game <span>→</span></button></div>
    </section>
    {error && <div className="toast error">{error}</div>}<footer className="game-footer">Siddardh Gowtham · Multiplayer Party Games</footer>
  </main>;

  return <main className="page game-page">
    <header className="topbar"><div className="brand small"><div className="brand-icon">{game.icon}</div><div><h1>{game.title}</h1><p>Room {code}</p></div></div><div className="top-actions"><span className={`status ${room.status}`}>{room.status}</span><button className="ghost" onClick={leaveRoom}>Leave</button></div></header>
    {isHost && <section className="host-banner"><div><span className="eyebrow">HOST CONTROL ROOM · {game.title.toUpperCase()}</span><h2>Your room is ready</h2><p>Share the code with your friends so they can join.</p></div><div className="passcode"><span>ROOM PASSCODE</span><strong>{code}</strong><button onClick={copyInvite}>Copy invite ↗</button></div></section>}

    {isDoodle ? <DoodleRoom room={room} socket={socket} code={code} playerId={playerId} isHost={isHost} hostToken={hostToken} error={error} notice={notice} /> : <LegacyGame room={room} game={game} card={card} isHost={isHost} code={code} socket={socket} isMarked={isMarked} onToggle={toggleMark} hostAction={hostAction} sound={sound} setSound={setSound} notice={notice} error={error} />}
    <footer className="game-footer">Siddardh Gowtham · Have fun and play fair.</footer>
  </main>;
}

function DoodleRoom({ room, socket, code, playerId, isHost, hostToken, error, notice }) {
  const Doodle = GAME_REGISTRY.doodle.component;
  return <><Doodle room={room} socket={socket} code={code} playerId={playerId} isHost={isHost} hostToken={hostToken}/>{notice && <div className="toast">{notice}</div>}{error && <div className="toast error">{error}</div>}</>;
}

function LegacyGame({ room, game, card, isHost, code, socket, isMarked, onToggle, hostAction, sound, setSound, notice, error }) {
  const isHousie = room.gameType === "housie";
  const GameComponent = game.component;
  return <><div className="game-layout"><section className="main-column">
    <div className="panel current-panel"><div className="section-heading"><div><span className="eyebrow">LIVE CALLER · {game.title.toUpperCase()}</span><h3>{isHost ? "Current number" : "Latest called number"}</h3></div><span className="live-dot">{room.status === "running" ? "● LIVE" : "● " + room.status.toUpperCase()}</span></div><div className="current-number">{room.currentNumber ?? "—"}</div><p className="muted center">{room.calledNumbers.length} of {room.maxNumber} numbers called</p>
      {isHost && <div className="host-controls"><div className="interval-control"><label htmlFor="interval">Call interval</label><select id="interval" value={room.interval} onChange={e=>hostAction("host:set-interval",{interval:Number(e.target.value)})}>{[5,6,7,8,9,10].map(n=><option key={n} value={n}>{n} seconds</option>)}</select></div><div className="control-buttons">{room.status === "waiting" && <button className="primary" onClick={()=>hostAction("host:start")}>▶ Start game</button>}{(room.status === "running" || room.status === "paused") && <button className="primary" onClick={()=>hostAction(room.status === "running" ? "host:pause" : "host:resume")}>{room.status === "running" ? "Ⅱ Pause" : "▶ Continue"}</button>}<button className="outline" onClick={()=>{if(window.confirm("Reset the game and deal new cards to everyone?")) hostAction("host:reset");}}>↻ Reset</button></div></div>}
      {!isHost && <div className="player-message">{room.status === "waiting" ? "You're in! Waiting for the host to start." : room.status === "paused" ? "The host has paused the game." : room.status === "finished" ? "This game has finished." : "Watch the numbers and mark your ticket."}</div>}
    </div>
    <div className="panel"><GameComponent room={room} card={card} isMarked={isMarked} onToggle={onToggle} socket={socket} code={code}/></div>
    <div className="panel"><div className="section-heading"><div><span className="eyebrow">NUMBER HISTORY</span><h3>Numbers called</h3></div><strong className="count-pill">{room.calledNumbers.length}</strong></div>{room.calledNumbers.length ? <div className="called-grid">{room.calledNumbers.map((n,i)=><span key={`${n}-${i}`} className={i===room.calledNumbers.length-1?"latest":""}>{n}</span>)}</div> : <p className="empty-state">No numbers called yet. The host will start the game shortly.</p>}</div>
  </section><aside className="side-column"><div className="panel players-panel"><div className="section-heading"><div><span className="eyebrow">ROOM MEMBERS</span><h3>Players</h3></div><strong className="count-pill">{room.players.length}/10</strong></div><div className="player-list">{room.players.map(p=><div className="player-row" key={p.id}><span className="avatar">{p.name.slice(0,1).toUpperCase()}</span><div><strong>{p.name}</strong><small>{p.isHost?"Room host":"Player"}</small></div>{p.isHost&&<span className="crown">♛</span>}</div>)}</div>{isHost&&<p className="tiny muted">The host can also play with their own card.</p>}</div>
    {isHousie && <div className="panel"><span className="eyebrow">HOUSIE PRIZE BOARD</span><div className="prize-list">{housiePrizes.map(([key,label])=><div key={key}><span>{label}</span><strong>{room.claims?.[key]?.name||"—"}</strong></div>)}</div></div>}
    <div className="panel sound-panel"><div><strong>Voice announcements</strong><p className="tiny muted">Speak each called number on this device.</p></div><label className="switch"><input type="checkbox" checked={sound} onChange={e=>setSound(e.target.checked)}/><span/></label></div>
    {room.winner&&<div className="winner-panel"><div className="winner-cup">🏆</div><span className="eyebrow">{isHousie?"FULL HOUSE WINNER":"BINGO WINNER"}</span><h3>{room.winner.name}</h3><p>Congratulations!</p></div>}{notice&&<div className="toast">{notice}</div>}{error&&<div className="toast error">{error}</div>}
  </aside></div></>;
}
