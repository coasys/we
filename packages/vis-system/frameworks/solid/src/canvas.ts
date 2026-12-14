/**
 * The canvas path: the same scene drawn onto a 2D canvas, for charts with more marks than the DOM
 * draws comfortably, and hit-tested by geometry since there are no elements to receive events.
 */
import type { Scene, SceneMark } from '@we/vis-core';

/**
 * Colours as the canvas needs them. A scene's colours are CSS (`var(--we-role-accent)`, a
 * `color-mix`), which a canvas cannot read; a probe element computes each one, once per draw.
 */
export function cssColourReader(host: HTMLElement): ((value: string | undefined) => string) & { dispose(): void } {
  const probe = document.createElement('span');
  probe.style.display = 'none';
  host.append(probe);
  const cache = new Map<string, string>();
  const read = (value: string | undefined) => {
    if (!value || value === 'none') return 'transparent';
    let hit = cache.get(value);
    if (hit === undefined) {
      probe.style.color = '';
      probe.style.color = value;
      hit = getComputedStyle(probe).color || value;
      cache.set(value, hit);
    }
    return hit;
  };
  return Object.assign(read, { dispose: () => probe.remove() });
}

function shape(ctx: CanvasRenderingContext2D, m: SceneMark): Path2D | null {
  const p = new Path2D();
  switch (m.kind) {
    case 'path':
      return m.d ? new Path2D(m.d) : null;
    case 'rect':
      if (m.rx && 'roundRect' in p) p.roundRect(m.x ?? 0, m.y ?? 0, m.width ?? 0, m.height ?? 0, m.rx);
      else p.rect(m.x ?? 0, m.y ?? 0, m.width ?? 0, m.height ?? 0);
      return p;
    case 'circle':
      p.arc(m.cx ?? 0, m.cy ?? 0, m.r ?? 0, 0, Math.PI * 2);
      return p;
    case 'line':
      p.moveTo(m.x1 ?? 0, m.y1 ?? 0);
      p.lineTo(m.x2 ?? 0, m.y2 ?? 0);
      return p;
    default:
      void ctx;
      return null;
  }
}

const ALIGN: Record<string, CanvasTextAlign> = { start: 'left', middle: 'center', end: 'right' };
const BASELINE: Record<string, CanvasTextBaseline> = { hanging: 'top', middle: 'middle', alphabetic: 'alphabetic' };

/** Draw the scene. Data marks are clipped to the plot when the chart is cartesian, as the SVG path does. */
export function drawScene(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  colour: (value: string | undefined) => string,
  emphasis: (m: SceneMark, i: number) => { opacity: number; ring: string | null },
  font: string,
): void {
  ctx.clearRect(0, 0, scene.width, scene.height);
  scene.marks.forEach((m, i) => {
    const { opacity, ring } = emphasis(m, i);
    ctx.save();
    if (m.role === 'data' && !scene.polar && !m.unclipped) {
      ctx.beginPath();
      ctx.rect(scene.plot.x, scene.plot.y, scene.plot.width, scene.plot.height);
      ctx.clip();
    }
    ctx.globalAlpha = opacity;
    if (m.kind === 'text') {
      ctx.font = `${m.fontWeight ?? 400} ${m.fontSize ?? 11}px ${font}`;
      ctx.textAlign = ALIGN[m.anchor ?? 'middle'];
      ctx.textBaseline = BASELINE[m.baseline ?? 'middle'];
      if (m.halo) {
        ctx.strokeStyle = colour(m.halo);
        ctx.lineWidth = m.haloWidth ?? 4;
        ctx.lineJoin = 'round';
        ctx.strokeText(m.text ?? '', m.x ?? 0, m.y ?? 0);
      }
      ctx.fillStyle = colour(m.fill);
      ctx.fillText(m.text ?? '', m.x ?? 0, m.y ?? 0);
    } else {
      const p = shape(ctx, m);
      if (p) {
        if (m.fill && m.fill !== 'none' && m.kind !== 'line') {
          ctx.fillStyle = colour(m.fill);
          ctx.fill(p);
        }
        if (m.stroke) {
          ctx.strokeStyle = colour(m.stroke);
          ctx.lineWidth = m.strokeWidth ?? 1;
          ctx.setLineDash(m.strokeDash ?? []);
          ctx.stroke(p);
        }
        if (ring) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = colour(ring);
          ctx.lineWidth = 2;
          ctx.setLineDash([]);
          ctx.stroke(p);
        }
      }
    }
    ctx.restore();
  });
}

/** The index of the topmost selectable mark under a point, or -1. */
export function hitScene(ctx: CanvasRenderingContext2D | null, scene: Scene, x: number, y: number, scale = 1): number {
  for (let i = scene.marks.length - 1; i >= 0; i--) {
    const m = scene.marks[i];
    if (!m.selectable || m.role !== 'data') continue;
    switch (m.kind) {
      case 'rect':
        if (x >= (m.x ?? 0) && x <= (m.x ?? 0) + (m.width ?? 0) && y >= (m.y ?? 0) && y <= (m.y ?? 0) + (m.height ?? 0))
          return i;
        break;
      case 'circle':
        if (Math.hypot(x - (m.cx ?? 0), y - (m.cy ?? 0)) <= Math.max(4, m.r ?? 0)) return i;
        break;
      case 'line': {
        const [x1, y1, x2, y2] = [m.x1 ?? 0, m.y1 ?? 0, m.x2 ?? 0, m.y2 ?? 0];
        const len = Math.hypot(x2 - x1, y2 - y1) || 1;
        const t = Math.max(0, Math.min(1, ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / (len * len)));
        if (Math.hypot(x - (x1 + t * (x2 - x1)), y - (y1 + t * (y2 - y1))) <= 4) return i;
        break;
      }
      case 'path':
        if (ctx && m.d) {
          const p = new Path2D(m.d);
          if (
            m.fill && m.fill !== 'none'
              ? ctx.isPointInPath(p, x * scale, y * scale)
              : ctx.isPointInStroke(p, x * scale, y * scale)
          )
            return i;
        }
        break;
      case 'text':
        if (
          Math.abs(x - (m.x ?? 0)) <= ((m.text?.length ?? 0) * (m.fontSize ?? 11)) / 2 &&
          Math.abs(y - (m.y ?? 0)) <= (m.fontSize ?? 11)
        )
          return i;
        break;
    }
  }
  return -1;
}
