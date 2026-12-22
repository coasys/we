/** The time ran out: a question to the person ends with this. */
export class TimeUp extends Error {
  constructor() {
    super('The time ran out, so your words were wiped. Type them again.');
    this.name = 'TimeUp';
  }
}

/** How long the 12 words may stay on a page, and how long it may be out of sight with them. */
export const WORDS_MS = 10 * 60_000;
export const HIDDEN_MS = 2 * 60_000;

/**
 * The time limit of a page that has the 12 words in memory. It is over after 10 minutes, after 2 minutes out of sight,
 * or when the person leaves the page. A timer sleeps with the phone, so the clock is read again when the page
 * comes back.
 */
export class TimeLimit {
  over = false;
  private readonly until = Date.now() + WORDS_MS;
  private hiddenUntil = Infinity;
  private timer?: ReturnType<typeof setTimeout>;
  private onOver: () => void = () => undefined;

  constructor() {
    document.addEventListener('visibilitychange', this.look);
    window.addEventListener('pagehide', this.end);
    this.look();
  }

  /** `act` runs when the time is over, or now if it is; it takes the place of the one before. */
  then(act: () => void): void {
    this.onOver = act;
    if (this.over) act();
  }

  stop(): void {
    clearTimeout(this.timer);
    this.onOver = () => undefined;
    document.removeEventListener('visibilitychange', this.look);
    window.removeEventListener('pagehide', this.end);
  }

  private readonly look = (): void => {
    clearTimeout(this.timer);
    const now = Date.now();
    if (now >= Math.min(this.until, this.hiddenUntil)) return this.end();
    if (!document.hidden) this.hiddenUntil = Infinity;
    else if (this.hiddenUntil === Infinity) this.hiddenUntil = now + HIDDEN_MS;
    this.timer = setTimeout(this.look, Math.min(this.until, this.hiddenUntil) - now);
  };

  private readonly end = (): void => {
    if (this.over) return;
    this.over = true;
    const act = this.onOver;
    this.stop();
    act();
  };
}
