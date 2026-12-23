import React, { useEffect, useRef } from 'react';
import { PLAYER_COLOR_MAP } from '../constants/cards';

export default function LeftSidebar({ gameState }) {
  const logEndRef = useRef(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [gameState?.actionLog?.length]);

  if (!gameState) return null;

  return (
    <aside className="flex flex-col gap-2 h-full min-h-0">
      {/* Compact Players List */}
      <div className="brass-panel rounded-2xl p-2 space-y-1.5 shrink-0">
        {gameState.players.map((p) => {
          const pc = PLAYER_COLOR_MAP[p.color];
          const isCurrent = gameState.phase === 'PLAYING' && gameState.currentPlayerId === p.id;
          const lowTrains = p.trainsLeft <= 5;
          const triggerTrains = p.trainsLeft <= 2;

          return (
            <div
              key={p.id}
              className={[
                'rounded-xl px-2.5 py-2 border transition-all duration-200',
                isCurrent
                  ? 'bg-amber-500/15 border-amber-300 shadow-[0_0_14px_rgba(251,191,36,0.25)]'
                  : 'bg-black/35 border-amber-500/20',
              ].join(' ')}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-3 h-3 rounded-full shrink-0 border border-white/70"
                    style={{ backgroundColor: pc?.fill || '#888' }}
                  />
                  <span className="font-bold text-xs text-stone-100 truncate">{p.name}</span>
                  <span
                    className={[
                      'w-1.5 h-1.5 rounded-full shrink-0',
                      p.connected ? 'bg-emerald-400' : 'bg-red-500',
                    ].join(' ')}
                  />
                </div>
                <span className="font-mono text-sm font-black text-amber-200 shrink-0">
                  {p.score}
                </span>
              </div>

              <div className="mt-1 flex items-center justify-between text-[11px] font-bold text-stone-300">
                <span
                  className={[
                    'px-1.5 py-0.5 rounded-md',
                    triggerTrains
                      ? 'bg-red-600 text-white animate-pulse'
                      : lowTrains
                      ? 'bg-red-950 text-red-200 border border-red-500/60 animate-pulse'
                      : 'bg-stone-900/70 text-stone-200',
                  ].join(' ')}
                >
                  🚂 {p.trainsLeft}
                </span>
                <div className="flex items-center gap-2 text-stone-300/90">
                  <span>🃏 {p.handCount}</span>
                  <span>🎟️ {p.ticketCount}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Compact Log */}
      <div className="brass-panel rounded-2xl p-2 flex-1 min-h-0 flex flex-col">
        <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-1 text-[11px] leading-snug">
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
                : 'border-l-stone-600 bg-black/20 text-stone-300';

            return (
              <div key={entry.id} className={`pl-2 pr-1.5 py-1 rounded-r-md border-l-2 ${toneClass}`}>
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
