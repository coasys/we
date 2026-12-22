import { ring, type RingState } from '../look/strand';
import { type IconName, svg, type SvgChild } from '../look/svg';

const KEY = 'var(--key)';
const OFF = 'var(--key-off)';

const at = (x: number, y: number, ...children: SvgChild[]) =>
  svg('g', { transform: `translate(${x} ${y})` }, ...children);

const words = (x: number, y: number, text: string, size: number, more: Record<string, string | number> = {}) =>
  svg('text', { x, y, 'font-size': size, ...more }, text);

/** A line down to a key: whole for one in use, dotted for one that is not. */
const thread = (x: number, from: number, to: number, inUse: boolean) =>
  svg('path', {
    d: `M${x} ${from}V${to}`,
    stroke: inUse ? KEY : OFF,
    'stroke-width': inUse ? 4 : 2,
    'stroke-dasharray': inUse ? undefined : '3 7',
  });

/** One ID across many systems: the person above, the layer, and the keys under it. `tall` is for a phone. */
function layer(tall: boolean): SVGSVGElement {
  const width = tall ? 340 : 1120;
  const middle = width / 2;
  const gap = tall ? 78 : 96;
  const today = tall ? middle : 300;
  const later = tall ? middle : 850;
  const laterY = tall ? 590 : 330;
  const centred = { 'text-anchor': 'middle', 'font-weight': 600 };
  const keys: IconName[] = ['phone', 'laptop', 'server'];
  const planned = (tall ? [-1, 0, 1] : [-1.5, -0.5, 0.5, 1.5]).map((n) => later + n * gap);
  return svg(
    'svg',
    { class: tall ? 'tall' : 'flat', viewBox: `0 0 ${width} ${tall ? 700 : 440}`, 'aria-hidden': 'true' },
    thread(middle, 96, 190, true),
    at(middle, 56, ring({ kind: 'start' }, 42)),
    words(middle + 62, 63, 'You', 22, { 'font-weight': 600 }),
    svg('rect', { x: 2, y: 190, width: width - 4, height: 62, rx: 31, fill: KEY }),
    words(middle, 229, 'Coasys ID', 22, { ...centred, 'font-weight': 700, class: 'on-key' }),
    ...keys.flatMap((icon, i) => {
      const x = today + (i - 1) * gap;
      return [thread(x, 252, 294, true), at(x, 330, ring({ kind: 'add', icon }, 30))];
    }),
    words(today, 402, 'Your keys in AD4M', 19, centred),
    words(today, 427, 'works today', 17, { 'text-anchor': 'middle', class: 'key-text' }),
    ...(tall ? [thread(middle, 448, laterY - 46, false)] : planned.map((x) => thread(x, 252, 294, false))),
    ...planned.map((x) => at(x, laterY, ring({ kind: 'add' }, 30, { ghost: true }))),
    words(later, laterY + 72, 'Keys in other systems', 19, centred),
    words(later, laterY + 97, 'planned, peer-to-peer first', 17, { 'text-anchor': 'middle', class: 'quiet' }),
  );
}

/** The row of master keys the 12 words make. */
function masterKeys(): SVGSVGElement {
  const key = (y: number, title: string, text: string, state: RingState, inUse: boolean) => [
    thread(70, y - 88, y - 30, inUse),
    at(70, y, ring({ kind: 'add', icon: 'turn' }, 30, state), state.ghost && svg('circle', { r: 11, fill: OFF })),
    words(130, y - 3, title, 20, { 'font-weight': 600 }),
    words(130, y + 22, text, 17, { class: 'quiet' }),
  ];
  return svg(
    'svg',
    { viewBox: '0 0 440 480', 'aria-hidden': 'true' },
    at(70, 70, ring({ kind: 'words' }, 46)),
    words(140, 66, 'Your 12 words', 22, { 'font-weight': 600 }),
    words(140, 92, 'on paper, nowhere else', 17, { class: 'quiet' }),
    ...key(200, 'Key 1: stopped', 'the stolen one', { ended: true }, false),
    ...key(318, 'Key 2: in use', 'signs the lines of your log', {}, true),
    ...key(436, 'Key 3: sealed', 'the log knows it only by its seal', { ghost: true }, false),
  );
}

const DRAWINGS: Record<string, () => SVGSVGElement[]> = {
  layer: () => [layer(false), layer(true)],
  'master-keys': () => [masterKeys()],
};

/** Puts a drawing in every `figure[data-drawing]`; the list that says the same in words stays for a screen reader. */
export function startDrawings(root: ParentNode = document): void {
  for (const figure of root.querySelectorAll<HTMLElement>('[data-drawing]')) {
    const drawing = DRAWINGS[figure.dataset.drawing ?? ''];
    if (!drawing) continue;
    figure.firstElementChild?.classList.add('unseen');
    figure.append(...drawing());
  }
}
