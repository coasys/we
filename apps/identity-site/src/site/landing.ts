import { lessMotion, middle, nudge, watch } from './motion';
import { Show } from './show';
import { find, You } from './you';

/** Makes the landing page work: the visitor's touch, the demonstrations, and what moves as the page scrolls. */
export function startLanding(): void {
  const you = new You();
  const [first, second] = you.stages;
  const act = find('.act');

  find('.back').addEventListener('click', () => void you.restore(0));
  act.addEventListener('click', () => void (you.lostAll ? you.restore(1) : you.loseAll()));
  find('#fake').addEventListener('click', () => void you.fake());
  find('#copy').addEventListener('click', () => void you.keep());
  addEventListener('resize', () => you.trim());

  touchThreads(you, first.slots);

  // The devices hang still while nobody can see them.
  watch(first.root, 0, (inView) => first.root.classList.toggle('alive', inView));
  // Now and then a key speaks by itself.
  let turn = 0;
  setInterval(() => {
    if (!document.hidden && first.root.classList.contains('alive')) you.pulse(turn++ % first.slots.children.length);
  }, 3400);
  const many = find('.many');
  watch(many, 0.35, (inView) => inView && many.classList.add('risen'));
  if (!lessMotion()) many.classList.add('waits');
  // The bar with the buttons lies on you as soon as you are behind it.
  const dock = find('.dock');
  const ground = find('.many .say');
  const settle = () =>
    dock.classList.toggle('on-you', ground.getBoundingClientRect().top < innerHeight - dock.offsetHeight / 2);
  watch(many, 0, (inView) => {
    settle();
    if (inView) addEventListener('scroll', settle, { passive: true });
    else removeEventListener('scroll', settle);
  });
  for (const system of many.querySelectorAll('.sys')) {
    system.addEventListener('pointerdown', () => {
      const today = system.classList.contains('now');
      // AD4M stands. What comes later is not there yet: it gives way.
      const frames = today
        ? [{ translate: '0 0' }, { translate: '0 -14px' }, { translate: '0 0' }]
        : [0, -4, 3, -2, 0].map((angle) => ({ rotate: `${angle}deg`, transformOrigin: 'bottom' }));
      nudge(system, frames, { duration: today ? 380 : 700 });
    });
  }

  const show = new Show();
  const inPlace = (selector: string) => () => you.place(first, 0).querySelector(selector);
  show.once(first.root, 2200, [
    [inPlace('.snip'), () => you.cut(0), 1900],
    [inPlace('.add'), () => you.add(0), 300],
  ]);
  show.once(find('.fig', second.root), 900, [
    [() => act, () => you.loseAll(), 1800],
    [() => act, () => you.restore(1), 300],
  ]);
  show.once(find('.log'), 900, [[() => find('#fake'), () => you.fake(), 300]]);
}

/**
 * Touch on the threads: a stroke across one cuts it, a mouse that passes makes it swing, and a tap on a
 * device lets its key speak. Up and down stays scrolling (`touch-action` in `home.css`). The scissors do the
 * same as a stroke, by keyboard too.
 */
function touchThreads(you: You, field: HTMLElement): void {
  let last: [number, number] | null = null;
  let pressed = false;
  field.addEventListener('pointerdown', (event) => {
    pressed = !(event.target as Element).closest('button');
    last = [event.clientX, event.clientY];
  });
  for (const over of ['pointerup', 'pointercancel']) addEventListener(over, () => (pressed = false));
  field.addEventListener('pointerleave', () => (last = null));
  field.addEventListener('pointermove', (event) => {
    const now: [number, number] = [event.clientX, event.clientY];
    const before = last ?? now;
    last = now;
    [...field.children].forEach((place, i) => {
      const thread = place.querySelector('.on > .t.a');
      if (!thread) return;
      const [x] = middle(thread);
      const box = thread.getBoundingClientRect();
      const crossed = (before[0] - x) * (now[0] - x) < 0 && now[1] > box.top && now[1] < box.top + box.height * 2;
      if (!crossed) return;
      if (pressed) void you.cut(i);
      else if (event.pointerType === 'mouse') you.pluck(i, now[0] > before[0] ? -1 : 1);
    });
  });
  field.addEventListener('click', (event) => {
    if ((event.target as Element).closest('button')) return;
    const place = (event.target as Element).closest('.slot');
    if (place) you.pulse([...field.children].indexOf(place));
  });
}
