import { describe, expect, it } from 'vitest';

import { canonicalJson } from './canonicalJson';

describe('canonicalJson', () => {
  it('writes equal values the same however their keys were added', () => {
    expect(canonicalJson({ a: 1, b: { c: 2, d: 3 } })).toBe(canonicalJson({ b: { d: 3, c: 2 }, a: 1 }));
  });

  it('tells apart two values differing by a property under a registered symbol', () => {
    const marked = { where: { a: 1 }, [Symbol.for('test.mark')]: true };
    expect(canonicalJson(marked)).not.toBe(canonicalJson({ where: { a: 1 } }));
    expect(canonicalJson(marked)).toBe(canonicalJson({ ...marked }));
  });

  it('leaves out a property under a symbol of one holder’s own', () => {
    expect(canonicalJson({ a: 1, [Symbol('local')]: true })).toBe(canonicalJson({ a: 1 }));
  });
});
