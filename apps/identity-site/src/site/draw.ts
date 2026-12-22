import { node } from '../look/parts';
import { svg } from '../look/svg';
import type { Change, DeviceKind } from './practice';

/** The parts the script of the landing page makes. The shapes are the symbols in `index.html`; the classes are in `site.css` and `home.css`. */

const BOX: Record<DeviceKind, string> = { phone: '0 0 60 108', laptop: '0 0 140 92', server: '0 0 100 112' };

const use = (id: string, more: Record<string, string> = {}) => svg('use', { href: `#${id}`, ...more });

export const drawing = (className: string, viewBox: string, id: string): SVGSVGElement =>
  svg('svg', { class: className, viewBox, 'aria-hidden': 'true' }, use(id));

export const icon = (name: string, className = ''): SVGSVGElement =>
  drawing(`i ${className}`.trim(), '0 0 24 24', `i-${name}`);

export interface Device {
  kind: DeviceKind;
  /** The class of its key's hue. */
  hue: string;
}

export const device = ({ kind, hue }: Device): SVGSVGElement => drawing(`dev ${kind} ${hue}`, BOX[kind], kind);

/** The line of a key inside you: the hue, and you again over all but its inner rim. */
export const keyLine = (hue: string): SVGGElement =>
  svg('g', { class: `key ${hue}` }, use('edge'), use('edge', { class: 'over' }));

export function iconButton(name: string, className: string, label: string, onClick: () => unknown): HTMLButtonElement {
  const button = node('button', '', className);
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.append(icon(name));
  button.addEventListener('click', () => void onClick());
  return button;
}

export const unseen = (text: string): HTMLElement => node('span', text, 'unseen');

/** What a line says, for a screen reader. */
export const inWords = ({ act, kind }: Change): string =>
  act === 'words' ? 'Came back with 12 words' : `${act === 'add' ? 'Added' : 'Cut off'} ${kind}`;

/** One line of the practice list, as a row. */
export function row(n: number, change: Change, hue: string, forged = false): HTMLLIElement {
  const item = node('li', '', forged ? 'forged' : hue);
  item.append(
    node('b', String(n)),
    icon(change.act === 'cut' ? 'no' : 'plus', 'sg'),
    icon(change.kind ?? 'words', 'kind'),
    drawing('sig', '0 0 160 40', forged ? 'sig-x' : 'sig'),
    icon(forged ? 'no' : 'ok', 'ok'),
    unseen(`${inWords(change)}, ${forged ? 'not ' : ''}signed by you`),
  );
  return item;
}

/** The same line as a mark in the bar with the buttons. */
export function mark({ act, kind }: Change, hue: string): HTMLLIElement {
  const item = node('li', '', act === 'cut' ? `${hue} cut` : hue);
  item.append(icon(kind ?? 'words'));
  return item;
}
