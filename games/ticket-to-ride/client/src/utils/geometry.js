/**
 * Map geometry utilities for Ticket to Ride (USA 1200x800 SVG).
 * Computes smooth curves for routes that would otherwise clip neighboring cities
 * (especially r017 Los Angeles - El Paso curving south around Phoenix),
 * perpendicular parallel offsets for double routes, and individual train-car segment boxes.
 */

// Custom quadratic Bezier bend offsets (signed pixels along perpendicular normal of cityA -> cityB)
// Positive/negative sign bends route cleanly around nearby cities just like the official 2004 board.
const ROUTE_CURVES = {
  // r017: Los Angeles (182,575) -> El Paso (450,625) curves southward around Phoenix (315,580)
  r017: 62,
  // r009/r010: Portland -> San Francisco curves gently along the Pacific coast
  r009: 28,
  r010: 28,
  // r013/r014: San Francisco -> Los Angeles curves slightly along California coast
  r013: 20,
  r014: 20,
  // r008: Portland -> Salt Lake City slight northern arch
  r008: -16,
  // r018: Calgary -> Winnipeg gentle northern arch
  r018: -20,
  // r031: Winnipeg -> Sault St. Marie gentle northern arch
  r031: -18,
  // r044: Duluth -> Toronto gentle arch across Great Lakes
  r044: -22,
  // r062: Sault St. Marie -> Montréal northern arch
  r062: -20,
  // r076: New Orleans -> Miami curves along Gulf / Florida coast
  r076: 36,
  // r089: Atlanta -> Miami slight western curve
  r089: 16,
  // r090: Miami -> Charleston gentle Atlantic curve
  r090: 22,
  // r042: El Paso -> Houston southern Texas arch
  r042: 34,
};

const DOUBLE_ROUTE_SPACING = 8.5; // Half-distance from centerline (17px center-to-center)

function evalQuadBezier(p0, p1, p2, t) {
  const u = 1 - t;
  const x = u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x;
  const y = u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y;
  const dx = 2 * u * (p1.x - p0.x) + 2 * t * (p2.x - p1.x);
  const dy = 2 * u * (p1.y - p0.y) + 2 * t * (p2.y - p1.y);
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  return { x, y, dx, dy, angle };
}

export function buildRouteGeometry(route, citiesById) {
  const a = citiesById[route.cityA];
  const b = citiesById[route.cityB];
  if (!a || !b) return null;

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy) || 1;

  // Unit perpendicular normal (rotated +90 deg in screen coordinates: pointing "right/down" of A->B)
  const nx = -dy / dist;
  const ny = dx / dist;

  const parallelShift = route.isDouble ? route.offset * DOUBLE_ROUTE_SPACING : 0;
  const curveBend = ROUTE_CURVES[route.id] || 0;

  // Offset endpoints slightly from city centers so tracks stop neatly at the city station circle
  const endTrim = Math.min(18, dist * 0.22);
  const ux = dx / dist;
  const uy = dy / dist;

  const p0 = {
    x: a.x + ux * endTrim + nx * parallelShift,
    y: a.y + uy * endTrim + ny * parallelShift,
  };
  const p2 = {
    x: b.x - ux * endTrim + nx * parallelShift,
    y: b.y - uy * endTrim + ny * parallelShift,
  };
  const p1 = {
    x: (p0.x + p2.x) / 2 + nx * curveBend,
    y: (p0.y + p2.y) / 2 + ny * curveBend,
  };

  // Approximate arc length via 24 samples so segment lengths are evenly spaced
  const SAMPLES = 24;
  const lut = [{ t: 0, s: 0, ...evalQuadBezier(p0, p1, p2, 0) }];
  let totalArc = 0;
  for (let i = 1; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    const pt = evalQuadBezier(p0, p1, p2, t);
    const prev = lut[i - 1];
    totalArc += Math.hypot(pt.x - prev.x, pt.y - prev.y);
    lut.push({ t, s: totalArc, ...pt });
  }

  function pointAtArcFraction(frac) {
    const target = frac * totalArc;
    for (let i = 1; i < lut.length; i++) {
      if (lut[i].s >= target) {
        const prev = lut[i - 1];
        const curr = lut[i];
        const span = curr.s - prev.s || 1;
        const alpha = (target - prev.s) / span;
        const t = prev.t + alpha * (curr.t - prev.t);
        return evalQuadBezier(p0, p1, p2, t);
      }
    }
    return evalQuadBezier(p0, p1, p2, 1);
  }

  const n = route.length;
  const gap = 3.5;
  const rawSegLen = (totalArc - gap * (n - 1)) / n;
  const segLen = Math.max(13, Math.min(34, rawSegLen));
  const segThickness = route.isDouble ? 11.5 : 13.5;

  const segments = [];
  for (let i = 0; i < n; i++) {
    const frac = (i + 0.5) / n;
    const pt = pointAtArcFraction(frac);
    segments.push({
      index: i,
      x: pt.x,
      y: pt.y,
      angle: pt.angle,
      width: segLen,
      height: segThickness,
    });
  }

  const mid = pointAtArcFraction(0.5);
  const pathD = `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} Q ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  const fullCityPathD = `M ${a.x} ${a.y} Q ${((a.x + b.x) / 2 + nx * (curveBend + parallelShift)).toFixed(1)} ${((a.y + b.y) / 2 + ny * (curveBend + parallelShift)).toFixed(1)} ${b.x} ${b.y}`;

  return {
    route,
    p0,
    p1,
    p2,
    mid,
    pathD,
    fullCityPathD,
    segments,
  };
}

// Compute smart label offsets for crowded cities so city names don't cover train tracks
export const CITY_LABEL_OFFSETS = {
  vancouver: { dx: 0, dy: -16, anchor: 'middle' },
  seattle: { dx: -16, dy: 4, anchor: 'end' },
  portland: { dx: -16, dy: 5, anchor: 'end' },
  san_francisco: { dx: -16, dy: 4, anchor: 'end' },
  los_angeles: { dx: -14, dy: 20, anchor: 'middle' },
  calgary: { dx: 0, dy: -16, anchor: 'middle' },
  helena: { dx: 0, dy: -16, anchor: 'middle' },
  salt_lake_city: { dx: -16, dy: -10, anchor: 'end' },
  las_vegas: { dx: -14, dy: 16, anchor: 'end' },
  phoenix: { dx: -6, dy: -14, anchor: 'middle' },
  winnipeg: { dx: 0, dy: -16, anchor: 'middle' },
  denver: { dx: 14, dy: -12, anchor: 'start' },
  santa_fe: { dx: -14, dy: 4, anchor: 'end' },
  el_paso: { dx: 0, dy: 22, anchor: 'middle' },
  duluth: { dx: 14, dy: -12, anchor: 'start' },
  omaha: { dx: -14, dy: 4, anchor: 'end' },
  kansas_city: { dx: -14, dy: 12, anchor: 'end' },
  oklahoma_city: { dx: -14, dy: 4, anchor: 'end' },
  dallas: { dx: -14, dy: 8, anchor: 'end' },
  houston: { dx: 0, dy: 22, anchor: 'middle' },
  sault_st_marie: { dx: 0, dy: -16, anchor: 'middle' },
  chicago: { dx: 14, dy: -12, anchor: 'start' },
  saint_louis: { dx: 10, dy: 18, anchor: 'start' },
  little_rock: { dx: 14, dy: 12, anchor: 'start' },
  new_orleans: { dx: 0, dy: 22, anchor: 'middle' },
  toronto: { dx: 0, dy: -16, anchor: 'middle' },
  pittsburgh: { dx: 0, dy: -15, anchor: 'middle' },
  nashville: { dx: -12, dy: 16, anchor: 'end' },
  atlanta: { dx: -12, dy: 18, anchor: 'end' },
  miami: { dx: 0, dy: 22, anchor: 'middle' },
  montreal: { dx: 0, dy: -16, anchor: 'middle' },
  boston: { dx: 16, dy: 4, anchor: 'start' },
  new_york: { dx: 16, dy: 6, anchor: 'start' },
  washington: { dx: 16, dy: 4, anchor: 'start' },
  raleigh: { dx: 16, dy: 8, anchor: 'start' },
  charleston: { dx: 16, dy: 6, anchor: 'start' },
};
