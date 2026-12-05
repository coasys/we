/**
 * A docked panel's close button, as the host writes it into the panel's frame.
 *
 * The frame is drawn with chrome's bag, so whatever its close button invokes has to be in that bag.
 * A raw store path that is a contract member (reached only under its namespace) or host wiring is
 * not, and the button took the click and did nothing: space settings' own close, after `shell`
 * became a contract, and the editor's panels', after their close keys were made wiring because no
 * schema names them — the host-written frame does.
 */
import { CONTRACT_MEMBERS, CONTRACT_NAMESPACES } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { dockCloseButton, dockRegistry } from '../src/shared/registries/dockRegistry';
import { registerCoreSlots, slotRegistry } from '../src/shared/registries/slotRegistry';
import { CHROME_TIER, inspectTemplateSurface, TEMPLATE_SURFACE } from '../src/shared/registries/templateSurface';

if (!slotRegistry.get('core:bootScreen')) registerCoreSlots();

const closing = dockRegistry.ordered().filter((dock) => dock.close || dock.closeAction);

describe('the close button on a docked panel the host registers', () => {
  it('is drawn for space settings and the editor’s panels', () => {
    expect(closing.map((dock) => dock.id)).toEqual(
      expect.arrayContaining(['shell:space-settings', 'editor:code', 'editor:ai', 'editor:theme']),
    );
  });

  for (const dock of closing) {
    it(`${dock.id} invokes something chrome's bag holds`, () => {
      expect(inspectTemplateSurface(dockCloseButton(dock), CHROME_TIER).blocked).toEqual([]);
    });

    /*
      The grant check alone passes a misspelt contract member: the surface skips a member no contract
      declares rather than blocking it. So each name the button invokes must also exist, as a contract
      member or a store member on the template surface. A module's own store is the module's to hold.
    */
    it(`${dock.id} invokes a member that exists`, () => {
      const invoked = [...JSON.stringify(dockCloseButton(dock)).matchAll(/"\$invoke":"([^"]+)"/g)].map(([, p]) => p);
      expect(invoked.length).toBeGreaterThan(0);
      for (const path of invoked) {
        const [namespace, member] = path.split('.');
        if (namespace === 'modules') continue;
        if (CONTRACT_NAMESPACES.has(namespace))
          expect(CONTRACT_MEMBERS.has(`${namespace}.${member}`), `${path} is no contract's member`).toBe(true);
        else expect(TEMPLATE_SURFACE[namespace]?.[member], `${path} is not on the template surface`).toBeDefined();
      }
    });
  }
});
