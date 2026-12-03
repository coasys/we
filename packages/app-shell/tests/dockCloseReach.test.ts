/**
 * A docked panel's close button, as the host writes it into the panel's frame.
 *
 * The frame is drawn with chrome's bag, so whatever its close button invokes has to be in that bag.
 * A raw store path that is a contract member (reached only under its namespace) or host wiring is
 * not, and the button took the click and did nothing: space settings' own close, after `shell`
 * became a contract, and the editor's panels', after their close keys were made wiring because no
 * schema names them — the host-written frame does.
 */
import { describe, expect, it } from 'vitest';

import { dockCloseButton, dockRegistry } from '../src/shared/registries/dockRegistry';
import { registerCoreSlots, slotRegistry } from '../src/shared/registries/slotRegistry';
import { CHROME_TIER, inspectTemplateSurface } from '../src/shared/registries/templateSurface';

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
  }
});
