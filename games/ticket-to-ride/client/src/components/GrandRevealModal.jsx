import React, { useEffect, useState } from 'react';
import { PLAYER_COLOR_MAP } from '../constants/cards';

const STAGES = [
  { id: 0, title: '1. คะแนนฐานจากเส้นทางรถไฟ' },
  { id: 1, title: '2. เปิดเผยตั๋วภารกิจลับ' },
  { id: 2, title: '3. โบนัสเส้นทางต่อเนื่องยาวที่สุด (+10)' },
  { id: 3, title: '4. สรุปผลและตารางอันดับสุดท้าย' },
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

  // Drive live map highlights based on current reveal stage
  useEffect(() => {
    if (!finalScoring) return;

    if (stage === 0) {
      onHighlightTicket?.(null);
      onHighlightLongestPath?.([]);
    } else if (stage === 1) {
      onHighlightLongestPath?.([]);
      const currPlayer = standings[ticketRevealIdx];
      if (currPlayer?.tickets?.[0]) {
        onHighlightTicket?.(currPlayer.tickets[0]);
      } else {
        onHighlightTicket?.(null);
      }
    } else if (stage === 2) {
      onHighlightTicket?.(null);
      const lpWinners = standings.filter((s) => s.hasLongestPath);
      const allLpRoutes = lpWinners.flatMap((w) => w.longestPathRouteIds || []);
      onHighlightLongestPath?.(allLpRoutes);
    } else if (stage === 3) {
      onHighlightTicket?.(null);
      const lpWinners = standings.filter((s) => s.hasLongestPath);
      onHighlightLongestPath?.(lpWinners.flatMap((w) => w.longestPathRouteIds || []));
    }
  }, [stage, ticketRevealIdx, finalScoring]);

  // Clean up map highlights on unmount
  useEffect(() => {
    return () => {
      onHighlightTicket?.(null);
      onHighlightLongestPath?.([]);
    };
  }, []);

  if (!finalScoring) return null;

  const maxScoreBar = Math.max(
    40,
    ...standings.map((s) => Math.max(s.routeScore, s.totalScore, 10)),
  );

  const handleNext = () => {
    if (stage === 1 && ticketRevealIdx < standings.length - 1) {
      setTicketRevealIdx((i) => i + 1);
      return;
    }
    if (stage < 3) {
      setStage((s) => s + 1);
    }
  };

  if (minimized) {
    return (
      <div className="fixed bottom-5 right-5 z-50">
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="px-5 py-3 rounded-2xl bg-gradient-to-r from-amber-400 to-amber-500 text-stone-950 font-extrabold text-sm shadow-2xl border-2 border-amber-200 cursor-pointer"
        >
          🏆 กลับดูหน้าสรุปคะแนน
        </button>
      </div>
    );
  }

  const lpWinners = standings.filter((s) => s.hasLongestPath);

  return (
    <div className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[90vh] brass-panel rounded-2xl overflow-hidden flex flex-col shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-amber-500/25 bg-gradient-to-r from-[#2c1e13] via-[#22170f] to-[#1a130d] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div>
            <div className="text-[10px] uppercase tracking-[0.22em] font-extrabold text-amber-400">
              FINAL SCORING & GRAND REVEAL
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold text-amber-100 mt-0.5">
              {STAGES[stage].title}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMinimized(true)}
              className="px-3 py-1.5 rounded-xl bg-stone-800 hover:bg-stone-700 border border-amber-500/35 text-amber-200 text-xs font-bold cursor-pointer"
            >
              🗺️ ดูแผนที่เต็มจอ
            </button>
          </div>
        </div>

        {/* Stage Stepper */}
        <div className="px-6 py-2.5 bg-black/35 border-b border-amber-500/15 flex items-center gap-2 overflow-x-auto shrink-0">
          {STAGES.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => {
                setStage(st.id);
                if (st.id === 1) setTicketRevealIdx(0);
              }}
              className={[
                'px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap transition cursor-pointer',
                stage === st.id
                  ? 'bg-amber-400 text-stone-950'
                  : 'bg-stone-900/80 text-stone-400 hover:text-amber-200',
              ].join(' ')}
            >
              {st.title}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {/* STAGE 0: Route Points Base */}
          {stage === 0 && (
            <div className="space-y-3">
              <p className="text-xs text-stone-300">
                คะแนนฐานจากการวางรถไฟยึดเส้นทางบนแผนที่ตลอดเกม (ยังไม่รวมตั๋วภารกิจและโบนัส):
              </p>
              {standings.map((s) => {
                const pc = PLAYER_COLOR_MAP[s.color];
                const pct = Math.max(8, Math.round((Math.max(0, s.routeScore) / maxScoreBar) * 100));
                return (
                  <div key={s.playerId} className="p-3 rounded-xl bg-black/40 border border-amber-500/20 space-y-1.5">
                    <div className="flex items-center justify-between text-sm font-bold">
                      <span className="flex items-center gap-2">
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-white/60"
                          style={{ backgroundColor: pc?.fill }}
                        />
                        {s.name}
                      </span>
                      <span className="font-mono text-amber-200 font-black">{s.routeScore} pts</span>
                    </div>
                    <div className="h-3 rounded-full bg-stone-900 overflow-hidden">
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

          {/* STAGE 1: Ticket Reveal Per Player */}
          {stage === 1 && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {standings.map((s, idx) => (
                  <button
                    key={s.playerId}
                    type="button"
                    onClick={() => setTicketRevealIdx(idx)}
                    className={[
                      'px-3 py-1.5 rounded-xl text-xs font-extrabold border transition cursor-pointer flex items-center gap-1.5',
                      ticketRevealIdx === idx
                        ? 'bg-amber-500/25 border-amber-300 text-amber-100'
                        : 'bg-black/35 border-stone-700 text-stone-400 hover:text-stone-200',
                    ].join(' ')}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: PLAYER_COLOR_MAP[s.color]?.fill }}
                    />
                    {s.name}
                  </button>
                ))}
              </div>

              {standings[ticketRevealIdx] && (() => {
                const curr = standings[ticketRevealIdx];
                return (
                  <div className="p-4 rounded-2xl bg-black/40 border border-amber-500/30 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-base font-extrabold text-amber-100">
                          ตั๋วภารกิจของ {curr.name}
                        </div>
                        <div className="text-xs text-stone-400">
                          สำเร็จ {curr.completedTicketsCount}/{curr.tickets.length} ใบ • ชี้ที่ตั๋วเพื่อดูตำแหน่งบนแผนที่
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] text-stone-400">รวมคะแนนตั๋ว</div>
                        <div
                          className={[
                            'font-mono text-xl font-black',
                            curr.ticketScore >= 0 ? 'text-emerald-300' : 'text-red-400',
                          ].join(' ')}
                        >
                          {curr.ticketScore >= 0 ? `+${curr.ticketScore}` : curr.ticketScore}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {curr.tickets.map((t) => (
                        <div
                          key={t.id}
                          onMouseEnter={() => onHighlightTicket?.(t)}
                          onMouseLeave={() => onHighlightTicket?.(null)}
                          className={[
                            'p-3 rounded-xl border-2 flex items-center justify-between gap-2 transition',
                            t.completed
                              ? 'bg-emerald-950/60 border-emerald-400/70 text-emerald-100'
                              : 'bg-red-950/60 border-red-400/70 text-red-100',
                          ].join(' ')}
                        >
                          <div>
                            <div className="text-sm font-extrabold">
                              {t.cityAName} ⇄ {t.cityBName}
                            </div>
                            <div className="text-xs mt-0.5 font-bold">
                              {t.completed ? '✓ สำเร็จ' : '✗ ล้มเหลว'}
                            </div>
                          </div>
                          <div
                            className={[
                              'px-2.5 py-1 rounded-lg font-mono text-sm font-black',
                              t.completed ? 'bg-emerald-500 text-stone-950' : 'bg-red-600 text-white',
                            ].join(' ')}
                          >
                            {t.completed ? `+${t.points}` : `-${t.points}`}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* STAGE 2: Longest Continuous Path Reveal */}
          {stage === 2 && (
            <div className="space-y-4 text-center">
              <div className="p-5 rounded-2xl bg-gradient-to-b from-amber-500/20 to-amber-950/30 border-2 border-amber-400/70 space-y-2">
                <div className="text-4xl">🏅</div>
                <div className="text-xs uppercase tracking-widest font-extrabold text-amber-300">
                  Longest Continuous Path Bonus (+10 คะแนน)
                </div>
                {lpWinners.length > 0 ? (
                  <>
                    <div className="text-2xl font-black text-amber-100">
                      {lpWinners.map((w) => w.name).join(' & ')}
                    </div>
                    <div className="text-sm text-amber-200/90 font-bold">
                      ความยาวต่อเนื่องสูงสุด: {finalScoring.maxPathLength} ตู้รถไฟ
                      {lpWinners.length > 1 && ' (เสมอกัน — รับ +10 คะแนนเต็มทุกคน!)'}
                    </div>
                    <div className="text-xs text-stone-300 pt-1">
                      ✨ เส้นทางต่อเนื่องยาวที่สุดกำลังเรืองแสงอยู่บนแผนที่ด้านหลัง (กด "ดูแผนที่เต็มจอ" เพื่อชมชัดๆ)
                    </div>
                  </>
                ) : (
                  <div className="text-stone-300 text-sm">ไม่มีผู้เล่นใดวางเส้นทางบนแผนที่</div>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-left">
                {standings.map((s) => (
                  <div
                    key={s.playerId}
                    onMouseEnter={() => onHighlightLongestPath?.(s.longestPathRouteIds || [])}
                    className={[
                      'p-3 rounded-xl border transition',
                      s.hasLongestPath
                        ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                        : 'bg-black/35 border-stone-700 text-stone-300',
                    ].join(' ')}
                  >
                    <div className="text-xs font-extrabold truncate">{s.name}</div>
                    <div className="font-mono text-lg font-black mt-0.5">
                      {s.longestPathLength} <span className="text-xs font-normal">ตู้</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* STAGE 3: Final Podium & Leaderboard */}
          {stage === 3 && (
            <div className="space-y-4">
              {/* Winner Banner */}
              <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-500/25 via-yellow-500/20 to-amber-500/25 border-2 border-amber-400/75 text-center">
                <div className="text-xs font-extrabold uppercase tracking-widest text-amber-300">
                  {finalScoring.isSharedVictory ? '🤝 ผู้ชนะร่วมกัน (Shared Victory)' : '🏆 ผู้ชนะเลิศ'}
                </div>
                <div className="font-display text-2xl sm:text-3xl font-extrabold text-amber-100 mt-1">
                  {standings
                    .filter((s) => s.rank === 1)
                    .map((s) => s.name)
                    .join(' & ')}
                </div>
                <div className="text-xs text-amber-200/90 mt-1 font-semibold">
                  {finalScoring.tiebreakerReason}
                </div>
              </div>

              {/* Complete Leaderboard Table */}
              <div className="overflow-x-auto rounded-xl border border-amber-500/25">
                <table className="w-full text-xs sm:text-sm text-left">
                  <thead className="bg-black/55 text-amber-300/90 uppercase text-[11px]">
                    <tr>
                      <th className="px-3 py-2.5">อันดับ</th>
                      <th className="px-3 py-2.5">ผู้เล่น</th>
                      <th className="px-3 py-2.5 text-right">ราง</th>
                      <th className="px-3 py-2.5 text-right">ตั๋ว</th>
                      <th className="px-3 py-2.5 text-center">ตั๋วสำเร็จ</th>
                      <th className="px-3 py-2.5 text-center">เส้นทางยาวสุด</th>
                      <th className="px-3 py-2.5 text-right">รวมสุทธิ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-amber-500/15 bg-black/30">
                    {standings.map((s) => {
                      const pc = PLAYER_COLOR_MAP[s.color];
                      const medal =
                        s.rank === 1 ? '🥇' : s.rank === 2 ? '🥈' : s.rank === 3 ? '🥉' : `#${s.rank}`;
                      return (
                        <tr
                          key={s.playerId}
                          onMouseEnter={() => onHighlightLongestPath?.(s.longestPathRouteIds || [])}
                          className={s.rank === 1 ? 'bg-amber-500/10 font-bold' : ''}
                        >
                          <td className="px-3 py-2.5 font-black text-base">{medal}</td>
                          <td className="px-3 py-2.5">
                            <span className="inline-flex items-center gap-2 font-bold text-stone-100">
                              <span
                                className="w-3 h-3 rounded-full border border-white/60"
                                style={{ backgroundColor: pc?.fill }}
                              />
                              {s.name}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono">{s.routeScore}</td>
                          <td
                            className={[
                              'px-3 py-2.5 text-right font-mono font-bold',
                              s.ticketScore >= 0 ? 'text-emerald-300' : 'text-red-400',
                            ].join(' ')}
                          >
                            {s.ticketScore >= 0 ? `+${s.ticketScore}` : s.ticketScore}
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono">
                            {s.completedTicketsCount}/{s.tickets.length}
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono">
                            {s.longestPathLength} ตู้{' '}
                            {s.hasLongestPath && (
                              <span className="ml-1 px-1.5 py-0.5 rounded bg-amber-400 text-stone-950 text-[10px] font-black">
                                +10
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-base font-black text-amber-200">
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

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-amber-500/25 bg-[#1e150e] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            {stage > 0 && (
              <button
                type="button"
                onClick={() => setStage((s) => Math.max(0, s - 1))}
                className="px-4 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-200 text-xs font-bold cursor-pointer"
              >
                ← ย้อนกลับ
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {stage < 3 ? (
              <button
                type="button"
                onClick={handleNext}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 text-stone-950 font-extrabold text-sm cursor-pointer"
              >
                {stage === 1 && ticketRevealIdx < standings.length - 1
                  ? `เปิดตั๋วคนถัดไป (${ticketRevealIdx + 2}/${standings.length}) →`
                  : 'ขั้นตอนถัดไป →'}
              </button>
            ) : isHost ? (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onCloseRoom}
                  className="px-4 py-2.5 rounded-xl bg-red-950/80 hover:bg-red-900 border border-red-500/50 text-red-200 text-xs font-extrabold cursor-pointer"
                >
                  🗑️ ปิดห้อง
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onBackToLobby}
                  className="px-4 py-2.5 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-200 text-xs font-bold cursor-pointer"
                >
                  กลับหน้า Lobby
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onRematch}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-400 to-emerald-500 hover:brightness-110 text-stone-950 font-extrabold text-sm shadow-lg cursor-pointer"
                >
                  🚂 เล่นอีกรอบ (Play Again)
                </button>
              </>
            ) : (
              <span className="text-xs text-amber-200/80 font-semibold">
                รอโฮสต์กดเริ่มรอบใหม่ หรือกลับหน้า Lobby...
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
