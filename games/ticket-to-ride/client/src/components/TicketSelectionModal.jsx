import React, { useEffect, useState } from 'react';

export default function TicketSelectionModal({
  mode, // 'initial' | 'midgame'
  pendingTickets = [],
  alreadyKept = false,
  progress = null, // { readyCount, totalCount }
  busy = false,
  onHoverTicket,
  onConfirm,
}) {
  const minKeep = mode === 'initial' ? 2 : 1;
  const [selectedIds, setSelectedIds] = useState([]);
  const [peekingMap, setPeekingMap] = useState(false);

  // Reset selection when a new batch of pendingTickets arrives
  useEffect(() => {
    setSelectedIds(pendingTickets.map((t) => t.id));
  }, [pendingTickets.map((t) => t.id).join(',')]);

  const toggleTicket = (ticket) => {
    setSelectedIds((prev) => {
      const exists = prev.includes(ticket.id);
      if (exists) return prev.filter((id) => id !== ticket.id);
      return [...prev, ticket.id];
    });
    onHoverTicket?.(ticket);
  };

  const canConfirm = selectedIds.length >= minKeep && !busy;

  return (
    <div
      className={[
        'fixed inset-0 z-40 flex items-end sm:items-center justify-center p-4 transition-all duration-200 pointer-events-none',
        peekingMap ? 'bg-transparent' : 'bg-black/30',
      ].join(' ')}
    >
      <div
        className={[
          'pointer-events-auto w-full max-w-2xl brass-panel rounded-2xl overflow-hidden shadow-2xl transition-opacity duration-200',
          peekingMap ? 'opacity-15 hover:opacity-30' : 'opacity-95',
        ].join(' ')}
      >
        <div className="px-5 py-3.5 border-b border-amber-500/25 bg-[#241911]/95 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[10px] uppercase tracking-[0.2em] font-extrabold text-amber-400">
              {mode === 'initial' ? 'Setup Phase • เลือกตั๋วภารกิจเริ่มต้น' : 'Action 3 • จั่วตั๋วภารกิจเพิ่ม'}
            </div>
            <h2 className="text-base sm:text-lg font-extrabold text-amber-100">
              {alreadyKept
                ? 'ยืนยันตั๋วเริ่มต้นแล้ว — กำลังรอเพื่อน...'
                : `เลือกเก็บอย่างน้อย ${minKeep} ใบ (ใบที่ไม่เลือกจะสอดกลับใต้กอง)`}
            </h2>
          </div>

          <button
            type="button"
            onMouseDown={() => setPeekingMap(true)}
            onMouseUp={() => setPeekingMap(false)}
            onMouseLeave={() => setPeekingMap(false)}
            onTouchStart={() => setPeekingMap(true)}
            onTouchEnd={() => setPeekingMap(false)}
            className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 text-xs font-extrabold cursor-pointer select-none"
          >
            👁️ กดค้างเพื่อแอบดูแผนที่
          </button>
        </div>

        <div className="p-5 space-y-4">
          {alreadyKept ? (
            <div className="py-6 text-center space-y-2">
              <div className="text-3xl">⏳</div>
              <div className="text-base font-extrabold text-amber-100">
                กำลังรอเพื่อนเลือกตั๋วเริ่มต้น: {progress?.readyCount || 0}/{progress?.totalCount || 0} คน
              </div>
              <p className="text-xs text-stone-400">
                เมื่อทุกคนยืนยันครบแล้ว เกมจะเริ่มเทิร์นที่ 1 ทันที
              </p>
            </div>
          ) : (
            <>
              <div className="text-xs text-amber-200/80 flex flex-wrap items-center justify-between gap-2">
                <span>💡 เอาเมาส์ชี้หรือคลิกที่ตั๋ว เพื่อไฮไลต์เมืองคู่เป้าหมายบนแผนที่ด้านหลัง</span>
                {progress && (
                  <span className="font-bold text-amber-300">
                    เพื่อนเลือกแล้ว: {progress.readyCount}/{progress.totalCount} คน
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {pendingTickets.map((t) => {
                  const checked = selectedIds.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onMouseEnter={() => onHoverTicket?.(t)}
                      onMouseLeave={() => onHoverTicket?.(null)}
                      onClick={() => toggleTicket(t)}
                      className={[
                        'parchment-card relative rounded-xl p-3.5 text-left transition-all cursor-pointer flex flex-col justify-between min-h-[118px]',
                        checked
                          ? 'ring-3 ring-emerald-400 -translate-y-1 shadow-xl'
                          : 'opacity-60 hover:opacity-90 grayscale-[35%]',
                      ].join(' ')}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={[
                            'px-2 py-0.5 rounded-full text-[10px] font-black',
                            checked ? 'bg-emerald-700 text-white' : 'bg-stone-500 text-white',
                          ].join(' ')}
                        >
                          {checked ? '✓ เก็บไว้' : 'คืนใต้กอง'}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-[#3b2513] text-amber-200 font-mono text-sm font-black">
                          +{t.points}
                        </span>
                      </div>

                      <div className="mt-3">
                        <div className="text-sm font-extrabold text-[#2b1a0c] leading-tight">
                          {t.cityAName}
                        </div>
                        <div className="text-[11px] font-bold text-amber-800 my-0.5">⇅ เชื่อมไปยัง</div>
                        <div className="text-sm font-extrabold text-[#2b1a0c] leading-tight">
                          {t.cityBName}
                        </div>
                      </div>

                      {t.completed && (
                        <div className="mt-2 text-[10px] font-extrabold text-emerald-800 bg-emerald-200/80 px-2 py-0.5 rounded">
                          ✓ เชื่อมถึงกันอยู่แล้ว!
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="text-xs text-stone-300">
                  เลือกเก็บไว้แล้ว:{' '}
                  <strong className={selectedIds.length >= minKeep ? 'text-emerald-300' : 'text-red-300'}>
                    {selectedIds.length} / {pendingTickets.length} ใบ
                  </strong>{' '}
                  (ขั้นต่ำ {minKeep} ใบ)
                </div>

                <button
                  type="button"
                  disabled={!canConfirm}
                  onClick={() => {
                    onHoverTicket?.(null);
                    onConfirm(selectedIds);
                  }}
                  className={[
                    'px-6 py-2.5 rounded-xl font-extrabold text-sm transition',
                    canConfirm
                      ? 'bg-gradient-to-r from-emerald-400 to-emerald-500 hover:brightness-110 text-stone-950 shadow-lg cursor-pointer'
                      : 'bg-stone-800 text-stone-500 border border-stone-700 cursor-not-allowed',
                  ].join(' ')}
                >
                  ✓ ยืนยันเก็บตั๋ว ({selectedIds.length} ใบ)
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
