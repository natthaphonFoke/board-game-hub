import React, { useMemo, useRef, useState } from 'react';
import {
  CARD_TYPE_MAP,
  GRAY_ROUTE_STYLE,
  MAP_BG_IMAGE,
  PLAYER_COLOR_MAP,
  ROUTE_SCORES,
} from '../constants/cards';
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
    setTransform((prev) => ({
      ...prev,
      scale: Math.max(0.85, Math.min(2.8, prev.scale * delta)),
    }));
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
      x: Math.max(-520, Math.min(520, dragStartRef.current.origX + dx)),
      y: Math.max(-360, Math.min(360, dragStartRef.current.origY + dy)),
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
        กำลังโหลดแผนที่...
      </div>
    );
  }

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
        'relative w-full h-full overflow-hidden rounded-2xl border border-amber-600/45 shadow-2xl select-none bg-[#221911]',
        dragging ? 'cursor-grabbing' : 'cursor-grab',
      ].join(' ')}
    >
      {/* Minimal Zoom Controls */}
      <div className="absolute top-2.5 right-2.5 z-20 flex items-center gap-0.5 bg-[#1b130c]/80 backdrop-blur-md border border-amber-500/35 rounded-xl p-1 shadow-lg">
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
          className="w-7 h-7 rounded-lg hover:bg-amber-500/20 text-amber-200 font-bold text-xs cursor-pointer"
        >
          ↺
        </button>
      </div>

      {/* SVG Map Canvas */}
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
            <filter id="trainShadow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="1.8" stdDeviation="1.4" floodColor="#140c05" floodOpacity="0.65" />
            </filter>
            <filter id="goldGlow" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Real Vintage Cartography Map Background */}
          <image
            href={MAP_BG_IMAGE}
            x="0"
            y="0"
            width="1200"
            height="800"
            preserveAspectRatio="none"
          />

          {/* Subtle Title in Top Ribbon of Map */}
          <text
            x="600"
            y="38"
            textAnchor="middle"
            fontFamily="Cinzel, Georgia, serif"
            fontSize="14"
            fontWeight="700"
            letterSpacing="3"
            fill="#4b3218"
            pointerEvents="none"
          >
            TICKET TO RIDE
          </text>

          {/* LAYER 1: 100 RAILWAY ROUTES */}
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
                    if (isClaimable && onSelectRoute) onSelectRoute(route);
                  }}
                  style={{
                    cursor: isClaimable ? 'pointer' : isLocked ? 'not-allowed' : 'default',
                    opacity: isLocked ? 0.34 : 1,
                  }}
                >
                  {/* Wide hit target */}
                  <path d={pathD} fill="none" stroke="transparent" strokeWidth="20" />

                  {/* Under-track line */}
                  <path
                    d={pathD}
                    fill="none"
                    stroke="#2b1e11"
                    strokeOpacity={owner ? 0.45 : 0.35}
                    strokeWidth="2.2"
                  />

                  {/* Claimable glow */}
                  {isClaimable && (
                    <path
                      d={pathD}
                      fill="none"
                      stroke={isHovered ? '#fde047' : '#f59e0b'}
                      strokeOpacity={isHovered ? 0.92 : 0.34}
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
                        strokeOpacity="0.6"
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

                  {/* Route Segments */}
                  {segments.map((seg) => {
                    const halfW = seg.width / 2;
                    const halfH = seg.height / 2;

                    if (owner && ownerColor) {
                      return (
                        <g
                          key={seg.index}
                          transform={`translate(${seg.x.toFixed(1)}, ${seg.y.toFixed(1)}) rotate(${seg.angle.toFixed(1)})`}
                          filter="url(#trainShadow)"
                        >
                          <g
                            className={isJustClaimed ? 'animate-train-pop' : undefined}
                            style={isJustClaimed ? { animationDelay: `${seg.index * 65}ms` } : undefined}
                          >
                            <rect
                              x={-halfW}
                              y={-halfH - 0.8}
                              width={seg.width}
                              height={seg.height + 1.6}
                              rx="3"
                              fill={ownerColor.fill}
                              stroke={owner.color === 'black' ? '#e4e4e7' : '#fff8e7'}
                              strokeWidth="1.6"
                            />
                            <rect
                              x={-halfW + 2.5}
                              y={-halfH + 1.5}
                              width={Math.max(4, seg.width - 5)}
                              height={Math.max(2, seg.height * 0.34)}
                              rx="1.2"
                              fill="#ffffff"
                              fillOpacity={owner.color === 'yellow' ? 0.5 : 0.28}
                            />
                          </g>
                        </g>
                      );
                    }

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
                          fillOpacity="0.93"
                          stroke={isHovered && isClaimable ? '#fef08a' : colorSpec.trackStroke}
                          strokeWidth={isHovered && isClaimable ? '2' : '1.4'}
                        />
                        <text
                          x="0"
                          y="0.5"
                          textAnchor="middle"
                          dominantBaseline="central"
                          fontSize="7"
                          fontWeight="bold"
                          fill={colorSpec.text}
                          fillOpacity="0.88"
                          pointerEvents="none"
                        >
                          {colorSpec.symbol}
                        </text>
                      </g>
                    );
                  })}

                  {/* Locked Double Route Padlock */}
                  {isLocked && (
                    <g transform={`translate(${mid.x.toFixed(1)}, ${mid.y.toFixed(1)})`} pointerEvents="none">
                      <circle cx="0" cy="0" r="9" fill="#1c1917" stroke="#f59e0b" strokeWidth="1.2" />
                      <text x="0" y="0.5" textAnchor="middle" dominantBaseline="central" fontSize="9.5">
                        🔒
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>

          {/* LAYER 2: TICKET HOVER HIGHLIGHT ARC */}
          {highlightArcD && highlightCityA && highlightCityB && (
            <g pointerEvents="none">
              <path
                d={highlightArcD}
                fill="none"
                stroke="#f59e0b"
                strokeWidth="5"
                strokeOpacity="0.38"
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
                  <circle cx="0" cy="0" r="11" fill="#facc15" fillOpacity="0.4" stroke="#fef08a" strokeWidth="2.5" />
                </g>
              ))}
            </g>
          )}

          {/* LAYER 3: 36 CITY NODES */}
          <g>
            {mapData.cities.map((city) => {
              const offset = CITY_LABEL_OFFSETS[city.id] || { dx: 0, dy: -15, anchor: 'middle' };
              const isHighlighted =
                highlightedTicket &&
                (highlightedTicket.cityA === city.id || highlightedTicket.cityB === city.id);

              return (
                <g key={city.id} transform={`translate(${city.x}, ${city.y})`} pointerEvents="none">
                  <circle
                    cx="0"
                    cy="0"
                    r={isHighlighted ? 9.5 : 6.8}
                    fill={isHighlighted ? '#facc15' : '#fef3c7'}
                    stroke={isHighlighted ? '#78350f' : '#2e1c0c'}
                    strokeWidth={isHighlighted ? 2.8 : 2.2}
                  />
                  <circle cx="0" cy="0" r="2.5" fill={isHighlighted ? '#991b1b' : '#78350f'} />
                  <text
                    x={offset.dx}
                    y={offset.dy}
                    textAnchor={offset.anchor}
                    fontSize={isHighlighted ? '13.5' : '11.5'}
                    fontWeight="800"
                    stroke="#fdf6e3"
                    strokeWidth="3.8"
                    strokeLinejoin="round"
                    paintOrder="stroke"
                    fill={isHighlighted ? '#991b1b' : '#221408'}
                  >
                    {city.name}
                  </text>
                </g>
              );
            })}
          </g>

          {/* LAYER 4: FLOATING +POINTS */}
          {lastClaim && lastClaimGeo && (
            <g
              key={`claim-float-${lastClaim.seq}`}
              transform={`translate(${lastClaimGeo.mid.x.toFixed(1)}, ${lastClaimGeo.mid.y.toFixed(1)})`}
              pointerEvents="none"
            >
              <g className="animate-float-score">
                <rect x="-24" y="-14" width="48" height="24" rx="12" fill="#1c1208" stroke="#facc15" strokeWidth="2" />
                <text x="0" y="0" textAnchor="middle" dominantBaseline="central" fontSize="13" fontWeight="900" fill="#fde047">
                  +{lastClaim.points}
                </text>
              </g>
            </g>
          )}
        </svg>
      </div>

      {/* Compact Route Tooltip */}
      {hoveredRoute && (
        <div
          className="absolute z-30 pointer-events-none px-2.5 py-1.5 rounded-xl bg-[#1a120b]/95 border border-amber-400/50 shadow-xl text-xs whitespace-nowrap"
          style={{
            left: Math.min((containerRef.current?.clientWidth || 700) - 220, Math.max(12, tooltipPos.x + 14)),
            top: Math.max(12, tooltipPos.y - 48),
          }}
        >
          <div className="font-extrabold text-amber-100">
            {citiesById[hoveredRoute.cityA]?.name} – {citiesById[hoveredRoute.cityB]?.name}
          </div>
          <div className="text-[11px] text-amber-200/85 flex items-center gap-1.5 mt-0.5">
            <span>{hoveredRoute.length} ช่อง</span>
            <span>•</span>
            <span className="text-amber-300 font-bold">+{ROUTE_SCORES[hoveredRoute.length]}</span>
            {gameState?.claimedRoutes?.[hoveredRoute.id] && (
              <>
                <span>•</span>
                <span className="text-white font-bold">
                  {playersById[gameState.claimedRoutes[hoveredRoute.id]]?.name}
                </span>
              </>
            )}
            {lockedSet.has(hoveredRoute.id) && <span className="text-red-300 font-bold">• 🔒</span>}
            {claimableRouteIds.has(hoveredRoute.id) && (
              <span className="text-emerald-300 font-bold">• คลิกยึด</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
