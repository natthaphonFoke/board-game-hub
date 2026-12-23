import React from 'react';
import { CARD_TYPE_MAP } from '../constants/cards';
import { CarriageSvg } from './TrainCardBadge';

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
    <aside className="flex flex-col gap-2.5 h-full min-h-0">
      {/* Top: Destination Tickets Deck */}
      <button
        type="button"
        disabled={!canDrawTickets}
        onClick={onDrawTickets}
        className={[
          'brass-panel rounded-2xl p-3 text-left transition-all shrink-0',
          canDrawTickets
            ? 'hover:border-amber-300 hover:bg-amber-500/10 cursor-pointer shadow-lg'
            : 'opacity-55 cursor-not-allowed',
        ].join(' ')}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[10px] uppercase tracking-wider font-extrabold text-amber-400">
              Action 3 • ตั๋วภารกิจ
            </div>
            <div className="text-sm font-extrabold text-amber-100 mt-0.5">
              🎟️ จั่วตั๋วภารกิจเพิ่ม
            </div>
            <div className="text-[11px] text-stone-400 mt-0.5">
              จั่ว 3 ใบ (เก็บอย่างน้อย 1 ใบ)
            </div>
          </div>
          <div className="px-2.5 py-1.5 rounded-xl bg-black/50 border border-amber-500/40 text-center shrink-0">
            <div className="font-mono text-lg font-black text-amber-200 leading-none">
              {gameState.ticketDeckCount}
            </div>
            <div className="text-[9px] text-stone-400 mt-0.5">ใบเหลือ</div>
          </div>
        </div>
      </button>

      {/* Middle: 5 Face-Up Train Car Cards */}
      <div className="brass-panel rounded-2xl p-2.5 flex-1 min-h-0 flex flex-col">
        <div className="flex items-center justify-between px-1 mb-2 shrink-0">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300/90">
            แถวการ์ดหงาย (5 ใบ)
          </span>
          {isSecondDraw && (
            <span className="px-2 py-0.5 rounded-full bg-amber-500/25 border border-amber-400/50 text-amber-200 text-[10px] font-bold">
              เลือกใบที่ 2
            </span>
          )}
        </div>

        {/* 3-Locomotive Flush Banner */}
        {flushBannerVisible && (
          <div className="mb-2 px-2.5 py-1.5 rounded-xl bg-fuchsia-950/85 border border-fuchsia-400/60 text-fuchsia-200 text-[11px] font-bold text-center animate-pulse shrink-0">
            🌈 ล้างแผงกลาง! หัวรถจักรครบ 3 ใบ — แจกใหม่ 5 ใบ
          </div>
        )}

        {gameState.flushSuspended && (
          <div className="mb-2 px-2 py-1 rounded-lg bg-stone-900/90 border border-amber-500/30 text-amber-300/90 text-[10px] text-center shrink-0">
            ⚠️ ระงับการล้างแผงชั่วคราว (การ์ดสีปกติเหลือน้อยกว่า 3 ใบ)
          </div>
        )}

        <div className="flex-1 min-h-0 flex flex-col justify-between gap-2 overflow-y-auto pr-0.5">
          {gameState.faceUpCards.map((colorId, slotIdx) => {
            if (!colorId) {
              return (
                <div
                  key={`empty-${slotIdx}`}
                  className="flex-1 min-h-[54px] rounded-xl border border-dashed border-stone-700 bg-black/25 flex items-center justify-center text-xs text-stone-500"
                >
                  ว่าง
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
                style={{
                  background: isWild
                    ? info.fill
                    : `linear-gradient(125deg, ${info.fill} 0%, ${info.dark} 100%)`,
                  borderColor: clickable ? info.border : 'rgba(120,113,108,0.4)',
                  color: info.text,
                }}
                className={[
                  'animate-card-in relative flex-1 min-h-[56px] rounded-xl border-2 px-3 py-1.5 flex items-center justify-between gap-2 transition-all text-left shadow-md',
                  clickable
                    ? 'hover:scale-[1.02] hover:ring-2 hover:ring-amber-300 cursor-pointer'
                    : 'opacity-45 cursor-not-allowed grayscale-[35%]',
                ].join(' ')}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-base font-black leading-none drop-shadow">{info.symbol}</span>
                  <CarriageSvg colorId={colorId} className="w-10 h-6 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold leading-tight truncate drop-shadow-sm">
                      {info.labelTh}
                    </div>
                    <div className="text-[10px] opacity-90 truncate">
                      {blockedSecondWild
                        ? 'เลือกหัวรถจักรเป็นใบที่ 2 ไม่ได้'
                        : isWild
                        ? 'Wild (หยิบแล้วจบเทิร์นทันที)'
                        : info.carType}
                    </div>
                  </div>
                </div>

                {blockedSecondWild && (
                  <span className="px-1.5 py-0.5 rounded bg-black/70 text-red-200 text-[9px] font-bold shrink-0">
                    ล็อก
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom: Blind Train Deck & Discard Pile */}
      <div className="grid grid-cols-2 gap-2 shrink-0">
        <button
          type="button"
          disabled={!canDrawBlind}
          onClick={onDrawBlind}
          className={[
            'brass-panel rounded-2xl p-2.5 text-center transition-all',
            canDrawBlind
              ? 'hover:border-amber-300 hover:bg-amber-500/15 cursor-pointer'
              : 'opacity-50 cursor-not-allowed',
          ].join(' ')}
        >
          <div className="text-[10px] font-bold text-amber-300/85">กองจั่วคว่ำ</div>
          <div className="font-mono text-xl font-black text-amber-100 mt-0.5">
            {gameState.trainDeckCount}
          </div>
          <div className="text-[10px] text-stone-400">คลิกจั่วสุ่ม</div>
        </button>

        <div className="brass-panel rounded-2xl p-2.5 text-center opacity-90">
          <div className="text-[10px] font-bold text-stone-400">กองทิ้ง</div>
          <div className="font-mono text-xl font-black text-stone-200 mt-0.5">
            {gameState.discardPileCount}
          </div>
          <div className="text-[10px] text-stone-500">สับเมื่อกองหมด</div>
        </div>
      </div>
    </aside>
  );
}
