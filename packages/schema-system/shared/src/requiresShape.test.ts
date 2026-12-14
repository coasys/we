import { describe, expect, it } from 'vitest';

import {
  caretRange,
  type HostProvides,
  isVersionRange,
  normalizeRequires,
  requiresProblems,
  satisfies,
  upgradeRequires,
  withRequirement,
} from './requiresShape';
import { readTemplate } from './templateFormat';

describe('version ranges', () => {
  it.each([
    ['0.5.3', '^0.5', true],
    ['0.6.0', '^0.5', false],
    ['1.4.0', '^1', true],
    ['2.0.0', '^1', false],
    ['1.2.9', '~1.2', true],
    ['1.3.0', '~1.2', false],
    ['3.0.0', '>=1.2', true],
    ['1.2.0', '1.2', true],
    ['1.2.1', '1.2.0', false],
    ['0.0.1', '*', true],
  ])('%s satisfies %s: %s', (version, range, expected) => {
    expect(satisfies(version, range)).toBe(expected);
  });

  it('knows which ranges it understands', () => {
    expect(['*', '^0.5', '~1', '>=2.1.0', '1.0.0'].every(isVersionRange)).toBe(true);
    expect(['latest', '^x', ''].some(isVersionRange)).toBe(false);
  });

  it('writes ^MAJOR from 1 and ^0.MINOR before', () => {
    expect(caretRange('0.5.0')).toBe('^0.5');
    expect(caretRange('2.3.1')).toBe('^2');
  });
});

describe('format 1 to 2', () => {
  const v1 = { schemaVersion: 1, meta: { name: 'x', requires: { contracts: ['navigation'], modules: ['call'] } } };

  it('reads id lists as maps at any version', () => {
    expect(upgradeRequires(v1.meta.requires)).toEqual({ contracts: { navigation: '*' }, modules: { call: '*' } });
    expect(readTemplate(v1)).toMatchObject({
      schemaVersion: 2,
      meta: { requires: { contracts: { navigation: '*' } } },
    });
  });

  it('normalizes either format to the same shape', () => {
    const v2 = { meta: { requires: { contracts: { navigation: '*' }, modules: { call: '*' } } } };
    expect(normalizeRequires(v1)).toEqual(normalizeRequires(v2));
  });

  it('adds a requirement without losing a range already there', () => {
    expect(withRequirement({ modules: ['call'] }, 'modules', 'flux')).toEqual({ modules: { call: '*', flux: '*' } });
    expect(withRequirement({ modules: { call: '^1' } }, 'modules', 'call')).toEqual({ modules: { call: '^1' } });
  });
});

describe('requiresProblems', () => {
  const provides: HostProvides = {
    contracts: new Map([
      ['navigation', '0.5.0'],
      ['session', '1.0.0'],
    ]),
    functions: new Map(),
    modules: new Map([['call', '0.0.0']]),
    parts: new Map([['host.sidebar', '1.0.0']]),
    catalogs: new Map(),
  };
  const t = (requires: Record<string, unknown>) => ({ meta: { requires } });

  it('passes what the host provides in range', () => {
    expect(
      requiresProblems(t({ contracts: { navigation: '^0.5' }, parts: { 'host.sidebar': '^1' } }), provides),
    ).toEqual([]);
  });

  it('refuses something missing or out of range, but never a missing optional', () => {
    expect(
      requiresProblems(
        t({ contracts: { navigation: '^0.6', layout: '^0.1' }, optionalModules: { flux: '*' } }),
        provides,
      ),
    ).toEqual([
      'it needs the contract "navigation" at ^0.6; this host provides 0.5.0',
      'it needs the contract "layout", which this host does not provide',
    ]);
  });

  it('refuses a key it does not know, rather than ignore it', () => {
    expect(requiresProblems(t({ telepathy: { x: '*' } }), provides)).toEqual([
      'it needs "telepathy", which this host does not know',
    ]);
  });

  it('meets a contract at an accepted depth, redraw when the host names none', () => {
    const steps = t({ contracts: { session: { version: '^1', depth: ['steps'] } } });
    expect(requiresProblems(steps, provides)).toEqual(['it accepts "session" at steps; this host meets it at redraw']);
    expect(requiresProblems(steps, { ...provides, depths: new Map([['session', ['steps', 'redraw']]]) })).toEqual([]);
  });
});
