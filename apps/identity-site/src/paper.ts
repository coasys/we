import { masterWords } from '@coasys/identity-wasm';

/** How many places of the paper are asked for, and how many words each offers. */
export const PLACES = 3;
export const OFFERED = 6;

/** A number from 0 to `below` - 1, each as likely as the others. */
export function random(below: number): number {
  // The numbers above the last whole multiple would make the small answers more likely.
  const limit = Math.floor(2 ** 32 / below) * below;
  for (;;) {
    const [number] = crypto.getRandomValues(new Uint32Array(1));
    if (number < limit) return number % below;
  }
}

/** `count` of `from`, in a random order. */
export function sample<T>(from: readonly T[], count: number): T[] {
  const left = [...from];
  return Array.from({ length: count }, () => left.splice(random(left.length), 1)[0]);
}

/** One place of the paper, counted from 0, and the words to pick from. */
export interface Question {
  place: number;
  offered: string[];
}

/**
 * Asks whether the 12 words are on the person's paper: at three places, the right word among others of the BIP-39
 * list, none of them in the phrase. Tapping at random passes once in 6 × 6 × 6 = 216 tries, and after a wrong try
 * other places are asked. A place that comes back later offers the same words, so two rounds do not tell which one
 * stays.
 */
export class PaperCheck {
  private readonly offers = new Map<number, string[]>();
  private last: number[] = [];

  constructor(
    private readonly words: readonly string[],
    private readonly pick: (from: number[]) => number[] = (from) => sample(from, PLACES),
  ) {}

  ask(): Question[] {
    const rest = this.words.map((_, place) => place).filter((place) => !this.last.includes(place));
    this.last = this.pick(rest).sort((a, b) => a - b);
    return this.last.map((place) => ({ place, offered: this.offer(place) }));
  }

  right(answers: ReadonlyMap<number, string>): boolean {
    return this.last.length > 0 && this.last.every((place) => answers.get(place) === this.words[place]);
  }

  private offer(place: number): string[] {
    let offered = this.offers.get(place);
    if (!offered) {
      const others = new Set<string>();
      while (others.size < OFFERED - 1) {
        const word = listWord();
        if (!this.words.includes(word)) others.add(word);
      }
      offered = sample([this.words[place], ...others], OFFERED);
      this.offers.set(place, offered);
    }
    return offered;
  }
}

/** A random word of the list, which the core holds: the first of a phrase nobody uses is any of the 2048 words. */
const listWord = (): string => masterWords(crypto.getRandomValues(new Uint8Array(16)))[0];
