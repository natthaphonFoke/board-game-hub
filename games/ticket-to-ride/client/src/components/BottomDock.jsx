import React, { useState } from 'react';
import { PLAYER_COLOR_MAP, TRAIN_CARD_TYPES } from '../constants/cards';
import { TrainCardMini } from './TrainCardBadge';

export default function BottomDock({
  gameState,
  onHoverTicket,
  onPassForced,
  busy,
}) {
  const [ticketsOpen, setTicketsOpen] = useState(true);

  if (!gameState) return null;
  const me = gameState.players.find((p) => p.id === gameState.viewerId);
  const myColor = me ? PLAYER_COLOR_MAP[me.color] : null;
  const myTickets = gameState.myTickets || [];
  const completedCount = myTickets.filter((t) => t.completed).length;
  const counts = gameState.myHandCounts || {};

  return (
    <footer className="brass-panel rounded-2xl px-3 py-2.5 flex flex-wrap lg:flex-nowrap items-center justify-between gap-3 relative">
      {/* Left: My Status & My Tickets Toggle */}
      <div className="flex items-center gap-3 shrink-0">
        {me && (
          <div className="flex items-center gap-2.5 pr-3 border-r border-amber-500/20">
            <div
              className="w-9 h-9 rounded-xl border-2 border-white/60 shadow-inner flex items-center justify-center font-black text-white text-sm"
              style={{ backgroundColor: myColor?.fill || '#444' }}
            >
              🚂
            </div>
            <div>
              <div className="text-xs font-extrabold text-amber-100 leading-tight">{me.name}</div>
              <div className="text-[11px] text-amber-300/90 font-bold mt-0.5 flex items-center gap-2">
                <span>🏆 {me.score} pts</span>
                <span>•</span>
                <span className={me.trainsLeft <= 5 ? 'text-red-300 animate-pulse' : ''}>
                  🚂 {me.trainsLeft} ตู้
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
              'px-3 py-2 rounded-xl border text-xs font-extrabold flex items-center gap-2 transition cursor-pointer',
              ticketsOpen
                ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                : 'bg-black/40 border-amber-500/35 text-amber-200 hover:bg-amber-500/10',
            ].join(' ')}
          >
            <span>🎟️ ตั๋วของฉัน ({completedCount}/{myTickets.length})</span>
            <span className="text-[10px] opacity-80">{ticketsOpen ? '▼' : '▲'}</span>
          </button>

          {/* Floating Pinnable Tickets Panel above Bottom-Left */}
          {ticketsOpen && myTickets.length > 0 && (
            <div className="absolute bottom-full left-0 mb-2.5 z-30 w-72 sm:w-80 max-h-64 overflow-y-auto brass-panel rounded-2xl p-2.5 space-y-1.5 shadow-2xl">
              <div className="flex items-center justify-between px-1 pb-1 border-b border-amber-500/20">
                <span className="text-[11px] font-extrabold text-amber-300">
                  ตั๋วภารกิจของฉัน (ชี้เพื่อดูบนแผนที่)
                </span>
                <button
                  type="button"
                  onClick={() => setTicketsOpen(false)}
                  className="text-stone-400 hover:text-white text-xs font-bold cursor-pointer"
                >
                  ✕
                </button>
              </div>
              {myTickets.map((t) => (
                <div
                  key={t.id}
                  onMouseEnter={() => onHoverTicket(t)}
                  onMouseLeave={() => onHoverTicket(null)}
                  className={[
                    'px-2.5 py-2 rounded-xl border transition flex items-center justify-between gap-2 cursor-default',
                    t.completed
                      ? 'bg-emerald-950/65 border-emerald-400/60 text-emerald-100'
                      : 'bg-[#2a1f15]/90 border-amber-500/30 hover:border-amber-300 text-amber-100',
                  ].join(' ')}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">
                      {t.cityAName} ⇄ {t.cityBName}
                    </div>
                    <div className="text-[10px] mt-0.5">
                      {t.completed ? (
                        <span className="text-emerald-300 font-extrabold">✓ เชื่อมต่อสำเร็จแล้ว!</span>
                      ) : (
                        <span className="text-amber-300/75">ยังไม่เชื่อมถึงกัน</span>
                      )}
                    </div>
                  </div>
                  <div
                    className={[
                      'px-2 py-1 rounded-lg font-mono text-xs font-black shrink-0',
                      t.completed
                        ? 'bg-emerald-500 text-stone-950'
                        : 'bg-amber-500/20 text-amber-200 border border-amber-400/40',
                    ].join(' ')}
                  >
                    {t.points}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Center: Grouped Train Car Hand (8 Colors + Wild, stacked cleanly) */}
      <div className="flex-1 flex items-center justify-start lg:justify-center gap-1.5 overflow-x-auto py-0.5">
        {TRAIN_CARD_TYPES.map((cardType) => {
          const count = counts[cardType.id] || 0;
          return (
            <div key={cardType.id} className={count === 0 ? 'opacity-30 scale-95 transition' : 'transition'}>
              <TrainCardMini colorId={cardType.id} count={count} compact />
            </div>
          );
        })}
      </div>

      {/* Right: Hand total & Forced Pass button (only shown when server confirms 0 legal actions) */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="text-right hidden sm:block">
          <div className="text-[10px] text-stone-400 uppercase font-bold">การ์ดในมือ</div>
          <div className="font-mono text-base font-black text-amber-200">
            {(gameState.myHand || []).length} <span className="text-xs font-normal text-stone-400">ใบ</span>
          </div>
        </div>

        {gameState.canPassForced && (
          <button
            type="button"
            disabled={busy}
            onClick={onPassForced}
            className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold shadow cursor-pointer"
          >
            ⏭️ ผ่านเทิร์น (สุดวิสัย)
          </button>
        )}
      </div>
    </footer>
  );
}
