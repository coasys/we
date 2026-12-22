import { node } from '../look/parts';
import { type Device, device, drawing, iconButton, inWords, keyLine, mark, row, unseen } from './draw';
import { FALL, fly, lessMotion, middle, nudge, onScreen, play, SPRING, wait } from './motion';
import { type Change, type DeviceKind, PracticeList } from './practice';

/**
 * The landing page as one thing the visitor holds: which devices are theirs, and the practice list of what
 * they did. Every drawing of the page shows this one state: the devices that hang from you, the line of each
 * key inside you, the devices in AD4M, the list, and the marks beside the buttons.
 */

type Slot = (Device & { from: number }) | null;

interface Stage {
  root: HTMLElement;
  full: HTMLElement;
  slots: HTMLElement;
  /** The first screen, where devices can be cut off and added. */
  first: boolean;
}

const HUES = ['k1', 'k2', 'k3', 'k4', 'k5'];

export function find<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`the page has no ${selector}`);
  return found;
}

export class You {
  readonly practice = new PracticeList();
  readonly stages: Stage[];
  private readonly slots: Slot[] = [
    { kind: 'phone', hue: 'k1', from: 1 },
    { kind: 'laptop', hue: 'k2', from: 2 },
    { kind: 'server', hue: 'k3', from: 3 },
    null,
  ];
  /** What the drawn list knows of each line: its elements, and the line that began the device it is about. */
  private readonly drawn: { change: Change; from: number; elements: Element[] }[] = [];
  private readonly log = find('.log');
  private readonly tape = find('.tape ol');
  private readonly back = find<HTMLButtonElement>('.back');
  private readonly act = find<HTMLButtonElement>('.act');
  private busy = false;
  private forging = false;

  constructor() {
    this.stages = [...document.querySelectorAll<HTMLElement>('.stage')].map((root) => {
      const full = find('.copy', root);
      full.before(outline(full));
      return { root, full, slots: find('.slots', root), first: root.id === 'you' };
    });
    this.log.replaceChildren();
    this.tape.replaceChildren();
    for (const slot of this.slots) if (slot) this.write({ act: 'add', kind: slot.kind }, slot.hue, slot.from);
    this.stages.forEach((stage) => this.slots.forEach((_, i) => this.fill(stage, i)));
    this.showKeys();
  }

  get lostAll(): boolean {
    return this.slots.every((slot) => !slot);
  }

  /** Cuts a device off: it falls, its line goes out of you, and the list says so. */
  async cut(i: number): Promise<void> {
    const slot = this.slots[i];
    if (!slot || this.busy) return;
    const from = find('.dev', this.place(this.stages[0], i));
    this.slots[i] = null;
    this.write({ act: 'cut', kind: slot.kind }, slot.hue, slot.from, from);
    const over = this.lostAll;
    this.busy = over;
    this.showKeys();
    const falls = this.stages.map((stage) => this.drop(stage, i));
    if (over) await this.drain();
    await Promise.all(falls);
    this.busy = this.busy && !over;
    if (!this.slots[i]) this.stages.forEach((stage) => this.fill(stage, i));
  }

  /** Adds a device, with a key of its own: a new phone never gets the hue of the lost one while another is free. */
  add(i: number, kind?: DeviceKind): void {
    if (this.slots[i] || this.busy) return;
    const kinds = this.slots.map((slot) => slot?.kind);
    const next = kind ?? (['phone', 'laptop', 'server'] as const).find((k) => !kinds.includes(k)) ?? 'phone';
    const slot = { kind: next, hue: this.freeHue(), from: this.drawn.length + 1 };
    this.slots[i] = slot;
    this.stages.forEach((stage) => this.fill(stage, i, true));
    this.write({ act: 'add', kind: next }, slot.hue, slot.from, find('.dev', this.place(this.stages[0], i)));
    void wait(420).then(() => this.showKeys());
  }

  async loseAll(): Promise<void> {
    if (this.busy || this.lostAll) return;
    this.busy = true;
    for (const [i, slot] of this.slots.entries()) {
      if (!slot) continue;
      this.slots[i] = null;
      this.showKeys();
      this.stages.forEach((stage) => void this.drop(stage, i, true));
      await wait(170);
    }
    this.stages[0].slots.querySelector('.add')?.remove();
    await this.drain();
    say('Every device is gone. Your 12 words are on paper.');
    this.busy = false;
  }

  /** The 12 words bring you back in 12 steps, then you add a phone. The keys of the lost devices stay gone. */
  async restore(at: number): Promise<void> {
    if (this.busy || !this.lostAll) return;
    this.busy = true;
    const stage = this.stages[at];
    const words = [...document.querySelectorAll<SVGSVGElement>('.word')];
    const edge = find('.slab', stage.full).getBoundingClientRect().bottom - 16;
    const step = 95;
    const flight = 520;
    this.write({ act: 'words' }, 'kw', 0, at ? find('.slip') : this.back);
    if (onScreen(stage.root)) {
      words.forEach((word, i) => {
        const [x, y] = middle(at ? word : this.back);
        const half = word.getBoundingClientRect().width / 2;
        const to = `translate(${(innerWidth * (i + 0.5)) / 12 - half}px,${edge}px)`;
        const copy = word.cloneNode(true) as SVGSVGElement;
        copy.setAttribute('class', 'fly');
        const timing = { duration: flight, delay: i * step, easing: 'cubic-bezier(.45,.05,.3,1)' };
        const start = { transform: `translate(${x - half}px,${y - 12}px)`, opacity: 1 };
        fly(copy, [start, { transform: to, opacity: 1, offset: 0.92 }, { transform: to, opacity: 0 }], timing);
        if (at) nudge(word, [{ opacity: 1 }, { opacity: 0.2 }, { opacity: 1 }], { duration: 1100, delay: i * step });
      });
    }
    this.back.hidden = true;
    await wait(flight - 60);
    const filled = this.stages.map(({ full }) =>
      play(full, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)' }], {
        duration: step * 12,
        easing: 'steps(12,jump-start)',
      }),
    );
    await Promise.all(filled);
    this.stages.forEach((each) => {
      each.root.classList.remove('drained');
      each.full.getAnimations().forEach((animation) => animation.cancel());
      this.slots.forEach((_, i) => this.fill(each, i));
    });
    this.act.textContent = 'Lose everything';
    this.busy = false;
    await wait(200);
    this.add(at ? 1 : 0, 'phone');
  }

  /** Somebody else writes a line. The check is real, and it fails because the key is not yours. */
  async fake(): Promise<void> {
    if (this.forging) return;
    this.forging = true;
    const change: Change = { act: 'add', kind: 'laptop' };
    const line = await this.practice.forge(change);
    const item = row(line.n, change, '', true);
    const verdict = find('.ok', item);
    void play(verdict, [{ opacity: 0 }, { opacity: 0 }], { duration: 1 });
    this.log.append(item);
    await play(
      item,
      [
        { opacity: 0, transform: 'translateX(60px)' },
        { opacity: 1, transform: 'none' },
      ],
      {
        duration: 450,
      },
    );
    const all = await this.practice.all();
    const rows = [...this.log.children].slice(0, -1);
    for (const [i, checked] of all.slice(-rows.length).entries()) {
      if (!(await this.practice.signedByYou(checked))) continue;
      nudge(find('.ok', rows[i]), [{ transform: 'scale(.2)' }, { transform: 'scale(1.4)' }, { transform: 'none' }], {
        duration: 320,
      });
      await wait(110);
    }
    if (!(await this.practice.signedByYou(line))) {
      say('The forged line is refused. You did not sign it.');
      void play(
        verdict,
        [
          { transform: 'scale(.2)', opacity: 1 },
          { transform: 'none', opacity: 1 },
        ],
        {
          duration: 360,
          easing: SPRING,
        },
      );
      const shake = [0, -9, 8, -5, 3, 0].map((x) => ({ transform: `translateX(${x}px)` }));
      await play(item, shake, { duration: 420, easing: 'linear' });
      // Long enough to read, also for a person who asked for less motion.
      await new Promise((done) => setTimeout(done, 1000));
      const away = [
        { transform: 'none', opacity: 1 },
        { transform: 'translate(20px,90px) rotate(5deg)', opacity: 0 },
      ];
      await play(item, away, { duration: 480, easing: FALL });
    }
    item.remove();
    this.forging = false;
  }

  /** Saves the practice list. */
  async keep(): Promise<void> {
    const link = node('a');
    link.href = URL.createObjectURL(new Blob([await this.practice.file()], { type: 'application/json' }));
    link.download = 'practice-list.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    nudge(find('.sheet'), [{ transform: 'none' }, { transform: 'translateY(10px)' }, { transform: 'none' }], {
      duration: 420,
    });
    say('Saved practice-list.json');
  }

  /** The key of a device speaks as you: a light runs up its thread, and its line in you answers. */
  pulse(i: number): void {
    const slot = this.slots[i];
    const stage = this.stages[0];
    if (!slot || this.busy || lessMotion()) return;
    const place = this.place(stage, i);
    const [x, y] = middle(find('.dev', place));
    const line = stage.full.querySelector(`.key.${slot.hue}:not(.out)`);
    const top = find('.body', stage.full).getBoundingClientRect().bottom + 10;
    const light = node('i', '', `dot ${slot.hue}`);
    const frames = [y, top].map((to) => ({ transform: `translate(${x}px,${to}px)` }));
    fly(light, frames, { duration: 460, easing: 'ease-in' });
    nudge(find('.dev', place), [{ scale: 1 }, { scale: 1.08 }, { scale: 1 }], { duration: 260 });
    if (line)
      nudge(line, [{ opacity: 1 }, { opacity: 0.1 }, { opacity: 1 }], { duration: 420, delay: 430, iterations: 2 });
  }

  /** Something touched the thread: it swings out. */
  pluck(i: number, way: number): void {
    const swing = [0, 5, -3.4, 2, -1, 0].map((angle) => ({ transform: `rotate(${angle * way}deg)` }));
    nudge(this.place(this.stages[0], i), swing, { duration: 1500, easing: 'ease-in-out' });
  }

  /** Drops the oldest marks until the rest fit in one line. */
  trim(): void {
    while (this.log.children.length > 7) this.log.firstElementChild?.remove();
    const room = Math.max(1, Math.floor((find('.tape').clientWidth + 12) / (innerWidth < 800 ? 46 : 50)));
    while (this.tape.children.length > room) this.tape.firstElementChild?.remove();
  }

  place(stage: Stage, i: number): HTMLElement {
    return stage.slots.children[i] as HTMLElement;
  }

  private freeHue(): string {
    const used = this.slots.map((slot) => slot?.hue);
    const start = this.drawn.filter(({ change }) => change.act === 'add').length;
    const inTurn = HUES.map((_, i) => HUES[(start + i) % HUES.length]);
    return inTurn.find((hue) => !used.includes(hue)) ?? HUES[0];
  }

  private write(change: Change, hue: string, from: number, source?: Element): void {
    void this.practice.add(change);
    const line = row(this.drawn.length + 1, change, hue);
    const token = mark(change, hue);
    this.log.append(line);
    this.tape.append(token);
    this.drawn.push({ change, from, elements: [line, token] });
    this.age();
    this.trim();
    if (!source) return;
    say(inWords(change));
    nudge(
      line,
      [
        { opacity: 0, transform: 'translateY(-14px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 400 },
    );
    const appear = [{ transform: 'scale(0)' }, { transform: 'none' }];
    if (!onScreen(source) || !onScreen(token)) return nudge(token, appear, { duration: 300 });
    const [x, y] = middle(source);
    const [u, v] = middle(token);
    const arc = [
      { transform: `translate(${x}px,${y}px)` },
      { transform: `translate(${(x + u) / 2}px,${Math.max(y, v) - 90}px)`, offset: 0.45, easing: 'ease-in' },
      { transform: `translate(${u}px,${v}px) scale(2)` },
    ];
    fly(node('i', '', `dot ${change.act === 'cut' ? '' : hue}`), arc, { duration: 620, easing: 'ease-out' });
    nudge(token, appear, { duration: 420, delay: 560, easing: SPRING, fill: 'backwards' });
  }

  /** A line about a device that no longer counts turns grey, like the device. */
  private age(): void {
    this.drawn.forEach(({ change, from, elements }, i) => {
      if (change.act === 'words') return;
      const over = this.drawn
        .slice(i + 1)
        .some((later) => later.change.act === 'words' || (later.change.act === 'cut' && later.from === from));
      if (over || change.act === 'cut') elements.forEach((element) => element.classList.add('old'));
    });
  }

  /** What hangs in place `i` of a stage: a device, a place for one, or nothing. */
  private fill(stage: Stage, i: number, grow = false): void {
    const place = this.place(stage, i);
    const slot = this.slots[i];
    place.className = 'slot';
    place.replaceChildren();
    if (!slot) {
      if (!stage.first || this.lostAll) return;
      const button = iconButton('plus', 'add', 'Add a device', () => this.add(i));
      place.append(button);
      return nudge(button, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
    }
    place.classList.add('on', slot.hue);
    const [upper, lower] = ['t a', 't b'].map((name) => node('i', '', name));
    const picture = device(slot);
    place.append(upper, lower, picture, unseen(`${slot.kind}, counts as you`));
    if (stage.first) {
      const snip = iconButton('cut', 'snip', `Cut off ${slot.kind}`, () => this.cut(i));
      place.append(snip);
      if (grow)
        nudge(
          snip,
          [
            { opacity: 0, scale: 0.4 },
            { opacity: 1, scale: 1 },
          ],
          late(260, 900),
        );
    }
    if (!grow) return;
    nudge(
      picture,
      [
        { transform: 'translateY(90px)', opacity: 0 },
        { transform: 'none', opacity: 1 },
      ],
      late(460),
    );
    // The thread falls from you, and catches the device.
    for (const [part, delay] of [
      [upper, 330],
      [lower, 500],
    ] as const) {
      nudge(
        part,
        [
          { transform: 'scaleY(0)', transformOrigin: 'top' },
          { transform: 'none', transformOrigin: 'top' },
        ],
        {
          ...late(170, delay),
          easing: 'linear',
        },
      );
    }
    this.pluck(i, 0.7);
  }

  private drop(stage: Stage, i: number, all = false): Promise<unknown> {
    const place = this.place(stage, i);
    const picture = find('.dev', place);
    place.querySelector('.snip')?.remove();
    place.classList.replace('on', 'gone');
    const floor = stage.root.getBoundingClientRect().bottom - picture.getBoundingClientRect().bottom - 14;
    const down = stage.first ? Math.max(20, Math.min(110, floor)) : 14;
    const way = i % 2 ? -1 : 1;
    const [upper, lower] = ['.t.a', '.t.b'].map((part) => find(part, place));
    void play(upper, [{ transform: 'none' }, { transform: 'scaleY(0)' }], { duration: 300 });
    void play(lower, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(30px)' }], { duration: 260 });
    // Warm for the moment of the loss, then grey.
    place.classList.replace(place.classList.item(2) ?? '', 'lost');
    void wait(330).then(() => place.classList.contains('lost') && place.classList.add('off'));
    picture.setAttribute('class', `dev ${picture.classList.item(1)}`);
    const at = (y: number, angle: number) => ({ transform: `translateY(${y}px) rotate(${angle * way}deg)` });
    const frames = [
      { ...at(0, 0), easing: FALL },
      { ...at(down, 11), offset: 0.55, easing: 'ease-out' },
      { ...at(down - 9, 7), offset: 0.75, easing: 'ease-in' },
      at(down, 9),
    ];
    return play(picture, frames, { duration: 640 })
      .then(() => wait(all ? 500 : 800))
      .then(() => play(picture, [{ opacity: 1 }, { opacity: all ? 0.75 : 0 }], { duration: 350 }));
  }

  private async drain(): Promise<void> {
    await wait(300);
    const empty = [{ clipPath: 'inset(0 0% 0 0)' }, { clipPath: 'inset(0 100% 0 0)' }];
    this.stages.forEach(({ root }) => root.classList.add('drained'));
    await Promise.all(this.stages.map(({ full }) => play(full, empty, { duration: 620, easing: 'ease-in-out' })));
    this.back.hidden = false;
    this.act.textContent = 'Use my 12 words';
  }

  /** Draws the line of each key that counts, in every drawing of you, and the devices in AD4M. */
  private showKeys(): void {
    const counting = this.slots.filter((slot) => slot !== null);
    for (const group of document.querySelectorAll<SVGGElement>('.keys')) {
      const lines = [...group.children].filter((line) => !line.classList.contains('out'));
      for (const line of lines) {
        if (counting.some(({ hue }) => line.classList.contains(hue))) continue;
        line.classList.add('out');
        setTimeout(() => line.remove(), 700);
      }
      counting.forEach(({ hue }, i) => {
        let line = lines.find((each) => each.classList.contains(hue));
        if (!line) {
          line = keyLine(hue);
          line.classList.add('out');
          // The innermost line is painted first: the ones outside it cover its rim.
          group.prepend(line);
          line.getBoundingClientRect();
        }
        line.setAttribute('class', `key ${hue} o${i + 1}`);
      });
    }
    find('.mini').replaceChildren(...counting.map(device));
  }
}

const late = (duration: number, delay = 0): KeyframeAnimationOptions => ({ duration, delay, fill: 'backwards' });

/** You without a key: the outline that shows when everything is lost. */
function outline(full: HTMLElement): HTMLElement {
  const copy = node('div', '', 'copy empty');
  copy.setAttribute('aria-hidden', 'true');
  const slab = node('div', '', 'slab');
  for (const part of find('.slab', full).children) {
    const text = node('p', '', part.className);
    text.append(...[...part.childNodes].map((child) => child.cloneNode(true)));
    slab.append(text);
  }
  const body = drawing('body', '0 0 560 262', 'shape');
  body.firstElementChild?.setAttribute('class', 'solid');
  copy.append(body, slab);
  return copy;
}

/** Says to a screen reader what just happened. */
export function say(text: string): void {
  find('#live').textContent = text;
}
