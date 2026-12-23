import React, { useEffect, useMemo, useState } from 'react';
import { CARD_IMAGES, ROUTE_SCORES, TRAIN_CARD_TYPES } from '../constants/cards';
import { TrainCardThumb } from './TrainCardBadge';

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

  const colorOptions = useMemo(() => {
    if (!route) return [];
    if (route.color !== 'gray') {
      const have = handCounts?.[route.color] || 0;
      if (have + wildsHave < len) return [];
      return [
        {
          color: route.color,
          have,
          minWild: Math.max(0, len - have),
          maxWild: Math.min(len, wildsHave),
        },
      ];
    }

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
        <div className="px-5 py-3.5 border-b border-amber-500/25 bg-[#241911] flex items-center justify-between gap-2">
          <h3 className="text-base font-extrabold text-amber-100 truncate">
            {cityAName} – {cityBName}
          </h3>
          <span className="px-2.5 py-0.5 rounded-lg bg-amber-500/20 border border-amber-400/45 text-amber-200 font-black text-xs shrink-0">
            {len} ช่อง • +{pts}
          </span>
        </div>

        <div className="p-4 space-y-4">
          {colorOptions.length === 0 ? (
            <div className="text-sm text-red-300 text-center py-3">การ์ดไม่พอ</div>
          ) : (
            <>
              {/* Visual Card Picker */}
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                {colorOptions.map((opt) => (
                  <TrainCardThumb
                    key={opt.color}
                    colorId={opt.color}
                    count={opt.color === 'wild' ? wildsHave : opt.have}
                    selected={activeOpt?.color === opt.color}
                    onClick={() => handleSelectColor(opt)}
                    size="sm"
                  />
                ))}
              </div>

              {/* Wild Adjuster */}
              {activeOpt && activeOpt.color !== 'wild' && activeOpt.maxWild > activeOpt.minWild && (
                <div className="px-3 py-2 rounded-xl bg-black/40 border border-amber-500/25 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <img src={CARD_IMAGES.wild} alt="Wild" className="w-10 h-7 rounded object-cover" />
                    <span className="text-xs font-bold text-amber-100">ใช้ Wild</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={wildCount <= activeOpt.minWild}
                      onClick={() => setWildCount((w) => Math.max(activeOpt.minWild, w - 1))}
                      className="w-7 h-7 rounded-lg bg-stone-800 hover:bg-stone-700 disabled:opacity-35 font-black text-amber-200 cursor-pointer"
                    >
                      −
                    </button>
                    <span className="font-mono text-sm font-black text-amber-200 w-5 text-center">
                      {wildCount}
                    </span>
                    <button
                      type="button"
                      disabled={wildCount >= activeOpt.maxWild}
                      onClick={() => setWildCount((w) => Math.min(activeOpt.maxWild, w + 1))}
                      className="w-7 h-7 rounded-lg bg-stone-800 hover:bg-stone-700 disabled:opacity-35 font-black text-amber-200 cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
              )}

              {/* Payment Summary */}
              {activeOpt && (
                <div className="flex items-center justify-center gap-3 py-1">
                  {colorUsedCount > 0 && activeOpt.color !== 'wild' && (
                    <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-black/45 border border-white/15">
                      <img
                        src={CARD_IMAGES[activeOpt.color]}
                        alt={activeOpt.color}
                        className="w-9 h-6 rounded object-cover"
                      />
                      <span className="font-mono text-xs font-black text-amber-100">×{colorUsedCount}</span>
                    </div>
                  )}
                  {wildCount > 0 && (
                    <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-black/45 border border-amber-400/40">
                      <img src={CARD_IMAGES.wild} alt="wild" className="w-9 h-6 rounded object-cover" />
                      <span className="font-mono text-xs font-black text-amber-200">×{wildCount}</span>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 text-stone-200 text-xs font-bold cursor-pointer"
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
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 hover:brightness-110 disabled:opacity-40 text-stone-950 font-extrabold text-xs shadow-lg cursor-pointer"
            >
              🚂 ยึดเส้นทาง (+{pts})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
