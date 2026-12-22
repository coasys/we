import { node } from '../look/parts';
import { lessMotion, middle, onScreen, play, wait } from './motion';

/** One step of a demonstration: what the drawn finger presses, what that does, and the pause after it in ms. */
export type Step = [target: () => Element | null, press: () => unknown, pause: number];

/**
 * Short demonstrations for a visitor who has not touched anything: a drawn finger does what they could do.
 * Each runs once, when its part of the page has been in view for a moment. The first press or key of the
 * visitor ends them for good.
 */
export class Show {
  private touched = false;
  private running?: { finger: HTMLElement; part: Element; over: boolean };

  constructor() {
    const stop = (event: Event) => {
      if (!event.isTrusted) return;
      this.touched = true;
      this.end();
    };
    addEventListener('pointerdown', stop, true);
    addEventListener('keydown', stop, true);
  }

  once(part: Element, dwell: number, steps: Step[]): void {
    let timer = 0;
    const observer = new IntersectionObserver(
      (entries) => {
        clearTimeout(timer);
        if (entries.at(-1)!.isIntersecting) {
          timer = window.setTimeout(() => {
            if (document.hidden) return;
            observer.disconnect();
            void this.run(part, steps);
          }, dwell);
        } else if (this.running?.part === part) this.end();
      },
      { threshold: 0.7 },
    );
    observer.observe(part);
  }

  private end(): void {
    if (!this.running) return;
    this.running.over = true;
    this.running.finger.remove();
    this.running = undefined;
  }

  private async run(part: Element, steps: Step[]): Promise<void> {
    if (this.touched || this.running || lessMotion()) return;
    const finger = node('i', '', 'finger');
    const me = (this.running = { finger, part, over: false });
    document.body.append(finger);
    const put = ([x, y]: [number, number], scale = 1) => `translate(${x}px,${y}px) scale(${scale})`;
    let from: [number, number] = [innerWidth / 2, innerHeight * 0.86];
    for (const [target, press, pause] of steps) {
      const element = target();
      if (!element || !onScreen(element)) break;
      const to = middle(element);
      const go = [
        { transform: put(from), opacity: 0 },
        { transform: put(to), opacity: 1 },
      ];
      await play(finger, go, { duration: 800, easing: 'cubic-bezier(.5,0,.2,1)' });
      if (me.over) return;
      await play(finger, [{ transform: put(to) }, { transform: put(to, 0.7) }], { duration: 130 });
      if (me.over) return;
      void press();
      const lift = [
        { transform: put(to, 0.7), opacity: 1 },
        { transform: put(to), opacity: 0 },
      ];
      await play(finger, lift, { duration: 350 });
      from = to;
      await wait(pause);
      if (me.over) return;
    }
    this.end();
  }
}
