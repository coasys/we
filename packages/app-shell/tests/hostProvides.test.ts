/**
 * What WE advertises to a template's `requires`: the depths it meets sign-in at, and the core catalog
 * at the version its generated document carries.
 */
import { CORE_CATALOG_VERSION, requiresProblems } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { hostProvides } from '../src/shared/hostProvides';

const requiring = (requires: object) => ({ meta: { name: 'T', description: '', icon: '', requires } });

describe('hostProvides', () => {
  const provides = hostProvides([]);

  it('meets session at every depth, and other contracts only by their members', () => {
    expect(
      requiresProblems(requiring({ contracts: { session: { version: '^0.1', depth: ['steps'] } } }), provides),
    ).toEqual([]);
    expect(
      requiresProblems(requiring({ contracts: { navigation: { version: '*', depth: ['steps'] } } }), provides),
    ).toEqual(['it accepts "navigation" at steps; this host meets it at redraw']);
  });

  it('provides the core catalog at its generated version', () => {
    expect(provides.catalogs.get('core')).toBe(CORE_CATALOG_VERSION);
    expect(requiresProblems(requiring({ catalogs: { core: '^1' } }), provides)).toEqual([]);
  });
});
