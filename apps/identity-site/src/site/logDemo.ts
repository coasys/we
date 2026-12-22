import { node } from '../look/parts';
import { devicesAfter, paintStrand, readLines } from '../look/strand';
import { icon, type IconName, svg } from '../look/svg';

/** Whether the person asked for less motion. */
export const lessMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** How long one line takes to appear, and the time from one to the next in the opening, in ms. */
const DRAW = 520;
const NEXT = 1000;

/**
 * The example key log on the home page. The lines and what each one means (`data-note`) are in the
 * page; this draws them, lets a person pick a line or go back in time, and says which devices
 * counted then. It plays once from the first line, unless the person asked for less motion.
 */
export function startLogDemo(root: HTMLElement): void {
  const find = <T extends HTMLElement>(selector: string) => {
    const found = root.querySelector<T>(selector);
    if (!found) throw new Error(`the example log has no ${selector}`);
    return found;
  };
  const list = find<HTMLOListElement>('.strand');
  const slider = find<HTMLInputElement>('input');
  const [title, devices, note] = ['.counts p', '.devices', '.counts p:last-child'].map((s) => find(s));
  const lines = readLines(list);
  const items = [...list.querySelectorAll<HTMLElement>(':scope > li')];
  const last = lines.length - 1;
  const names = new Map(items.flatMap(({ dataset }) => (dataset.adds ? [[dataset.adds, dataset] as const] : [])));

  const buttons = items.map((item, i) => {
    const button = node('button', '', 'line');
    button.type = 'button';
    button.append(...item.firstElementChild!.childNodes);
    button.addEventListener('click', () => pick(i));
    item.replaceChildren(button);
    return button;
  });

  let at = last;
  let frame = 0;
  let opening = 0;

  const say = () => {
    items.forEach((item, i) => item.classList.toggle('later', i > at));
    buttons.forEach((button, i) => {
      if (i === at) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    slider.value = String(at);
    slider.setAttribute('aria-valuetext', `Line ${at + 1}: ${buttons[at].querySelector('strong')?.textContent}`);
    title.textContent = at === last ? 'These count as Mira now' : 'These counted as Mira then';
    devices.replaceChildren(
      ...devicesAfter(lines, at).map((id) => {
        const device = names.get(id)!;
        const item = node('li');
        const picture = svg('svg', { width: 24, height: 24, viewBox: '-12 -12 24 24', 'aria-hidden': 'true' });
        picture.append(icon(device.icon as IconName, 24));
        item.append(picture, device.name ?? id);
        return item;
      }),
    );
    note.textContent = items[at].dataset.note ?? '';
  };

  const go = (to: number) => {
    cancelAnimationFrame(frame);
    at = to;
    say();
    if (lessMotion()) return paintStrand(list, lines, { at });
    const start = performance.now();
    const step = (now: number) => {
      const part = Math.min(1, Math.max(0, (now - start) / DRAW));
      paintStrand(list, lines, { at, drawn: 1 - (1 - part) ** 3 });
      if (part < 1) frame = requestAnimationFrame(step);
    };
    step(start);
  };

  function pick(to: number) {
    clearTimeout(opening);
    go(to);
  }

  slider.max = String(last);
  slider.addEventListener('input', () => pick(Number(slider.value)));
  addEventListener('resize', () => paintStrand(list, lines, { at }));

  if (lessMotion()) {
    go(last);
    return;
  }
  const play = (i: number) => {
    go(i);
    if (i < last) opening = window.setTimeout(() => play(i + 1), NEXT);
  };
  play(0);
}
