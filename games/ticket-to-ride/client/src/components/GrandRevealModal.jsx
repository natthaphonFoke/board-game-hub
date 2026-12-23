import React, { useEffect, useState } from 'react';
import { CARD_IMAGES, PLAYER_COLOR_MAP } from '../constants/cards';

const STAGES = [
  { id: 0, title: '1. ราง' },
  { id: 1, title: '2. ตั๋ว' },
  { id: 2, title: '3. สายยาวสุด' },
  { id: 3, title: '4. สรุปผล' },
];

export default function GrandRevealModal({
  finalScoring,
  isHost,
  busy,
  onHighlightTicket,
  onHighlightLongestPath,
  onRematch,
  onBackToLobby,
  onCloseRoom,
}) {
  const [stage, setStage] = useState(0);
  const [ticketRevealIdx, setTicketRevealIdx] = useState(0);
  const [minimized, setMinimized] = useState(false);

  const standings = finalScoring?.standings || [];

  useEffect(() => {
    if (!finalScoring) return;
    if (stage === 0) {
      onHighlightTicket?.(null);
      onHighlightLongestPath?.([]);
    } else if (stage === 1) {
      onHighlightLongestPath?.([]);
      const currPlayer = standings[ticketRevealIdx];
      onHighlightTicket?.(currPlayer?.tickets?.[0] || null);
    } else if (stage === 2 || stage === 3) {
      onHighlightTicket?.(null);
      const lpWinners = standings.filter((s) => s.hasLongestPath);
      onHighlightLongestPath?.(lpWinners.flatMap((w) => w.longestPathRouteIds || []));
    }
  }, [stage, ticketRevealIdx, finalScoring]);

  useEffect(() => {
    return () => {
      onHighlightTicket?.(null);
      onHighlightLongestPath?.([]);
    };
  }, []);

  if (!finalScoring) return null;

  const maxScoreBar = Math.max(40, ...standings.map((s) => Math.max(s.routeScore, s.totalScore, 10)));
  const lpWinners = standings.filter((s) => s.hasLongestPath);

  const handleNext = () => {
    if (stage === 1 && ticketRevealIdx < standings.length - 1) {
      setTicketRevealIdx((i) => i + 1);
      return;
    }
    if (stage < 3) setStage((s) => s + 1);
  };

  if (minimized) {
    return (
      <div className="fixed bottom-5 right-5 z-50">
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 text-stone-950 font-extrabold text-sm shadow-2xl border-2 border-amber-200 cursor-pointer"
        >
          🏆 สรุปคะแนน
        </button>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[88vh] brass-panel rounded-2xl overflow-hidden flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-amber-500/25 bg-[#241911] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {STAGES.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  setStage(st.id);
                  if (st.id === 1) setTicketRevealIdx(0);
                }}
                className={[
                  'px-3 py-1 rounded-full text-xs font-extrabold whitespace-nowrap transition cursor-pointer',
                  stage === st.id
                    ? 'bg-amber-400 text-stone-950'
                    : 'bg-black/40 text-stone-400 hover:text-amber-200',
                ].join(' ')}
              >
                {st.title}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setMinimized(true)}
            className="px-3 py-1 rounded-xl bg-stone-800 hover:bg-stone-700 border border-amber-500/35 text-amber-200 text-xs font-bold shrink-0 cursor-pointer"
          >
            🗺️ แผนที่
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {stage === 0 && (
            <div className="space-y-2.5">
              {standings.map((s) => {
                const pc = PLAYER_COLOR_MAP[s.color];
                const pct = Math.max(8, Math.round((Math.max(0, s.routeScore) / maxScoreBar) * 100));
                return (
                  <div key={s.playerId} className="p-3 rounded-xl bg-black/40 border border-amber-500/20 space-y-1.5">
                    <div className="flex items-center justify-between text-sm font-bold">
                      <span className="flex items-center gap-2">
                        <span className="w-3 h-3 rounded-full border border-white/60" style={{ backgroundColor: pc?.fill }} />
                        {s.name}
                      </span>
                      <span className="font-mono text-amber-200 font-black">{s.routeScore}</span>
                    </div>
                    <div className="h-2.5 rounded-full bg-stone-900 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-700"
                        style={{ width: `${pct}%`, backgroundColor: pc?.fill || '#f59e0b' }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {stage === 1 && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {standings.map((s, idx) => (
                  <button
                    key={s.playerId}
                    type="button"
                    onClick={() => setTicketRevealIdx(idx)}
                    className={[
                      'px-3 py-1 rounded-xl text-xs font-extrabold border transition cursor-pointer flex items-center gap-1.5',
                      ticketRevealIdx === idx
                        ? 'bg-amber-500/25 border-amber-300 text-amber-100'
                        : 'bg-black/35 border-stone-700 text-stone-400',
                    ].join(' ')}
                  >
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: PLAYER_COLOR_MAP[s.color]?.fill }} />
                    {s.name}
                  </button>
                ))}
              </div>

              {standings[ticketRevealIdx] && (() => {
                const curr = standings[ticketRevealIdx];
                return (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-sm font-extrabold text-amber-100">
                        {curr.name} ({curr.completedTicketsCount}/{curr.tickets.length})
                      </span>
                      <span
                        className={[
                          'font-mono text-lg font-black',
                          curr.ticketScore >= 0 ? 'text-emerald-300' : 'text-red-400',
                        ].join(' ')}
                      >
                        {curr.ticketScore >= 0 ? `+${curr.ticketScore}` : curr.ticketScore}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {curr.tickets.map((t) => (
                        <div
                          key={t.id}
                          onMouseEnter={() => onHighlightTicket?.(t)}
                          onMouseLeave={() => onHighlightTicket?.(null)}
                          className={[
                            'px-3 py-2.5 rounded-xl border-2 flex items-center justify-between gap-2',
                            t.completed
                              ? 'bg-emerald-950/60 border-emerald-400/70 text-emerald-100'
                              : 'bg-red-950/60 border-red-400/70 text-red-100',
                          ].join(' ')}
                        >
                          <span className="text-xs font-extrabold truncate">
                            {t.completed ? '✓ ' : '✗ '}
                            {t.cityAName} – {t.cityBName}
                          </span>
                          <span
                            className={[
                              'px-2 py-0.5 rounded-md font-mono text-xs font-black shrink-0',
                              t.completed ? 'bg-emerald-500 text-stone-950' : 'bg-red-600 text-white',
                            ].join(' ')}
                          >
                            {t.completed ? `+${t.points}` : `-${t.points}`}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {stage === 2 && (
            <div className="space-y-4 text-center">
              <div className="flex flex-col sm:flex-row items-center justify-center gap-5 p-4 rounded-2xl bg-amber-500/15 border border-amber-400/60">
                <img
                  src={CARD_IMAGES.longest_path}
                  alt="Longest Continuous Path +10"
                  className="w-48 rounded-xl shadow-2xl border border-amber-300/60"
                />
                <div className="space-y-1 text-center sm:text-left">
                  <div className="text-xs uppercase tracking-widest font-extrabold text-amber-300">
                    +10 BONUS
                  </div>
                  <div className="text-2xl font-black text-amber-100">
                    {lpWinners.length > 0 ? lpWinners.map((w) => w.name).join(' & ') : '—'}
                  </div>
                  <div className="text-sm font-bold text-amber-200">
                    {finalScoring.maxPathLength} ตู้รถไฟ
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-left">
                {standings.map((s) => (
                  <div
                    key={s.playerId}
                    onMouseEnter={() => onHighlightLongestPath?.(s.longestPathRouteIds || [])}
                    className={[
                      'px-3 py-2 rounded-xl border flex items-center justify-between',
                      s.hasLongestPath
                        ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                        : 'bg-black/35 border-stone-700 text-stone-300',
                    ].join(' ')}
                  >
                    <span className="text-xs font-extrabold truncate">{s.name}</span>
                    <span className="font-mono text-sm font-black">{s.longestPathLength}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {stage === 3 && (
            <div className="space-y-3.5">
              <div className="p-3.5 rounded-2xl bg-amber-500/20 border border-amber-400/70 text-center">
                <div className="font-display text-2xl font-extrabold text-amber-100">
                  🏆 {standings.filter((s) => s.rank === 1).map((s) => s.name).join(' & ')}
                </div>
                <div className="text-xs text-amber-200/90 mt-0.5 font-semibold">
                  {finalScoring.tiebreakerReason}
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-amber-500/25">
                <table className="w-full text-xs sm:text-sm text-left">
                  <thead className="bg-black/55 text-amber-300/90 text-[11px]">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">ผู้เล่น</th>
                      <th className="px-3 py-2 text-right">ราง</th>
                      <th className="px-3 py-2 text-right">ตั๋ว</th>
                      <th className="px-3 py-2 text-center">ยาวสุด</th>
                      <th className="px-3 py-2 text-right">รวม</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-amber-500/15 bg-black/30">
                    {standings.map((s) => {
                      const pc = PLAYER_COLOR_MAP[s.color];
                      const medal = s.rank === 1 ? '🥇' : s.rank === 2 ? '🥈' : s.rank === 3 ? '🥉' : s.rank;
                      return (
                        <tr
                          key={s.playerId}
                          onMouseEnter={() => onHighlightLongestPath?.(s.longestPathRouteIds || [])}
                          className={s.rank === 1 ? 'bg-amber-500/10 font-bold' : ''}
                        >
                          <td className="px-3 py-2 font-black">{medal}</td>
                          <td className="px-3 py-2">
                            <span className="inline-flex items-center gap-1.5 font-bold text-stone-100">
                              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: pc?.fill }} />
                              {s.name}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right font-mono">{s.routeScore}</td>
                          <td
                            className={[
                              'px-3 py-2 text-right font-mono font-bold',
                              s.ticketScore >= 0 ? 'text-emerald-300' : 'text-red-400',
                            ].join(' ')}
                          >
                            {s.ticketScore >= 0 ? `+${s.ticketScore}` : s.ticketScore}
                          </td>
                          <td className="px-3 py-2 text-center font-mono">
                            {s.longestPathLength}
                            {s.hasLongestPath && (
                              <span className="ml-1 px-1 py-0.5 rounded bg-amber-400 text-stone-950 text-[10px] font-black">
                                +10
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-base font-black text-amber-200">
                            {s.totalScore}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-amber-500/25 bg-[#1e150e] flex items-center justify-between gap-2 shrink-0">
          {stage > 0 ? (
            <button
              type="button"
              onClick={() => setStage((s) => Math.max(0, s - 1))}
              className="px-3.5 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-200 text-xs font-bold cursor-pointer"
            >
              ← กลับ
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            {stage < 3 ? (
              <button
                type="button"
                onClick={handleNext}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 text-stone-950 font-extrabold text-xs cursor-pointer"
              >
                ถัดไป →
              </button>
            ) : isHost ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onCloseRoom}
                  className="px-3.5 py-2 rounded-xl bg-red-950/80 hover:bg-red-900 border border-red-500/50 text-red-200 text-xs font-extrabold cursor-pointer"
                >
                  🗑️ ปิดห้อง
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onBackToLobby}
                  className="px-3.5 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-200 text-xs font-bold cursor-pointer"
                >
                  Lobby
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onRematch}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-400 to-emerald-500 hover:brightness-110 text-stone-950 font-extrabold text-xs cursor-pointer"
                >
                  🚂 เล่นอีกครั้ง
                </button>
              </>
            ) : (
              <span className="text-xs text-amber-200/75 font-semibold">รอโฮสต์...</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
