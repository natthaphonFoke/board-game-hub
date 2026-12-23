import React, { useState } from 'react';
import { PLAYER_COLOR_MAP, TRAIN_CARD_TYPES } from '../constants/cards';
import { TrainCardThumb } from './TrainCardBadge';

export default function BottomDock({ gameState, onHoverTicket, onPassForced, busy }) {
  const [ticketsOpen, setTicketsOpen] = useState(false);

  if (!gameState) return null;
  const me = gameState.players.find((p) => p.id === gameState.viewerId);
  const myColor = me ? PLAYER_COLOR_MAP[me.color] : null;
  const myTickets = gameState.myTickets || [];
  const completedCount = myTickets.filter((t) => t.completed).length;
  const counts = gameState.myHandCounts || {};

  // Show ONLY cards currently held in hand (count > 0) — never dimmed x0 cards!
  const heldCardTypes = TRAIN_CARD_TYPES.filter((ct) => (counts[ct.id] || 0) > 0);

  return (
    <footer className="brass-panel rounded-2xl px-3 py-2 flex items-center justify-between gap-3 relative">
      {/* Left: Compact My HUD & Tickets Toggle */}
      <div className="flex items-center gap-2.5 shrink-0">
        {me && (
          <div className="flex items-center gap-2 pr-2.5 border-r border-amber-500/20">
            <span
              className="w-8 h-8 rounded-xl border-2 border-white/60 shadow-inner flex items-center justify-center text-sm"
              style={{ backgroundColor: myColor?.fill || '#444' }}
            >
              🚂
            </span>
            <div className="leading-tight">
              <div className="text-xs font-extrabold text-amber-100 max-w-[96px] truncate">{me.name}</div>
              <div className="text-[11px] font-bold text-amber-300 flex items-center gap-2 mt-0.5">
                <span>🏆 {me.score}</span>
                <span className={me.trainsLeft <= 5 ? 'text-red-300 animate-pulse' : ''}>
                  🚂 {me.trainsLeft}
                </span>
              </div>
            </div>
          </div>
        )}

        <div className="relative">
          <button
            type="button"
            onClick={() => setTicketsOpen((v) => !v)}
            className={[
              'px-3 py-2 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 transition cursor-pointer',
              ticketsOpen
                ? 'bg-amber-500/25 border-amber-300 text-amber-100'
                : 'bg-black/40 border-amber-500/35 text-amber-200 hover:bg-amber-500/10',
            ].join(' ')}
          >
            <span>🎟️ {completedCount}/{myTickets.length}</span>
            <span className="text-[10px] opacity-75">{ticketsOpen ? '▼' : '▲'}</span>
          </button>

          {ticketsOpen && myTickets.length > 0 && (
            <div className="absolute bottom-full left-0 mb-2.5 z-30 w-68 sm:w-76 max-h-64 overflow-y-auto brass-panel rounded-2xl p-2 space-y-1.5 shadow-2xl">
              {myTickets.map((t) => (
                <div
                  key={t.id}
                  onMouseEnter={() => onHoverTicket(t)}
                  onMouseLeave={() => onHoverTicket(null)}
                  className={[
                    'px-2.5 py-2 rounded-xl border transition flex items-center justify-between gap-2 cursor-default',
                    t.completed
                      ? 'bg-emerald-950/70 border-emerald-400/65 text-emerald-100'
                      : 'bg-[#2a1f15]/95 border-amber-500/30 hover:border-amber-300 text-amber-100',
                  ].join(' ')}
                >
                  <div className="text-xs font-bold truncate">
                    {t.completed && <span className="text-emerald-300 mr-1">✓</span>}
                    {t.cityAName} – {t.cityBName}
                  </div>
                  <span
                    className={[
                      'px-2 py-0.5 rounded-md font-mono text-xs font-black shrink-0',
                      t.completed
                        ? 'bg-emerald-500 text-stone-950'
                        : 'bg-amber-500/20 text-amber-200 border border-amber-400/40',
                    ].join(' ')}
                  >
                    {t.points}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Center: ONLY Held Train Cards (real illustrated artwork!) */}
      <div className="flex-1 flex items-center justify-start lg:justify-center gap-2.5 overflow-x-auto py-1.5 px-1">
        {heldCardTypes.length === 0 ? (
          <div className="text-xs text-stone-500 font-semibold py-3">ไม่มีการ์ดในมือ</div>
        ) : (
          heldCardTypes.map((cardType) => (
            <TrainCardThumb
              key={cardType.id}
              colorId={cardType.id}
              count={counts[cardType.id]}
              size="md"
            />
          ))
        )}
      </div>

      {/* Right: Total Card Count & Forced Pass */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="px-2.5 py-1.5 rounded-xl bg-black/40 border border-amber-500/25 font-mono text-xs font-black text-amber-200">
          🃏 {(gameState.myHand || []).length}
        </div>

        {gameState.canPassForced && (
          <button
            type="button"
            disabled={busy}
            onClick={onPassForced}
            className="px-3 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold shadow cursor-pointer"
          >
            ⏭️ ผ่าน
          </button>
        )}
      </div>
    </footer>
  );
}
