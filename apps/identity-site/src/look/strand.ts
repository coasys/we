import { icon, type IconName, svg } from './svg';

/**
 * The key log drawn as a strand of linked rings, after the Coasys logo: rings of one size that
 * overlap, and the petal where two meet. A ring is one line of the log; the petal is the link, as
 * each line holds on to the one before it. `ring` and `petal` also draw single parts.
 */
export interface LogLine {
  /** `words` is the change of the master key with the 12 words. */
  kind: 'start' | 'add' | 'remove' | 'words';
  icon?: IconName;
  /** The device this line adds. */
  adds?: string;
  /** The devices this line removes. */
  ends?: string[];
}

const KEY = 'var(--key)';
const OFF = 'var(--key-off)';
const BAD = 'var(--danger)';
const PAGE = 'var(--page)';

const round = (n: number) => Number(n.toFixed(2));
const within = (n: number) => Math.max(0, Math.min(1, n));

/** Which devices count after line `last`: the state follows from the lines, as in the real log. */
export function devicesAfter(lines: LogLine[], last: number): string[] {
  const devices = new Set<string>();
  for (const { adds, ends } of lines.slice(0, last + 1)) {
    if (adds) devices.add(adds);
    for (const id of ends ?? []) devices.delete(id);
  }
  return [...devices];
}

export interface RingState {
  /** How much of the ring is drawn, 0 to 1. */
  drawn?: number;
  /** The key of this line has ended. */
  ended?: boolean;
  /** Not there yet: a dotted outline. */
  ghost?: boolean;
  bad?: boolean;
}

/** One ring of radius `r` around 0,0. */
export function ring(line: LogLine, r: number, { drawn = 1, ended, ghost, bad }: RingState = {}): SVGGElement {
  const width = r * 0.21;
  if (ghost) {
    return svg(
      'g',
      {},
      svg('circle', {
        r,
        fill: 'none',
        stroke: OFF,
        'stroke-width': round(width * 0.32),
        'stroke-dasharray': `${round(r * 0.1)} ${round(r * 0.16)}`,
        opacity: 0.55,
      }),
    );
  }
  const colour = bad ? BAD : ended || line.kind === 'remove' ? OFF : KEY;
  const inside = within((drawn - 0.55) / 0.45);
  const around = 2 * Math.PI * r;
  const outline =
    line.kind === 'words'
      ? // Twelve words: twelve beads.
        Array.from({ length: 12 }, (_, i) => {
          const angle = (i / 12) * 2 * Math.PI - Math.PI / 2;
          const size = within(drawn * 12 - i);
          return svg('circle', {
            cx: round(r * Math.cos(angle)),
            cy: round(r * Math.sin(angle)),
            r: round(width * 0.72 * size),
            fill: colour,
            stroke: PAGE,
            'stroke-width': round(width * 0.42 * size),
            'paint-order': 'stroke',
          });
        })
      : [
          svg('circle', {
            r,
            fill: 'none',
            stroke: colour,
            'stroke-width': round(width),
            'stroke-dasharray': `${round(around * drawn)} ${round(around + 5)}`,
            transform: 'rotate(-90)',
          }),
        ];
  const name = line.kind === 'words' ? 'turn' : line.icon;
  return svg(
    'g',
    {},
    ...outline,
    line.kind === 'start' && svg('circle', { r: round(r * 0.62 * inside), fill: colour }),
    svg(
      'g',
      { opacity: round(inside) },
      line.kind === 'start' ? icon('person', r * 0.82, PAGE, 2.3) : name && icon(name, r * 0.8, colour, 2.2),
      line.kind === 'remove' &&
        svg('path', {
          d: `M${round(-r * 0.42)} ${round(r * 0.42)}L${round(r * 0.42)} ${round(-r * 0.42)}`,
          stroke: colour,
          'stroke-width': round(width * 0.5),
          'stroke-linecap': 'round',
        }),
    ),
  );
}

/** The petal where two rings of radius `r`, `step` apart, meet. */
function petal(r: number, step: number, fill: string, scale: number): SVGPathElement {
  const half = round(Math.sqrt(r * r - (step * step) / 4));
  return svg('path', {
    d: `M${-half} 0A${r} ${r} 0 0 1 ${half} 0A${r} ${r} 0 0 1 ${-half} 0Z`,
    fill,
    transform: `scale(${round(scale)})`,
  });
}

export interface StrandState {
  /** The line the strand is seen from; later ones are not there yet. The last one when not given. */
  at?: number;
  /** The first line that no longer fits the one before it, or -1. */
  brokenAt?: number;
  /** How much of the ring at `at` is drawn, 0 to 1. */
  drawn?: number;
  /** The last line stands on top. */
  newestFirst?: boolean;
}

/** Draws the rings of `lines` beside the items of `list` (`.strand` in `base.css`), in place of what was there. */
export function paintStrand(
  list: HTMLElement,
  lines: LogLine[],
  { at = lines.length - 1, brokenAt = -1, drawn = 1, newestFirst = false }: StrandState = {},
): void {
  const style = getComputedStyle(list);
  const size = parseFloat(style.getPropertyValue('--ring')) || 43;
  const step = parseFloat(style.getPropertyValue('--step')) || 69;
  const r = round(size * 0.945);
  const broken = (i: number) => brokenAt >= 0 && i >= brokenAt;
  const x = (i: number) => round(size * (broken(i) ? 1.46 : 1.12));
  const y = (i: number) => ((newestFirst ? lines.length - 1 - i : i) + 0.5) * step;
  const counting = new Set(devicesAfter(lines, at));

  const drawRing = (line: LogLine, i: number) =>
    svg(
      'g',
      { transform: `translate(${x(i)} ${y(i)})` },
      ring(line, r, {
        ghost: i > at,
        ended: line.kind === 'add' && line.adds !== undefined && !counting.has(line.adds),
        bad: broken(i + 1),
        drawn: i === at ? drawn : 1,
      }),
    );
  const rings = lines.map(drawRing);
  // The beads of the 12 words lie on top of the rings beside them.
  const inOrder = [
    ...rings.filter((_, i) => lines[i].kind !== 'words'),
    ...rings.filter((_, i) => lines[i].kind === 'words'),
  ];
  const links = lines.flatMap((line, i) => {
    if (!i || i > at || i === brokenAt || line.kind === 'words' || lines[i - 1].kind === 'words') return [];
    const scale = i === at ? within(drawn * 2 - 1) : 1;
    return [
      svg(
        'g',
        { transform: `translate(${x(i)} ${(y(i) + y(i - 1)) / 2})` },
        petal(r, step, broken(i) ? BAD : KEY, scale),
      ),
    ];
  });
  list.querySelector(':scope > svg')?.remove();
  list.prepend(svg('svg', { width: 80, height: step * lines.length, 'aria-hidden': 'true' }, ...inOrder, ...links));
}

/** Reads the lines of a strand from its items: `data-kind`, and `data-icon`, `data-adds`, `data-ends`. */
export function readLines(list: HTMLElement): LogLine[] {
  return [...list.querySelectorAll<HTMLElement>(':scope > li')].map(({ dataset }) => ({
    kind: dataset.kind as LogLine['kind'],
    icon: dataset.icon as IconName | undefined,
    adds: dataset.adds,
    ends: dataset.ends?.split(' '),
  }));
}
