import React from 'react';
import { CARD_IMAGES, CARD_TYPE_MAP } from '../constants/cards';

export default function RightSidebar({
  gameState,
  busy,
  flushBannerVisible,
  onDrawFaceUp,
  onDrawBlind,
  onDrawTickets,
}) {
  if (!gameState) return null;

  const isMyTurn = gameState.isMyTurn;
  const sub = gameState.turnSubState;
  const canDrawTickets = isMyTurn && sub === 'IDLE' && gameState.ticketDeckCount > 0 && !busy;
  const canDrawBlind =
    isMyTurn &&
    (sub === 'IDLE' || sub === 'DRAWING_SECOND_CARD') &&
    (gameState.trainDeckCount > 0 || gameState.discardPileCount > 0) &&
    !busy;
  const isSecondDraw = isMyTurn && sub === 'DRAWING_SECOND_CARD';

  return (
    <aside className="flex flex-col gap-2 h-full min-h-0">
      {/* Top: Compact Destination Tickets Deck */}
      <button
        type="button"
        disabled={!canDrawTickets}
        onClick={onDrawTickets}
        className={[
          'brass-panel rounded-2xl px-3 py-2.5 flex items-center justify-between gap-2 transition shrink-0',
          canDrawTickets
            ? 'hover:border-amber-300 hover:bg-amber-500/10 cursor-pointer'
            : 'opacity-50 cursor-not-allowed',
        ].join(' ')}
      >
        <span className="text-xs font-extrabold text-amber-100">🎟️ จั่วตั๋ว</span>
        <span className="px-2 py-0.5 rounded-lg bg-black/50 border border-amber-500/40 font-mono text-sm font-black text-amber-200">
          {gameState.ticketDeckCount}
        </span>
      </button>

      {/* Middle: 5 Face-Up Illustrated Train Cards */}
      <div className="brass-panel rounded-2xl p-2 flex-1 min-h-0 flex flex-col gap-1.5">
        {flushBannerVisible && (
          <div className="px-2 py-1 rounded-lg bg-fuchsia-950/90 border border-fuchsia-400/60 text-fuchsia-200 text-[11px] font-bold text-center animate-pulse shrink-0">
            🌈 ล้างแผง 3 หัวรถจักร
          </div>
        )}

        <div className="flex-1 min-h-0 flex flex-col justify-between gap-1.5 overflow-y-auto px-0.5 py-0.5">
          {gameState.faceUpCards.map((colorId, slotIdx) => {
            if (!colorId) {
              return (
                <div
                  key={`empty-${slotIdx}`}
                  className="flex-1 min-h-[68px] rounded-xl border border-dashed border-stone-700 bg-black/25 flex items-center justify-center text-xs text-stone-500"
                >
                  —
                </div>
              );
            }

            const info = CARD_TYPE_MAP[colorId];
            const isWild = colorId === 'wild';
            const blockedSecondWild = isSecondDraw && isWild;
            const clickable =
              isMyTurn &&
              (sub === 'IDLE' || sub === 'DRAWING_SECOND_CARD') &&
              !blockedSecondWild &&
              !busy;

            return (
              <button
                key={`slot-${slotIdx}-${colorId}-${gameState.version}`}
                type="button"
                disabled={!clickable}
                onClick={() => onDrawFaceUp(slotIdx)}
                title={blockedSecondWild ? 'ห้ามหยิบหัวรถจักรเป็นใบที่ 2' : info?.labelTh}
                className={[
                  'animate-card-in relative flex-1 min-h-[70px] w-full rounded-xl overflow-hidden transition-all shadow-md bg-black/30',
                  clickable
                    ? 'hover:scale-[1.03] hover:ring-2 hover:ring-amber-300 cursor-pointer'
                    : 'opacity-45 cursor-not-allowed grayscale-[40%]',
                ].join(' ')}
              >
                <img
                  src={info?.image}
                  alt={info?.labelTh || colorId}
                  draggable={false}
                  className="w-full h-full object-contain block"
                />

                {blockedSecondWild && (
                  <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                    <span className="px-2 py-0.5 rounded-md bg-red-950/95 border border-red-400/70 text-red-100 text-[10px] font-extrabold">
                      🔒 ห้ามใบที่ 2
                    </span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom: Illustrated Card Back Blind Deck + Compact Discard */}
      <div className="grid grid-cols-[1fr_auto] gap-2 shrink-0 items-stretch">
        <button
          type="button"
          disabled={!canDrawBlind}
          onClick={onDrawBlind}
          title="จั่วสุ่มจากกอง"
          className={[
            'relative rounded-xl overflow-hidden border border-amber-500/40 h-[64px] transition shadow-md',
            canDrawBlind
              ? 'hover:ring-2 hover:ring-amber-300 hover:scale-[1.02] cursor-pointer'
              : 'opacity-45 cursor-not-allowed grayscale-[35%]',
          ].join(' ')}
        >
          <img
            src={CARD_IMAGES.card_back}
            alt="กองจั่ว"
            draggable={false}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
            <span className="px-2.5 py-0.5 rounded-full bg-[#1a120b]/90 border border-amber-300/80 font-mono text-sm font-black text-amber-100 shadow">
              {gameState.trainDeckCount}
            </span>
          </div>
        </button>

        <div
          title="กองทิ้ง"
          className="brass-panel rounded-xl px-3 flex flex-col items-center justify-center min-w-[58px]"
        >
          <span className="text-[10px] text-stone-400 font-bold">ทิ้ง</span>
          <span className="font-mono text-base font-black text-stone-200 leading-tight">
            {gameState.discardPileCount}
          </span>
        </div>
      </div>
    </aside>
  );
}
