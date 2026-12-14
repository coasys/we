/**
 * How grants compose when one author's work is drawn inside another's: the parent's ∩ the work's,
 * only ever narrowing — and a module's card, which takes the template's grants ∩ what it asks for
 * rather than the chrome bag.
 */
import { pollsModule } from '@we/module-polls';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { embedGrants, moduleCardGrants, unknownGroups } from '../src/shared/registries/grants';
import { moduleRegistry } from '../src/shared/registries/moduleRegistry';
import { CHROME_TIER, SPACE_TIER } from '../src/shared/registries/templateSurface';

describe('embedding grants', () => {
  it('is the parent’s ∩ the work’s, never wider than either', () => {
    expect(embedGrants(SPACE_TIER, ['content', 'session'])).toEqual(['content']);
    expect(embedGrants(['content', 'navigation'], [...CHROME_TIER])).toEqual(['content', 'navigation']);
  });

  it('narrows again for each level of embedding, and for a slot the parent narrows', () => {
    const fragment = embedGrants(SPACE_TIER, ['content', 'identity', 'navigation']);
    const inside = embedGrants(fragment, ['content', 'identity']);
    expect(inside).toEqual(['content', 'identity']);
    // A slot the parent gives `content` and `navigation` only.
    expect(embedGrants(SPACE_TIER, ['content', 'identity', 'navigation'], ['content', 'navigation'])).toEqual([
      'content',
      'navigation',
    ]);
  });
});

describe('a module’s card', () => {
  afterEach(() => {
    moduleRegistry.unregister('stranger');
    vi.restoreAllMocks();
  });

  it('reaches what it asked for that a template has, and nothing a template lacks', () => {
    expect(moduleCardGrants(['content', 'identity'])).toEqual(['content', 'identity']);
    expect(moduleCardGrants(['chrome-only', 'session', 'runtime-admin'])).toEqual([]);
  });

  it('reaches no group at all when its module asks for none', () => {
    expect(moduleCardGrants(undefined)).toEqual([]);
  });

  it('asks the polls card for only what a poll in somebody’s post needs', () => {
    const asked = pollsModule.manifest.requires?.groups ?? [];
    expect(unknownGroups(asked)).toEqual([]);
    expect(moduleCardGrants(asked)).toEqual(['content', 'identity']);
  });

  it('refuses a module asking for a group the host does not have, saying which', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = moduleRegistry.register(
      { manifest: { id: 'stranger', name: 'Stranger', requires: { groups: ['content', 'contnet'] } } },
      { backend: 'ad4m', framework: 'solid' },
    );
    expect(result.registered).toBe(false);
    expect(result.problems?.[0]).toContain('contnet');
  });
});
