/**
 * `audit:families` reports a step a family names, offers every family with that value, leaves alone
 * a step none matches, and honours a pin only with its reason.
 */
import { describe, expect, it } from 'vitest';

import { familiesAt, familySteps } from '../src/cli/familyRules';
import { familyHint } from '../src/familyFit';
import type { SchemaNode } from '../src/types';

describe('familiesAt', () => {
  it('offers every family whose default is the step', () => {
    expect(familiesAt('gap', '50')).toEqual(['lines']);
    expect(familiesAt('gap', '100')).toEqual(['tight']);
    expect(familiesAt('gap', '300').sort()).toEqual(['control', 'peers']);
    expect(familiesAt('gap', '500')).toEqual(['region']);
    expect(familiesAt('r', '300').sort()).toEqual(['input', 'item']);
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
    expect(familiesAt('gap', 'peers')).toEqual([]);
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

describe('familyHint', () => {
  const tree = (gap: string, p?: string): SchemaNode => ({
    type: 'Column',
    id: 'root',
    props: { gap },
    children: [{ type: 'Row', id: 'row', props: p ? { p } : {} }],
  });

  it('names each step a family fits, with its node and families', () => {
    expect(familyHint(tree('300', '500'))).toBe(
      "2 steps you wrote have a name that says the job, which lets a theme tune it: gap: '300' on root is " +
        "'control' or 'peers'; p: '500' on row is 'surface'. Use the name that fits what the space is for; " +
        'keep the step only where it must not move with the theme.',
    );
  });

  it('holds an edit only to the steps it added', () => {
    expect(familyHint(tree('300', '500'), tree('300'))).toMatch(/^A step you wrote has a name .*p: '500' on row/);
    expect(familyHint(tree('300'), tree('300'))).toBeUndefined();
  });

  it('says nothing of names, steps no family matches, or layout', () => {
    expect(familyHint(tree('peers', '250'))).toBeUndefined();
  });
});
