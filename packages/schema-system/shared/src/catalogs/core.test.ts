import { describe, expect, it } from 'vitest';

import { contextData } from '../generated/contextData';
import { buildCoreCatalog, catalogChange, type CoreCatalog, nextCoreCatalog, UndeprecatedRemovalError } from './core';

const built = buildCoreCatalog(contextData);
const clone = (catalog: CoreCatalog): CoreCatalog => JSON.parse(JSON.stringify(catalog)) as CoreCatalog;

describe('the core catalog', () => {
  it('lists the design system’s elements, with their own props and layers', () => {
    const button = built.elements['we-button'];
    expect(button?.kind).toBe('primitive');
    expect(button?.props.variant?.values).toContain('solid');
    expect(built.elements.Column?.kind).toBe('component');
    expect(Object.keys(built.elements).length).toBeGreaterThan(40);
  });

  it('lists the design-system props by layer, the token names, theme parameters and transitions', () => {
    expect(built.designProps.layout).toHaveProperty('width');
    expect(built.designProps.flex).toHaveProperty('gap');
    expect(built.tokens).not.toEqual({});
    expect(built.themeParameters).toContain('polarity');
    expect(built.themeParameters).not.toContain('multiplier');
    expect(built.transitions.types).toEqual(['fade', 'slide', 'scale', 'reveal', 'pulse']);
  });

  it('starts at 1.0.0', () => {
    expect(nextCoreCatalog(null, built).version).toBe('1.0.0');
  });
});

describe('stepping its version', () => {
  const committed = { ...clone(built), version: '1.4.2' };

  it('keeps the version when nothing changed', () => {
    expect(nextCoreCatalog(committed, built).version).toBe('1.4.2');
  });

  it('steps minor for an addition: an element, a prop, a value, a token', () => {
    const next = clone(built);
    next.elements['we-new'] = { kind: 'primitive', layers: [], props: {} };
    expect(nextCoreCatalog(committed, next).version).toBe('1.5.0');

    const value = clone(built);
    value.elements['we-button']!.props.variant!.values!.push('glow');
    expect(catalogChange(committed, value)).toMatchObject({ step: 'minor', added: ['value we-button.variant=glow'] });
  });

  it('steps minor for a new deprecation', () => {
    const next = clone(built);
    next.elements['we-button']!.props.variant!.deprecated = 'Use tone.';
    expect(catalogChange(committed, next).step).toBe('minor');
    expect(nextCoreCatalog(committed, next).version).toBe('1.5.0');
  });

  it('refuses a removal that was not deprecated first', () => {
    const next = clone(built);
    delete next.elements['we-button']!.props.variant;
    expect(() => nextCoreCatalog(committed, next)).toThrow(UndeprecatedRemovalError);
  });

  it('steps major for a removal deprecated in the committed catalog, element and all', () => {
    const was = clone(committed);
    was.elements['we-button']!.deprecated = 'Use we-action.';
    const next = clone(built);
    delete next.elements['we-button'];
    expect(nextCoreCatalog(was, next).version).toBe('2.0.0');
  });

  it('steps major for a changed type', () => {
    const next = clone(built);
    next.elements['we-button']!.props.variant!.type = 'number';
    expect(catalogChange(committed, next)).toMatchObject({ step: 'major', changed: ['prop we-button.variant'] });
  });

  it('steps minor for a type that still takes what it took', () => {
    const next = clone(built);
    const prop = next.elements['we-button']!.props.variant!;
    prop.type = `${prop.type}|boolean`;
    expect(catalogChange(committed, next)).toMatchObject({
      step: 'minor',
      changed: [],
      widened: ['prop we-button.variant'],
    });
    expect(catalogChange(next, built).step).toBe('major');
  });

  it('steps minor for a type described at last, and major for one lost to unknown', () => {
    const was = clone(committed);
    was.elements['we-button']!.props.variant!.type = 'unknown';
    expect(catalogChange(was, built)).toMatchObject({
      step: 'minor',
      changed: [],
      widened: ['prop we-button.variant'],
    });
    expect(catalogChange(built, was)).toMatchObject({ step: 'major', changed: ['prop we-button.variant'] });
  });

  it('reads a literal union in either quote, and a string-or-number union as taking both', () => {
    expect(built.elements.Select?.props.size).toMatchObject({ type: 'string' });
    expect(built.elements.Select?.props.size?.values?.length).toBeGreaterThan(1);
    expect(built.elements.Grid?.props.childAspect?.type).toBe('string|number');
  });
});
