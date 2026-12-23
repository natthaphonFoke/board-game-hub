import React, { useEffect, useRef } from 'react';
import { PLAYER_COLOR_MAP } from '../constants/cards';

export default function LeftSidebar({ gameState }) {
  const logEndRef = useRef(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [gameState?.actionLog?.length]);

  if (!gameState) return null;

  return (
    <aside className="flex flex-col gap-2.5 h-full min-h-0">
      {/* Players List */}
      <div className="brass-panel rounded-2xl p-2.5 flex flex-col gap-2 shrink-0">
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300/85">
            ผู้เล่น ({gameState.players.length})
          </span>
          {gameState.isFinalRound && (
            <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-black tracking-wide animate-pulse">
              FINAL ROUND
            </span>
          )}
        </div>

        <div className="space-y-1.5">
          {gameState.players.map((p) => {
            const pc = PLAYER_COLOR_MAP[p.color];
            const isCurrent = gameState.phase === 'PLAYING' && gameState.currentPlayerId === p.id;
            const isMe = p.id === gameState.viewerId;
            const lowTrains = p.trainsLeft <= 5;
            const triggerTrains = p.trainsLeft <= 2;

            return (
              <div
                key={p.id}
                className={[
                  'rounded-xl px-2.5 py-2 border transition-all duration-200',
                  isCurrent
                    ? 'bg-amber-500/15 border-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.28)]'
                    : 'bg-black/35 border-amber-500/20',
                ].join(' ')}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/70 shadow-sm"
                      style={{ backgroundColor: pc?.fill || '#888' }}
                    />
                    <span className="font-bold text-xs text-stone-100 truncate">
                      {p.name}
                      {isMe && <span className="text-amber-300 ml-1">(คุณ)</span>}
                    </span>
                    <span
                      title={p.connected ? 'ออนไลน์' : 'ออฟไลน์'}
                      className={[
                        'w-2 h-2 rounded-full shrink-0',
                        p.connected ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]' : 'bg-red-500',
                      ].join(' ')}
                    />
                  </div>
                  <div className="font-mono text-sm font-black text-amber-200 shrink-0">
                    {p.score} <span className="text-[10px] font-semibold text-amber-300/75">pts</span>
                  </div>
                </div>

                <div className="mt-1.5 flex items-center justify-between text-[11px] text-stone-300">
                  <span
                    className={[
                      'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-bold',
                      triggerTrains
                        ? 'bg-red-600/90 text-white animate-pulse'
                        : lowTrains
                        ? 'bg-red-950/90 text-red-200 border border-red-500/60 animate-pulse'
                        : 'bg-stone-900/70 text-stone-200',
                    ].join(' ')}
                  >
                    🚂 {p.trainsLeft}
                    {triggerTrains && <span className="text-[9px] ml-0.5">FINAL</span>}
                  </span>

                  <div className="flex items-center gap-2.5 font-semibold text-stone-300/90">
                    <span title="การ์ดรถไฟในมือ">🃏 {p.handCount}</span>
                    <span title="ตั๋วภารกิจในมือ">🎟️ {p.ticketCount}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Compact Action Log */}
      <div className="brass-panel rounded-2xl p-2.5 flex-1 min-h-0 flex flex-col">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300/85 px-1 mb-1.5 shrink-0">
          บันทึกการเดินเกม
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1 text-[11.5px] leading-snug">
          {(gameState.actionLog || []).map((entry) => {
            const toneClass =
              entry.type === 'claim'
                ? 'border-l-amber-400 bg-amber-500/10 text-amber-100'
                : entry.type === 'flush'
                ? 'border-l-fuchsia-400 bg-fuchsia-500/10 text-fuchsia-200'
                : entry.type === 'final_round'
                ? 'border-l-red-500 bg-red-500/15 text-red-200 font-bold'
                : entry.type === 'winner'
                ? 'border-l-yellow-300 bg-yellow-500/15 text-yellow-200 font-bold'
                : 'border-l-stone-600 bg-black/25 text-stone-300';

            return (
              <div key={entry.id} className={`pl-2 pr-1.5 py-1 rounded-r-lg border-l-2 ${toneClass}`}>
                {entry.text}
              </div>
            );
          })}
          <div ref={logEndRef} />
        </div>
      </div>
    </aside>
  );
}
