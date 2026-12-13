/**
 * SVG path data for the marks that are not plain boxes or circles: arcs (rings and pies), lines and
 * areas. Angles are radians clockwise from twelve o'clock, as a clock face and a Vega-Lite arc both
 * read them.
 */

const r2 = (n: number) => Math.round(n * 100) / 100;

const point = (cx: number, cy: number, r: number, a: number): [number, number] => [
  cx + r * Math.sin(a),
  cy - r * Math.cos(a),
];

/**
 * A ring segment (or a pie slice when `inner` is 0) from angle `a0` to `a1`, with an optional gap
 * `pad` (radians) taken from each side.
 */
export function arcPath(cx: number, cy: number, inner: number, outer: number, a0: number, a1: number, pad = 0): string {
  let start = Math.min(a0, a1);
  let end = Math.max(a0, a1);
  if (pad > 0 && end - start > pad) {
    start += pad / 2;
    end -= pad / 2;
  }
  const sweep = end - start;
  if (!(outer > 0) || !(sweep > 0)) return '';
  // A whole ring is drawn as two halves: an arc command cannot go all the way round.
  if (sweep >= Math.PI * 2 - 1e-9) {
    const ring = (r: number, dir: 0 | 1) => {
      const [x0, y0] = point(cx, cy, r, 0);
      const [x1, y1] = point(cx, cy, r, Math.PI);
      return `M${r2(x0)},${r2(y0)}A${r2(r)},${r2(r)} 0 1 ${dir} ${r2(x1)},${r2(y1)}A${r2(r)},${r2(r)} 0 1 ${dir} ${r2(x0)},${r2(y0)}Z`;
    };
    return inner > 0 ? `${ring(outer, 1)}${ring(inner, 0)}` : ring(outer, 1);
  }
  const large = sweep > Math.PI ? 1 : 0;
  const [ox0, oy0] = point(cx, cy, outer, start);
  const [ox1, oy1] = point(cx, cy, outer, end);
  let d = `M${r2(ox0)},${r2(oy0)}A${r2(outer)},${r2(outer)} 0 ${large} 1 ${r2(ox1)},${r2(oy1)}`;
  if (inner > 0) {
    const [ix1, iy1] = point(cx, cy, inner, end);
    const [ix0, iy0] = point(cx, cy, inner, start);
    d += `L${r2(ix1)},${r2(iy1)}A${r2(inner)},${r2(inner)} 0 ${large} 0 ${r2(ix0)},${r2(iy0)}Z`;
  } else {
    d += `L${r2(cx)},${r2(cy)}Z`;
  }
  return d;
}

/** The middle of a ring segment, where its label or slot goes. */
export function arcCentre(
  cx: number,
  cy: number,
  inner: number,
  outer: number,
  a0: number,
  a1: number,
): { x: number; y: number } {
  const [x, y] = point(cx, cy, (inner + outer) / 2, (a0 + a1) / 2);
  return { x, y };
}

export function polarPoint(cx: number, cy: number, r: number, a: number): { x: number; y: number } {
  const [x, y] = point(cx, cy, r, a);
  return { x, y };
}

/** A polyline through points, or a staircase when `step`. Gaps (non-finite points) break the line. */
export function linePath(points: [number, number][], step = false): string {
  let d = '';
  let open = false;
  let prev: [number, number] | null = null;
  for (const p of points) {
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
      open = false;
      prev = null;
      continue;
    }
    if (!open) {
      d += `M${r2(p[0])},${r2(p[1])}`;
      open = true;
    } else if (step && prev) {
      d += `H${r2(p[0])}V${r2(p[1])}`;
    } else {
      d += `L${r2(p[0])},${r2(p[1])}`;
    }
    prev = p;
  }
  return d;
}

/** A filled band between a top line and a bottom line given point by point. */
export function areaPath(top: [number, number][], bottom: [number, number][], step = false): string {
  const t = top.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  const b = bottom.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (!t.length) return '';
  const upper = linePath(t, step);
  const lower = linePath([...b].reverse(), step).replace(/^M/, 'L');
  return `${upper}${lower}Z`;
}
