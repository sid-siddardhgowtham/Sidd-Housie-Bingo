import React from "react";

export default function BingoGame({ room, card, isMarked, onToggle, socket, code }) {
  if (!card?.length) return <div className="empty-state">Preparing your Bingo card…</div>;
  return <>
    <div className="section-heading"><div><span className="eyebrow">YOUR BINGO CARD</span><h3>Tap called numbers to mark</h3></div></div>
    <div className="bingo-card">{["B","I","N","G","O"].map(letter=><div className="bingo-head" key={letter}>{letter}</div>)}{card.flatMap((row,r)=>row.map((value,c)=><button key={`${r}-${c}`} onClick={()=>onToggle(value)} className={`bingo-cell ${value==="FREE"?"free":""} ${isMarked(value)?"marked":""}`} disabled={value==="FREE"}>{value}</button>))}</div>
    <div className="card-legend"><span><i className="legend-called"/> Called numbers can be marked</span><span><i className="legend-manual"/> Your mark</span><span><i className="legend-free"/> Free space</span></div>
    <button className="bingo-button" disabled={!!room.winner || room.calledNumbers.length===0} onClick={()=>socket.emit("player:claim-bingo",{code})}>BINGO! Claim your win</button>
    <p className="tiny muted">Bingo is checked automatically for a complete row, column or diagonal.</p>
  </>;
}
