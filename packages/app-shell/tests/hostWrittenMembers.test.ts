import { describe, expect, it } from 'vitest';

import { ENABLED_SECTIONS, noSectionsNode, notHereNode } from '../src/shared/registries/sectionRoutes';
import { TEMPLATE_SURFACE } from '../src/shared/registries/templateSurface';

/*
  The host writes expressions of its own into the routes it builds for a template: the gate on each
  section's route (`expandViewRoutes`'s `activeIds`) and the pages drawn when an address names no
  section the space has. Those are evaluated against the template's bag, not the host's, so every
  store member they name has to be in that bag.

  `spaceStore.enabledViewIds` was once taken out of the bag as host wiring, because no template
  names it, and every section page said the space had no sections.
*/
function storeMembers(value: unknown): string[] {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return [...text.matchAll(/\b([a-z]+Store)\.([a-zA-Z]+)/g)].map(([, store, member]) => `${store}.${member}`);
}

const members = [...new Set([ENABLED_SECTIONS, noSectionsNode, notHereNode].flatMap(storeMembers))].sort();

describe("members the host writes into a template's space routes", () => {
  it('include the section gate', () => {
    expect(members).toContain('spaceStore.enabledViewIds');
  });

  for (const path of members) {
    it(`${path} is in the template's bag, not host wiring`, () => {
      const [store, member] = path.split('.');
      const spec = TEMPLATE_SURFACE[store]?.[member];
      expect(spec, `${path} is not on the template surface`).toBeDefined();
      expect(spec, `${path} is host wiring, but a template's route reads it`).not.toBe('wiring');
    });
  }
});
