import React, { useMemo, useRef, useState } from 'react';
import { CARD_TYPE_MAP, GRAY_ROUTE_STYLE, PLAYER_COLOR_MAP, ROUTE_SCORES } from '../constants/cards';
import { buildRouteGeometry, CITY_LABEL_OFFSETS } from '../utils/geometry';

export default function MapBoard({
  mapData,
  gameState,
  claimableRouteIds,
  highlightedTicket,
  longestPathHighlightIds = [],
  onSelectRoute,
}) {
  const containerRef = useRef(null);
  const [transform, setTransform] = useState({ scale: 1, x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef(null);
  const [hoveredRoute, setHoveredRoute] = useState(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });

  const citiesById = useMemo(() => {
    if (!mapData) return {};
    return Object.fromEntries(mapData.cities.map((c) => [c.id, c]));
  }, [mapData]);

  const routeGeos = useMemo(() => {
    if (!mapData) return [];
    return mapData.routes.map((r) => buildRouteGeometry(r, citiesById)).filter(Boolean);
  }, [mapData, citiesById]);

  const playersById = useMemo(() => {
    const map = {};
    for (const p of gameState?.players || []) map[p.id] = p;
    return map;
  }, [gameState]);

  const lockedSet = useMemo(() => new Set(gameState?.lockedRouteIds || []), [gameState?.lockedRouteIds]);
  const longestPathSet = useMemo(() => new Set(longestPathHighlightIds || []), [longestPathHighlightIds]);

  const handleWheel = (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 1.14 : 0.88;
    setTransform((prev) => {
      const nextScale = Math.max(0.85, Math.min(2.8, prev.scale * delta));
      return { ...prev, scale: nextScale };
    });
  };

  const handlePointerDown = (e) => {
    if (e.target.closest('[data-route-clickable="true"]')) return;
    setDragging(true);
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: transform.x,
      origY: transform.y,
    };
  };

  const handlePointerMove = (e) => {
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      setTooltipPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    }
    if (!dragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.startX;
    const dy = e.clientY - dragStartRef.current.startY;
    setTransform((prev) => ({
      ...prev,
      x: Math.max(-500, Math.min(500, dragStartRef.current.origX + dx)),
      y: Math.max(-350, Math.min(350, dragStartRef.current.origY + dy)),
    }));
  };

  const handlePointerUp = () => {
    setDragging(false);
    dragStartRef.current = null;
  };

  const resetView = () => setTransform({ scale: 1, x: 0, y: 0 });
  const zoomBy = (factor) =>
    setTransform((prev) => ({
      ...prev,
      scale: Math.max(0.85, Math.min(2.8, prev.scale * factor)),
    }));

  if (!mapData) {
    return (
      <div className="w-full h-full flex items-center justify-center text-amber-200/70 text-sm">
        กำลังโหลดแผนที่อเมริกาเหนือ...
      </div>
    );
  }

  // Ticket highlight arc between cityA and cityB
  let highlightArcD = null;
  let highlightCityA = null;
  let highlightCityB = null;
  if (highlightedTicket) {
    highlightCityA = citiesById[highlightedTicket.cityA];
    highlightCityB = citiesById[highlightedTicket.cityB];
    if (highlightCityA && highlightCityB) {
      const mx = (highlightCityA.x + highlightCityB.x) / 2;
      const my = (highlightCityA.y + highlightCityB.y) / 2 - 48;
      highlightArcD = `M ${highlightCityA.x} ${highlightCityA.y} Q ${mx} ${my} ${highlightCityB.x} ${highlightCityB.y}`;
    }
  }

  const lastClaim = gameState?.lastClaimedRoute;
  const lastClaimGeo = lastClaim ? routeGeos.find((g) => g.route.id === lastClaim.routeId) : null;

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      className={[
        'relative w-full h-full overflow-hidden rounded-2xl border-2 border-amber-600/45 shadow-2xl select-none',
        dragging ? 'cursor-grabbing' : 'cursor-grab',
      ].join(' ')}
      style={{
        background: 'radial-gradient(circle at 50% 45%, #f4e6c6 0%, #dfc494 62%, #b59261 100%)',
      }}
    >
      {/* Pan & Zoom Controls */}
      <div className="absolute top-3 right-3 z-20 flex items-center gap-1 bg-[#1e150e]/85 backdrop-blur-md border border-amber-500/40 rounded-xl p-1 shadow-lg">
        <button
          type="button"
          onClick={() => zoomBy(1.2)}
          title="ซูมเข้า"
          className="w-7 h-7 rounded-lg hover:bg-amber-500/20 text-amber-200 font-bold text-base cursor-pointer"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => zoomBy(0.84)}
          title="ซูมออก"
          className="w-7 h-7 rounded-lg hover:bg-amber-500/20 text-amber-200 font-bold text-base cursor-pointer"
        >
          −
        </button>
        <button
          type="button"
          onClick={resetView}
          title="รีเซ็ตมุมมอง"
          className="px-2 h-7 rounded-lg hover:bg-amber-500/20 text-amber-200 font-bold text-[11px] cursor-pointer"
        >
          รีเซ็ต
        </button>
      </div>

      {/* Mode Badge (2-3p double route rule reminder) */}
      {gameState && (
        <div className="absolute top-3 left-3 z-20 px-2.5 py-1 rounded-lg bg-[#1e150e]/80 backdrop-blur border border-amber-500/35 text-[11px] text-amber-200/90 font-semibold pointer-events-none">
          {gameState.playerCount <= 3
            ? '🔒 โหมด 2–3 คน: เส้นทางคู่ยึดได้เพียง 1 ราง'
            : '🛤️ โหมด 4–5 คน: เส้นทางคู่ยึดได้ 2 ราง (ห้ามคนเดียวเหมา)'}
        </div>
      )}

      {/* Transform wrapper */}
      <div
        className="w-full h-full flex items-center justify-center transition-transform duration-75 ease-out"
        style={{
          transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
          transformOrigin: 'center center',
        }}
      >
        <svg
          viewBox="0 0 1200 800"
          className="w-full h-full max-w-full max-h-full"
          preserveAspectRatio="xMidYMid meet"
        >
          <defs>
            <radialGradient id="parchmentBg" cx="50%" cy="46%" r="65%">
              <stop offset="0%" stopColor="#f8edd4" />
              <stop offset="68%" stopColor="#e7d0a3" />
              <stop offset="100%" stopColor="#c7a570" />
            </radialGradient>
            <radialGradient id="oceanWash" cx="50%" cy="50%" r="70%">
              <stop offset="0%" stopColor="#9fb7be" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#5b7884" stopOpacity="0.44" />
            </radialGradient>
            <filter id="trainShadow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="2" stdDeviation="1.6" floodColor="#1c1108" floodOpacity="0.58" />
            </filter>
            <filter id="goldGlow" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Ocean backdrop */}
          <rect width="1200" height="800" fill="url(#oceanWash)" />

          {/* Subtle Cartography Latitude / Longitude Grid */}
          <g stroke="#6c5231" strokeOpacity="0.16" strokeWidth="1" strokeDasharray="4 6">
            {[120, 240, 360, 480, 600, 720].map((y) => (
              <line key={`lat-${y}`} x1="0" y1={y} x2="1200" y2={y} />
            ))}
            {[150, 300, 450, 600, 750, 900, 1050].map((x) => (
              <line key={`lon-${x}`} x1={x} y1="0" x2={x} y2="800" />
            ))}
          </g>

          {/* Stylized North America Landmass (Warm Parchment) */}
          <path
            d="M 48,88 L 315,72 L 585,78 L 810,96 L 975,85 L 1110,72 L 1178,155 L 1168,238 L 1125,310 L 1105,405 L 1072,512 L 1115,655 L 1085,718 L 1042,688 L 1012,592 L 920,618 L 855,668 L 762,670 L 705,718 L 622,702 L 520,668 L 418,672 L 265,638 L 152,616 L 86,522 L 52,438 L 64,282 L 72,175 Z"
            fill="url(#parchmentBg)"
            stroke="#84643b"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />

          {/* Subtle Great Lakes & Coastline Accent */}
          <g fill="#8aa9b3" fillOpacity="0.42" stroke="#6c5231" strokeOpacity="0.35" strokeWidth="1">
            <ellipse cx="770" cy="235" rx="42" ry="15" transform="rotate(-12 770 235)" />
            <ellipse cx="835" cy="272" rx="18" ry="30" transform="rotate(8 835 272)" />
            <ellipse cx="892" cy="260" rx="28" ry="15" transform="rotate(-18 892 260)" />
          </g>

          {/* Decorative Vintage Compass Rose */}
          <g transform="translate(88, 705)" opacity="0.55" stroke="#5b4022" fill="#5b4022">
            <circle cx="0" cy="0" r="34" fill="none" strokeWidth="1.2" />
            <circle cx="0" cy="0" r="28" fill="none" strokeWidth="0.6" strokeDasharray="2 3" />
            <polygon points="0,-32 6,-6 0,0 -6,-6" fill="#7c5222" />
            <polygon points="0,32 6,6 0,0 -6,6" fill="none" strokeWidth="1" />
            <polygon points="32,0 6,6 0,0 6,-6" fill="none" strokeWidth="1" />
            <polygon points="-32,0 -6,6 0,0 -6,-6" fill="none" strokeWidth="1" />
            <text x="0" y="-38" textAnchor="middle" fontSize="11" fontWeight="bold" fontFamily="Georgia, serif">
              N
            </text>
          </g>

          {/* Vintage Title Watermark */}
          <g opacity="0.45" fontFamily="Georgia, serif" fill="#5b4022">
            <text x="200" y="742" fontSize="22" fontWeight="bold" letterSpacing="4">
              NORTH AMERICA • 1904
            </text>
            <text x="200" y="762" fontSize="11" letterSpacing="2">
              TRANSCONTINENTAL RAILWAY MAP
            </text>
          </g>

          {/* Brass Frame Inside Map */}
          <rect
            x="14"
            y="14"
            width="1172"
            height="772"
            rx="10"
            fill="none"
            stroke="#7d5928"
            strokeWidth="2.5"
            strokeOpacity="0.65"
          />

          {/* =============================================================== */}
          {/* LAYER 1: 100 RAILWAY ROUTES (TRACK SPACES & CLAIMED TRAINS)     */}
          {/* =============================================================== */}
          <g>
            {routeGeos.map((geo) => {
              const { route, segments, mid, pathD } = geo;
              const ownerId = gameState?.claimedRoutes?.[route.id] || null;
              const owner = ownerId ? playersById[ownerId] : null;
              const ownerColor = owner ? PLAYER_COLOR_MAP[owner.color] : null;
              const isLocked = lockedSet.has(route.id);
              const isClaimable = claimableRouteIds.has(route.id);
              const isHovered = hoveredRoute?.id === route.id;
              const isLongestPath = longestPathSet.has(route.id);
              const isJustClaimed = lastClaim?.routeId === route.id;

              const colorSpec =
                route.color === 'gray' ? GRAY_ROUTE_STYLE : CARD_TYPE_MAP[route.color] || GRAY_ROUTE_STYLE;

              return (
                <g
                  key={route.id}
                  data-route-clickable={isClaimable ? 'true' : undefined}
                  onMouseEnter={() => setHoveredRoute(route)}
                  onMouseLeave={() => setHoveredRoute((prev) => (prev?.id === route.id ? null : prev))}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (isClaimable && onSelectRoute) {
                      onSelectRoute(route);
                    }
                  }}
                  style={{
                    cursor: isClaimable ? 'pointer' : isLocked ? 'not-allowed' : 'default',
                    opacity: isLocked ? 0.34 : 1,
                  }}
                >
                  {/* Wide invisible hit target for easy clicking & hovering */}
                  <path d={pathD} fill="none" stroke="transparent" strokeWidth="20" />

                  {/* Subtle tie-rail under-track */}
                  <path
                    d={pathD}
                    fill="none"
                    stroke="#3b2a19"
                    strokeOpacity={owner ? 0.35 : 0.25}
                    strokeWidth="2"
                  />

                  {/* Claimable glow halo */}
                  {isClaimable && (
                    <path
                      d={pathD}
                      fill="none"
                      stroke={isHovered ? '#fde047' : '#f59e0b'}
                      strokeOpacity={isHovered ? 0.92 : 0.32}
                      strokeWidth={isHovered ? 18 : 14}
                      strokeLinecap="round"
                    />
                  )}

                  {/* Longest Continuous Path Animated Golden Glow */}
                  {isLongestPath && (
                    <>
                      <path
                        d={pathD}
                        fill="none"
                        stroke="#facc15"
                        strokeOpacity="0.55"
                        strokeWidth="22"
                        strokeLinecap="round"
                        filter="url(#goldGlow)"
                      />
                      <path
                        d={pathD}
                        fill="none"
                        stroke="#fffbeb"
                        strokeWidth="5"
                        strokeDasharray="10 8"
                        strokeLinecap="round"
                        className="animate-dash-flow"
                      />
                    </>
                  )}

                  {/* Route Car Segments */}
                  {segments.map((seg) => {
                    const halfW = seg.width / 2;
                    const halfH = seg.height / 2;

                    if (owner && ownerColor) {
                      // Claimed: 3D-styled player train carriage
                      return (
                        <g
                          key={seg.index}
                          transform={`translate(${seg.x.toFixed(1)}, ${seg.y.toFixed(1)}) rotate(${seg.angle.toFixed(1)})`}
                          filter="url(#trainShadow)"
                        >
                          <g
                            className={isJustClaimed ? 'animate-train-pop' : undefined}
                            style={isJustClaimed ? { animationDelay: `${seg.index * 70}ms` } : undefined}
                          >
                            <rect
                              x={-halfW}
                              y={-halfH - 0.8}
                              width={seg.width}
                              height={seg.height + 1.6}
                              rx="3.2"
                              fill={ownerColor.fill}
                              stroke={owner.color === 'black' ? '#e4e4e7' : '#fff8e7'}
                              strokeWidth="1.6"
                            />
                            {/* Roof highlight */}
                            <rect
                              x={-halfW + 2.5}
                              y={-halfH + 1.5}
                              width={Math.max(4, seg.width - 5)}
                              height={Math.max(2, seg.height * 0.35)}
                              rx="1.2"
                              fill="#ffffff"
                              fillOpacity={owner.color === 'yellow' ? 0.5 : 0.28}
                            />
                            {/* Coupler dots */}
                            <circle cx={-halfW + 2} cy="0" r="1.2" fill="#1c1917" />
                            <circle cx={halfW - 2} cy="0" r="1.2" fill="#1c1917" />
                          </g>
                        </g>
                      );
                    }

                    // Unclaimed route slot with colorblind-friendly symbol
                    return (
                      <g
                        key={seg.index}
                        transform={`translate(${seg.x.toFixed(1)}, ${seg.y.toFixed(1)}) rotate(${seg.angle.toFixed(1)})`}
                      >
                        <rect
                          x={-halfW}
                          y={-halfH}
                          width={seg.width}
                          height={seg.height}
                          rx="2.6"
                          fill={colorSpec.trackFill}
                          stroke={isHovered && isClaimable ? '#fef08a' : colorSpec.trackStroke}
                          strokeWidth={isHovered && isClaimable ? '2' : '1.4'}
                        />
                        <text
                          x="0"
                          y="0.6"
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize="7.5"
                          fontWeight="bold"
                          fill={colorSpec.text}
                          fillOpacity="0.9"
                          pointerEvents="none"
                        >
                          {colorSpec.symbol}
                        </text>
                      </g>
                    );
                  })}

                  {/* Locked Padlock Icon for blocked Double Route in 2-3p mode */}
                  {isLocked && (
                    <g transform={`translate(${mid.x.toFixed(1)}, ${mid.y.toFixed(1)})`} pointerEvents="none">
                      <circle cx="0" cy="0" r="9.5" fill="#1c1917" stroke="#f59e0b" strokeWidth="1.2" />
                      <text
                        x="0"
                        y="0.5"
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize="10"
                      >
                        🔒
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>

          {/* =============================================================== */}
          {/* LAYER 2: TICKET HOVER HIGHLIGHT ARC & PULSING RINGS             */}
          {/* =============================================================== */}
          {highlightArcD && highlightCityA && highlightCityB && (
            <g pointerEvents="none">
              <path
                d={highlightArcD}
                fill="none"
                stroke="#f59e0b"
                strokeWidth="5"
                strokeOpacity="0.35"
                strokeLinecap="round"
              />
              <path
                d={highlightArcD}
                fill="none"
                stroke="#fde047"
                strokeWidth="3"
                strokeDasharray="10 8"
                strokeLinecap="round"
                className="animate-dash-flow"
              />
              {[highlightCityA, highlightCityB].map((city) => (
                <g key={`hl-${city.id}`} transform={`translate(${city.x}, ${city.y})`}>
                  <circle cx="0" cy="0" r="14" fill="none" stroke="#facc15" className="animate-pulse-ring" />
                  <circle cx="0" cy="0" r="12" fill="#facc15" fillOpacity="0.35" stroke="#fef08a" strokeWidth="2.5" />
                </g>
              ))}
            </g>
          )}

          {/* =============================================================== */}
          {/* LAYER 3: 36 CITY NODES & VINTAGE STATION LABELS                 */}
          {/* =============================================================== */}
          <g>
            {mapData.cities.map((city) => {
              const offset = CITY_LABEL_OFFSETS[city.id] || { dx: 0, dy: -15, anchor: 'middle' };
              const isHighlighted =
                highlightedTicket &&
                (highlightedTicket.cityA === city.id || highlightedTicket.cityB === city.id);

              return (
                <g key={city.id} transform={`translate(${city.x}, ${city.y})`} pointerEvents="none">
                  {/* City Station Pin */}
                  <circle
                    cx="0"
                    cy="0"
                    r={isHighlighted ? 9.5 : 7}
                    fill={isHighlighted ? '#facc15' : '#fef3c7'}
                    stroke={isHighlighted ? '#78350f' : '#3b2410'}
                    strokeWidth={isHighlighted ? 3 : 2.3}
                  />
                  <circle cx="0" cy="0" r="2.6" fill={isHighlighted ? '#991b1b' : '#78350f'} />

                  {/* Crisp haloed station name */}
                  <text
                    x={offset.dx}
                    y={offset.dy}
                    textAnchor={offset.anchor}
                    fontSize={isHighlighted ? '13.5' : '11.5'}
                    fontWeight="800"
                    stroke="#fdf6e3"
                    strokeWidth="4"
                    strokeLinejoin="round"
                    paintOrder="stroke"
                    fill={isHighlighted ? '#991b1b' : '#26180b'}
                  >
                    {city.name}
                  </text>
                </g>
              );
            })}
          </g>

          {/* =============================================================== */}
          {/* LAYER 4: FLOATING +POINTS ON LAST CLAIMED ROUTE                 */}
          {/* =============================================================== */}
          {lastClaim && lastClaimGeo && (
            <g
              key={`claim-float-${lastClaim.seq}`}
              transform={`translate(${lastClaimGeo.mid.x.toFixed(1)}, ${lastClaimGeo.mid.y.toFixed(1)})`}
              pointerEvents="none"
            >
              <g className="animate-float-score">
                <rect x="-24" y="-14" width="48" height="24" rx="12" fill="#1c1208" stroke="#facc15" strokeWidth="2" />
                <text
                  x="0"
                  y="0"
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize="13"
                  fontWeight="900"
                  fill="#fde047"
                >
                  +{lastClaim.points}
                </text>
              </g>
            </g>
          )}
        </svg>
      </div>

      {/* Floating Route Hover Tooltip */}
      {hoveredRoute && (
        <div
          className="absolute z-30 pointer-events-none px-3 py-2 rounded-xl bg-[#1a120b]/95 border border-amber-400/55 shadow-xl text-xs whitespace-nowrap"
          style={{
            left: Math.min((containerRef.current?.clientWidth || 700) - 240, Math.max(12, tooltipPos.x + 14)),
            top: Math.max(12, tooltipPos.y - 54),
          }}
        >
          <div className="font-extrabold text-amber-100">
            {citiesById[hoveredRoute.cityA]?.name} – {citiesById[hoveredRoute.cityB]?.name}
          </div>
          <div className="text-amber-200/85 flex items-center gap-2 mt-0.5">
            <span>ยาว {hoveredRoute.length} ช่อง</span>
            <span>•</span>
            <span className="text-amber-300 font-bold">+{ROUTE_SCORES[hoveredRoute.length]} คะแนน</span>
            <span>•</span>
            <span>
              {hoveredRoute.color === 'gray'
                ? 'สีใดก็ได้'
                : CARD_TYPE_MAP[hoveredRoute.color]?.labelTh || hoveredRoute.color}
            </span>
          </div>
          {gameState?.claimedRoutes?.[hoveredRoute.id] ? (
            <div className="text-[11px] text-stone-300 mt-0.5">
              ยึดโดย: <span className="font-bold text-white">{playersById[gameState.claimedRoutes[hoveredRoute.id]]?.name}</span>
            </div>
          ) : lockedSet.has(hoveredRoute.id) ? (
            <div className="text-[11px] text-red-300 font-bold mt-0.5">
              🔒 ปิดตาย (กฎเส้นทางคู่ 2–3 คน)
            </div>
          ) : claimableRouteIds.has(hoveredRoute.id) ? (
            <div className="text-[11px] text-emerald-300 font-bold mt-0.5">
              ✨ คลิกเพื่อวางรถไฟยึดเส้นทางนี้
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
