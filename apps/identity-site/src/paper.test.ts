import { masterEntropyFromWords, masterWords } from '@coasys/identity-wasm';
import { describe, expect, it } from 'vitest';

import { OFFERED, PaperCheck, PLACES, random } from './paper.ts';

const phrase = () => masterWords(crypto.getRandomValues(new Uint8Array(16)));

/** What the core says of a word: a phrase of one word fails its checksum, unless the word itself is unknown. */
function notInList(word: string): boolean {
  try {
    masterEntropyFromWords(Array.from({ length: 12 }, () => word));
    return false;
  } catch (failure) {
    return /not a BIP-39/.test((failure as { detail: string }).detail);
  }
}

describe('the check of the paper', () => {
  it('offers the right word among others of the list, none of them in the phrase', () => {
    expect(notInList('notaword')).toBe(true);
    for (let run = 0; run < 50; run++) {
      const words = phrase();
      const questions = new PaperCheck(words).ask();
      expect(questions).toHaveLength(PLACES);
      expect(new Set(questions.map((q) => q.place)).size).toBe(PLACES);
      for (const { place, offered } of questions) {
        expect(new Set(offered).size).toBe(OFFERED);
        expect(offered.filter((word) => words.includes(word))).toEqual([words[place]]);
        for (const word of offered) expect(notInList(word)).toBe(false);
      }
    }
  });

  it('passes one of the 216 ways to tap', () => {
    const paper = new PaperCheck(phrase());
    const [a, b, c] = paper.ask();
    let passed = 0;
    for (const x of a.offered)
      for (const y of b.offered)
        for (const z of c.offered)
          if (
            paper.right(
              new Map([
                [a.place, x],
                [b.place, y],
                [c.place, z],
              ]),
            )
          )
            passed++;
    expect(a.offered.length * b.offered.length * c.offered.length).toBe(216);
    expect(passed).toBe(1);
    expect(paper.right(new Map())).toBe(false);
  });

  it('puts the right word at no place more often than at another', () => {
    const at = Array.from({ length: OFFERED }, () => 0);
    const runs = 1200;
    for (let run = 0; run < runs; run++) {
      const words = phrase();
      for (const { place, offered } of new PaperCheck(words).ask()) at[offered.indexOf(words[place])]++;
    }
    // 600 expected at each; five standard deviations (22) either way.
    for (const count of at) expect(Math.abs(count - (runs * PLACES) / OFFERED)).toBeLessThan(112);
  });

  it('asks for other places each time, and offers the same words where a place comes back', () => {
    const paper = new PaperCheck(phrase());
    const seen = new Map<number, string[]>();
    let last: number[] = [];
    for (let round = 0; round < 40; round++) {
      const questions = paper.ask();
      for (const { place, offered } of questions) {
        expect(last).not.toContain(place);
        expect(seen.get(place) ?? offered).toEqual(offered);
        seen.set(place, offered);
      }
      last = questions.map((q) => q.place);
    }
    expect(seen.size).toBe(12);
  });

  it('draws numbers below the limit only', () => {
    const drawn = new Set(Array.from({ length: 500 }, () => random(6)));
    expect([...drawn].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });
});
