import { describe, expect, it } from 'vitest';

import { classify } from '../src/shared/registries/templateSurface';
import { ENABLED_VIEWS, notHereNode, noViewsNode } from '../src/shared/registries/viewGate';

/*
  The host writes expressions of its own into the routes it builds for a template: the gate on each
  section's route (`expandViewRoutes`'s `activeIds`) and the pages drawn when an address names no
  section the space has. Those are evaluated against the template's bag, not the host's, so every
  store member they name has to be in that bag.

  `weApp.spaces.enabledViewIds` was once taken out of the bag as host wiring, because no template
  names it, and every section page said the space had no sections.
*/
function storeMembers(value: unknown): string[] {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return [...text.matchAll(/\bweApp\.([a-zA-Z]+)\.([a-zA-Z]+)/g)].map(([, area, member]) => `weApp.${area}.${member}`);
}

const members = [...new Set([ENABLED_VIEWS, noViewsNode, notHereNode].flatMap(storeMembers))].sort();

describe("members the host writes into a template's space routes", () => {
  it('include the section gate', () => {
    expect(members).toContain('weApp.spaces.enabledViewIds');
  });

  for (const path of members) {
    it(`${path} is in the template's bag, not host wiring`, () => {
      const spec = classify(path)?.spec;
      expect(spec, `${path} is not on the template surface`).toBeDefined();
      expect(spec, `${path} is host wiring, but a template's route reads it`).not.toBe('wiring');
    });
  }
});
