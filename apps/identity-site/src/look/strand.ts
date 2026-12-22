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
const PAGE = 'var(--page)';

const round = (n: number) => Number(n.toFixed(2));

/** Which devices count after line `last`: the state follows from the lines, as in the real log. */
export function devicesAfter(lines: LogLine[], last: number): string[] {
  const devices = new Set<string>();
  for (const { adds, ends } of lines.slice(0, last + 1)) {
    if (adds) devices.add(adds);
    for (const id of ends ?? []) devices.delete(id);
  }
  return [...devices];
}

/** One ring of radius `r` around 0,0. `ended`: the key of this line no longer counts. */
export function ring(line: LogLine, r: number, ended = false): SVGGElement {
  const width = r * 0.21;
  const colour = ended || line.kind === 'remove' ? OFF : KEY;
  const outline =
    line.kind === 'words'
      ? // Twelve words: twelve beads.
        Array.from({ length: 12 }, (_, i) => {
          const angle = (i / 12) * 2 * Math.PI - Math.PI / 2;
          return svg('circle', {
            cx: round(r * Math.cos(angle)),
            cy: round(r * Math.sin(angle)),
            r: round(width * 0.72),
            fill: colour,
            stroke: PAGE,
            'stroke-width': round(width * 0.42),
            'paint-order': 'stroke',
          });
        })
      : [svg('circle', { r, fill: 'none', stroke: colour, 'stroke-width': round(width) })];
  const name = line.kind === 'words' ? 'turn' : line.icon;
  return svg(
    'g',
    {},
    ...outline,
    line.kind === 'start' && svg('circle', { r: round(r * 0.62), fill: colour }),
    line.kind === 'start' ? icon('person', r * 0.82, PAGE, 2.3) : name && icon(name, r * 0.8, colour, 2.2),
    line.kind === 'remove' &&
      svg('path', {
        d: `M${round(-r * 0.42)} ${round(r * 0.42)}L${round(r * 0.42)} ${round(-r * 0.42)}`,
        stroke: colour,
        'stroke-width': round(width * 0.5),
        'stroke-linecap': 'round',
      }),
  );
}

/** The petal where two rings of radius `r`, `step` apart, meet. */
function petal(r: number, step: number): SVGPathElement {
  const half = round(Math.sqrt(r * r - (step * step) / 4));
  return svg('path', {
    d: `M${-half} 0A${r} ${r} 0 0 1 ${half} 0A${r} ${r} 0 0 1 ${-half} 0Z`,
    fill: KEY,
  });
}

/**
 * Draws the rings of `lines` beside the items of `list` (`.strand` in `base.css`), in place of what was there. The
 * newest line stands on top.
 */
export function paintStrand(list: HTMLElement, lines: LogLine[]): void {
  const style = getComputedStyle(list);
  const size = parseFloat(style.getPropertyValue('--ring')) || 43;
  const step = parseFloat(style.getPropertyValue('--step')) || 69;
  const r = round(size * 0.945);
  const x = round(size * 1.12);
  const y = (i: number) => (lines.length - 0.5 - i) * step;
  const counting = new Set(devicesAfter(lines, lines.length - 1));
  const rings = lines.map((line, i) => {
    const ended = line.kind === 'add' && line.adds !== undefined && !counting.has(line.adds);
    return svg('g', { transform: `translate(${x} ${y(i)})` }, ring(line, r, ended));
  });
  // The beads of the 12 words lie on top of the rings beside them.
  const inOrder = [
    ...rings.filter((_, i) => lines[i].kind !== 'words'),
    ...rings.filter((_, i) => lines[i].kind === 'words'),
  ];
  const links = lines.flatMap((line, i) =>
    !i || line.kind === 'words' || lines[i - 1].kind === 'words'
      ? []
      : [svg('g', { transform: `translate(${x} ${(y(i) + y(i - 1)) / 2})` }, petal(r, step))],
  );
  list.querySelector(':scope > svg')?.remove();
  list.prepend(svg('svg', { width: 80, height: step * lines.length, 'aria-hidden': 'true' }, ...inOrder, ...links));
}
