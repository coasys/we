/**
 * `audit:families` reports a step a family names, offers every family with that value, leaves alone
 * a step none matches, and honours a pin only with its reason.
 */
import { describe, expect, it } from 'vitest';

import { familiesAt, familySteps } from '../src/cli/familyRules';

describe('familiesAt', () => {
  it('offers every family whose default is the step', () => {
    expect(familiesAt('gap', '50')).toEqual(['lines']);
    expect(familiesAt('gap', '100')).toEqual(['tight']);
    expect(familiesAt('gap', '300').sort()).toEqual(['control', 'stack']);
    expect(familiesAt('gap', '500')).toEqual(['region']);
    expect(familiesAt('r', '300')).toEqual(['input']);
  });

  it('reads padding per axis, and asks both of p', () => {
    expect(familiesAt('px', '300')).toEqual(['item']);
    expect(familiesAt('pt', '200')).toEqual(['item']);
    expect(familiesAt('px', '400').sort()).toEqual(['bar', 'gutter']);
    expect(familiesAt('py', '400')).toEqual([]);
    expect(familiesAt('p', '500')).toEqual(['surface']);
    // `item` is 300 across and 200 down: no one length on every side is it.
    expect(familiesAt('p', '300')).toEqual([]);
  });

  it('leaves alone a step no family matches, a margin, and anything not a step', () => {
    expect(familiesAt('gap', '250')).toEqual([]);
    expect(familiesAt('m', '300')).toEqual([]);
    expect(familiesAt('gap', 'stack')).toEqual([]);
    expect(familiesAt('gap', '12px')).toEqual([]);
  });
});

describe('familySteps', () => {
  it('finds steps in a schema and in JSON, with their lines', () => {
    const source = ["props: { gap: '300', p: '250' },", '{ "px": "300", "m": "300" }'].join('\n');
    expect(familySteps(source).map(({ line, prop, step }) => [line, prop, step])).toEqual([
      [1, 'gap', '300'],
      [2, 'px', '300'],
    ]);
  });

  it('does not read a prop name inside a longer key', () => {
    expect(familySteps("{ rowGap: '300', 'data-gap': '300', item.gap: '300' }")).toEqual([]);
  });

  it('takes a pin on the same line or alone on the line above', () => {
    const source = [
      "{ /* pinned: centres the glyph */ gap: '100',",
      '  /* pinned: the ring is drawn at this inset */',
      "  p: '500',",
      "  gap: '200' }",
    ].join('\n');
    expect(familySteps(source).map((s) => s.pinned)).toEqual([
      'centres the glyph',
      'the ring is drawn at this inset',
      undefined,
    ]);
  });

  it('does not let a pin reach past the prop after it', () => {
    const source = "{ /* pinned: this one */ gap: '100', p: '500' }";
    expect(familySteps(source).map((s) => s.pinned)).toEqual(['this one', undefined]);
  });

  it('keeps an empty reason as empty, for the audit to refuse', () => {
    expect(familySteps("{ /* pinned: */ gap: '100' }")[0].pinned).toBe('');
  });
});
