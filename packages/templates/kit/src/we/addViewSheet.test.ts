/**
 * The sheet is arrangement over three host members; this holds it to calling the right one for each
 * way in, and to never sending what was described.
 */
import { describe, expect, it } from 'vitest';

import { addViewSheet } from './addViewSheet.ts';

const json = JSON.stringify(addViewSheet({ open: 'sheetOpen', to: { $: "'Work'" } }));

describe('the Add a view sheet', () => {
  it('shows while the local it is given is true, and closes it', () => {
    expect(json).toContain('"condition":{"$":"local.sheetOpen"}');
    expect(json).toContain('"close":{"$setLocal":"sheetOpen","value":false}');
  });

  it('hands what was described to the assistant to read and send, never sending it', () => {
    expect(json).toContain('"$invoke":"shell.openAssistantWith"');
    expect(json).toContain(
      "'Add a view to ' + ('Work') + (count(spaceSettings.viewSlots.filter(s, s.offered != false)) > 1 ? ', shown in ' + (find(",
    );
    expect(json).toContain(").label : '') + ': ' + trim(local.addViewWords)");
    expect(json).not.toContain('"$invoke":"shell.openChat"');
  });

  it('lists what every slot of the space’s template could show, and adds the one picked to its list', () => {
    expect(json).toContain('flat(spaceSettings.viewSlots.filter(s, s.offered != false).map(s, s.options.map(o,');
    expect(json).toContain(
      '"$invoke":"ops.core.placeView","args":[{"$":"{ space: spaceSettings.currentSpace.id, view: local.addViewPicked }"}]',
    );
  });

  it('previews the picked view for this reader alone, in the address', () => {
    expect(json).toContain('"$invoke":"navigation.setParam"');
    expect(json).toContain("'view-' + find(");
  });

  it('starts a blank view under the name given, in the slot chosen, in the editor', () => {
    expect(json).toContain('"$invoke":"shell.startView"');
    expect(json).toContain(
      '{ id: (find(spaceSettings.viewSlots.filter(s, s.offered != false), { id: local.addViewSlot }) ?? find(spaceSettings.viewSlots.filter(s, s.offered != false), { id: split(first(spaceSettings.currentSpace.placedViews',
    );
    expect(json).toContain('{"$":"trim(local.addViewName)"}]');
    expect(json).toContain('"disabled":{"$":"!trim(local.addViewName)');
  });

  it('asks Shows in under every way in, and narrows the library to the slot chosen', () => {
    expect(json).toContain('"Shows in"');
    // One node under the doors and above what each draws, not one inside each.
    expect(json.indexOf('"Shows in"')).toBeLessThan(
      json.indexOf(`"condition":{"$":"local.addViewDoor == 'describe'"}`),
    );
    expect(json).toContain(
      '.filter(o, o.slot == (find(spaceSettings.viewSlots.filter(s, s.offered != false), { id: local.addViewSlot })',
    );
    expect(json).toContain('{"$setLocal":"addViewPicked","value":{"$":"first(flat(');
  });

  it('opens on Describe it, and shows only what the door chosen needs', () => {
    expect(json).toContain('"addViewDoor":{"type":"string","initial":"describe"}');
    for (const door of ['describe', 'library', 'blank']) {
      expect(json).toContain(`"condition":{"$":"local.addViewDoor == '${door}'"}`);
    }
    expect(json).toContain("contains(lower(o.name + ' ' + o.slotLabel), lower(trim(local.addViewSearch)))");
  });

  it('draws the picked card and the chosen door as selected: the ring and the theme’s glow', () => {
    expect(json).toContain("? 'glow' : 'none'");
    expect(json).toContain("? '1px solid accent' : '1px solid border'");
  });
});
