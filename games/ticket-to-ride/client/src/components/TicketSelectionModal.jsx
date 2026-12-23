import React, { useEffect, useState } from 'react';

export default function TicketSelectionModal({
  mode, // 'initial' | 'midgame'
  pendingTickets = [],
  alreadyKept = false,
  progress = null,
  busy = false,
  onHoverTicket,
  onConfirm,
}) {
  const minKeep = mode === 'initial' ? 2 : 1;
  const [selectedIds, setSelectedIds] = useState([]);
  const [peekingMap, setPeekingMap] = useState(false);

  useEffect(() => {
    setSelectedIds(pendingTickets.map((t) => t.id));
  }, [pendingTickets.map((t) => t.id).join(',')]);

  const toggleTicket = (ticket) => {
    setSelectedIds((prev) =>
      prev.includes(ticket.id) ? prev.filter((id) => id !== ticket.id) : [...prev, ticket.id],
    );
    onHoverTicket?.(ticket);
  };

  const canConfirm = selectedIds.length >= minKeep && !busy;

  return (
    <div
      className={[
        'fixed inset-0 z-40 flex items-end sm:items-center justify-center p-4 transition-all duration-200 pointer-events-none',
        peekingMap ? 'bg-transparent' : 'bg-black/25',
      ].join(' ')}
    >
      <div
        className={[
          'pointer-events-auto w-full max-w-xl brass-panel rounded-2xl overflow-hidden shadow-2xl transition-opacity duration-200',
          peekingMap ? 'opacity-15 hover:opacity-30' : 'opacity-95',
        ].join(' ')}
      >
        <div className="px-4 py-3 border-b border-amber-500/25 bg-[#241911]/95 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm sm:text-base font-extrabold text-amber-100">
              {alreadyKept
                ? `รอเพื่อน ${progress?.readyCount || 0}/${progress?.totalCount || 0}`
                : `🎟️ เลือกเก็บอย่างน้อย ${minKeep} ใบ`}
            </h2>
            {!alreadyKept && progress && (
              <span className="px-2 py-0.5 rounded-full bg-black/45 text-amber-300 text-[11px] font-bold">
                {progress.readyCount}/{progress.totalCount}
              </span>
            )}
          </div>

          <button
            type="button"
            onMouseDown={() => setPeekingMap(true)}
            onMouseUp={() => setPeekingMap(false)}
            onMouseLeave={() => setPeekingMap(false)}
            onTouchStart={() => setPeekingMap(true)}
            onTouchEnd={() => setPeekingMap(false)}
            className="px-3 py-1 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 text-xs font-extrabold cursor-pointer select-none"
          >
            👁️ ดูแผนที่
          </button>
        </div>

        <div className="p-4 space-y-4">
          {alreadyKept ? (
            <div className="py-5 text-center text-sm font-bold text-amber-200">
              ⏳ รอเพื่อนเลือกตั๋วครบ ({progress?.readyCount || 0}/{progress?.totalCount || 0})
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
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
                        'parchment-card rounded-xl p-3 text-left transition-all cursor-pointer flex flex-col justify-between min-h-[100px]',
                        checked
                          ? 'ring-3 ring-emerald-400 -translate-y-0.5 shadow-xl'
                          : 'opacity-55 hover:opacity-85 grayscale-[40%]',
                      ].join(' ')}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={[
                            'px-2 py-0.5 rounded-full text-[10px] font-black',
                            checked ? 'bg-emerald-700 text-white' : 'bg-stone-500 text-white',
                          ].join(' ')}
                        >
                          {checked ? '✓ เก็บ' : 'คืน'}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-[#3b2513] text-amber-200 font-mono text-sm font-black">
                          +{t.points}
                        </span>
                      </div>

                      <div className="mt-2.5 text-sm font-extrabold text-[#2b1a0c] leading-snug">
                        <div>{t.cityAName}</div>
                        <div className="text-amber-800 text-[11px]">↓</div>
                        <div>{t.cityBName}</div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!canConfirm}
                  onClick={() => {
                    onHoverTicket?.(null);
                    onConfirm(selectedIds);
                  }}
                  className={[
                    'px-5 py-2 rounded-xl font-extrabold text-sm transition',
                    canConfirm
                      ? 'bg-gradient-to-r from-emerald-400 to-emerald-500 hover:brightness-110 text-stone-950 shadow-lg cursor-pointer'
                      : 'bg-stone-800 text-stone-500 border border-stone-700 cursor-not-allowed',
                  ].join(' ')}
                >
                  ✓ ยืนยัน ({selectedIds.length})
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
