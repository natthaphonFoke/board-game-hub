import React, { useEffect, useMemo, useState } from 'react';
import { CARD_TYPE_MAP, ROUTE_SCORES, TRAIN_CARD_TYPES } from '../constants/cards';
import { CarriageSvg } from './TrainCardBadge';

const NORMAL_COLORS = TRAIN_CARD_TYPES.filter((c) => c.id !== 'wild');

export default function ClaimRouteModal({
  route,
  citiesById,
  handCounts,
  busy,
  onConfirm,
  onClose,
}) {
  const len = route?.length || 0;
  const wildsHave = handCounts?.wild || 0;

  // Build all valid color options for this route
  const colorOptions = useMemo(() => {
    if (!route) return [];
    if (route.color !== 'gray') {
      const have = handCounts?.[route.color] || 0;
      if (have + wildsHave < len) return [];
      const minWild = Math.max(0, len - have);
      const maxWild = Math.min(len, wildsHave);
      return [{ color: route.color, have, minWild, maxWild }];
    }

    // Gray route: any single normal color with have > 0 that can afford it, plus pure wild if wildsHave >= len
    const opts = [];
    for (const c of NORMAL_COLORS) {
      const have = handCounts?.[c.id] || 0;
      if (have > 0 && have + wildsHave >= len) {
        opts.push({
          color: c.id,
          have,
          minWild: Math.max(0, len - have),
          maxWild: Math.min(len, wildsHave),
        });
      }
    }
    if (wildsHave >= len && opts.length === 0) {
      opts.push({ color: 'wild', have: 0, minWild: len, maxWild: len });
    }
    // Sort by fewest wilds needed, then most cards in hand
    opts.sort((a, b) => a.minWild - b.minWild || b.have - a.have);
    return opts;
  }, [route, handCounts, wildsHave, len]);

  const [selectedColor, setSelectedColor] = useState(colorOptions[0]?.color || 'wild');
  const [wildCount, setWildCount] = useState(colorOptions[0]?.minWild ?? 0);

  useEffect(() => {
    if (colorOptions.length > 0) {
      setSelectedColor(colorOptions[0].color);
      setWildCount(colorOptions[0].minWild);
    }
  }, [route?.id, colorOptions]);

  if (!route) return null;

  const activeOpt = colorOptions.find((o) => o.color === selectedColor) || colorOptions[0];
  const colorUsedCount = activeOpt ? len - wildCount : 0;
  const cityAName = citiesById[route.cityA]?.name || route.cityA;
  const cityBName = citiesById[route.cityB]?.name || route.cityB;
  const pts = ROUTE_SCORES[len] || 0;

  const handleSelectColor = (opt) => {
    setSelectedColor(opt.color);
    setWildCount(opt.minWild);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md brass-panel rounded-2xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-amber-500/25 bg-[#241911] flex items-center justify-between">
          <div>
            <div className="text-[11px] uppercase tracking-wider font-extrabold text-amber-400">
              วางรถไฟยึดเส้นทาง
            </div>
            <h3 className="text-lg font-extrabold text-amber-100 mt-0.5">
              {cityAName} – {cityBName}
            </h3>
          </div>
          <div className="px-3 py-1 rounded-xl bg-amber-500/20 border border-amber-400/45 text-amber-200 font-black text-sm">
            +{pts} pts
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="text-xs text-stone-300 flex items-center justify-between bg-black/35 px-3 py-2 rounded-xl border border-amber-500/20">
            <span>ความยาวเส้นทาง: <strong className="text-amber-200">{len} ตู้รถไฟ</strong></span>
            <span>
              สีราง:{' '}
              <strong className="text-amber-200">
                {route.color === 'gray' ? 'สีเทา (เลือกได้ 1 สี)' : CARD_TYPE_MAP[route.color]?.labelTh}
              </strong>
            </span>
          </div>

          {colorOptions.length === 0 ? (
            <div className="text-sm text-red-300 text-center py-4">
              การ์ดในมือไม่เพียงพอสำหรับยึดเส้นทางนี้
            </div>
          ) : (
            <>
              {/* Gray Route Color Picker (or Colored Route summary) */}
              <div>
                <div className="text-xs font-bold text-amber-300/90 mb-2">
                  {route.color === 'gray' ? 'เลือกชุดการ์ดสีที่จะจ่าย (ห้ามผสมสี):' : 'ชุดการ์ดสีที่ต้องจ่าย:'}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {colorOptions.map((opt) => {
                    const info = CARD_TYPE_MAP[opt.color];
                    const isSelected = activeOpt?.color === opt.color;
                    return (
                      <button
                        key={opt.color}
                        type="button"
                        onClick={() => handleSelectColor(opt)}
                        style={{
                          background:
                            opt.color === 'wild'
                              ? info.fill
                              : `linear-gradient(135deg, ${info.fill} 0%, ${info.dark} 100%)`,
                          color: info.text,
                        }}
                        className={[
                          'px-2.5 py-2 rounded-xl border-2 flex items-center gap-2 text-left transition cursor-pointer',
                          isSelected
                            ? 'border-amber-300 ring-2 ring-amber-300/60 scale-[1.02]'
                            : 'border-white/25 opacity-75 hover:opacity-100',
                        ].join(' ')}
                      >
                        <span className="font-black text-sm">{info.symbol}</span>
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold leading-tight truncate">{info.labelTh}</div>
                          <div className="text-[10px] opacity-90">
                            {opt.color === 'wild' ? `มี ${wildsHave}` : `มี ${opt.have} ใบ`}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Locomotive (+/-) Mix Adjuster */}
              {activeOpt && activeOpt.color !== 'wild' && activeOpt.maxWild > activeOpt.minWild && (
                <div className="p-3 rounded-xl bg-black/40 border border-amber-500/25 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-amber-100">ผสมการ์ดหัวรถจักรสีรุ้ง (Wild)</div>
                    <div className="text-[11px] text-stone-400">
                      มีในมือ {wildsHave} ใบ (ใช้ได้ {activeOpt.minWild}–{activeOpt.maxWild} ใบ)
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={wildCount <= activeOpt.minWild}
                      onClick={() => setWildCount((w) => Math.max(activeOpt.minWild, w - 1))}
                      className="w-8 h-8 rounded-lg bg-stone-800 hover:bg-stone-700 disabled:opacity-35 font-black text-base text-amber-200 cursor-pointer"
                    >
                      −
                    </button>
                    <span className="font-mono text-base font-black text-amber-200 w-6 text-center">
                      {wildCount}
                    </span>
                    <button
                      type="button"
                      disabled={wildCount >= activeOpt.maxWild}
                      onClick={() => setWildCount((w) => Math.min(activeOpt.maxWild, w + 1))}
                      className="w-8 h-8 rounded-lg bg-stone-800 hover:bg-stone-700 disabled:opacity-35 font-black text-base text-amber-200 cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
              )}

              {/* Payment Breakdown Preview */}
              {activeOpt && (
                <div className="p-3 rounded-xl bg-amber-950/35 border border-amber-500/35 flex items-center justify-center gap-3 flex-wrap">
                  {colorUsedCount > 0 && activeOpt.color !== 'wild' && (
                    <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/50 border border-white/15">
                      <CarriageSvg colorId={activeOpt.color} className="w-7 h-4" />
                      <span className="text-xs font-extrabold text-stone-100">
                        {CARD_TYPE_MAP[activeOpt.color]?.labelTh} × {colorUsedCount}
                      </span>
                    </div>
                  )}
                  {wildCount > 0 && (
                    <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/50 border border-amber-400/40">
                      <CarriageSvg colorId="wild" className="w-7 h-4" />
                      <span className="text-xs font-extrabold text-amber-200">
                        สีรุ้ง × {wildCount}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-200 text-sm font-bold cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={busy || !activeOpt}
              onClick={() =>
                onConfirm({
                  routeId: route.id,
                  colorUsed: activeOpt.color,
                  wildCount,
                })
              }
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 disabled:opacity-40 text-stone-950 font-extrabold text-sm shadow-lg cursor-pointer"
            >
              🚂 ยืนยันยึดเส้นทาง (+{pts})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
