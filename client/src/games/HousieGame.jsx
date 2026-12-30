import React from "react";

const prizes = [
  ["earlyFive", "Early Five"], ["topLine", "Top Line"], ["middleLine", "Middle Line"],
  ["bottomLine", "Bottom Line"], ["fullHouse", "Full House"]
];

export default function HousieGame({ room, card, isMarked, onToggle, socket, code }) {
  if (!card?.length) return <div className="empty-state">Preparing your Housie ticket…</div>;
  return <>
    <div className="section-heading"><div><span className="eyebrow">YOUR HOUSIE TICKET</span><h3>Tap called numbers to mark</h3></div></div>
    <div className="housie-ticket">{card.flatMap((row,r)=>row.map((value,c)=><button key={`${r}-${c}`} onClick={()=>onToggle(value)} className={`housie-cell ${value == null ? "blank" : ""} ${isMarked(value) ? "marked" : ""}`} disabled={value == null}>{value ?? ""}</button>))}</div>
    <div className="housie-claims"><h4>Claim your prize</h4><div className="claim-grid">{prizes.map(([key,label])=><button key={key} className="outline claim-button" disabled={!!room.claims?.[key] || room.status === "waiting"} onClick={() => socket.emit("player:claim-housie", { code, claimType: key })}>{room.claims?.[key] ? `${label}: ${room.claims[key].name}` : label}</button>)}</div><p className="tiny muted">The server checks each claim against your ticket and the numbers called.</p></div>
  </>;
}
