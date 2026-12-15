/**
 * Copying a page into the space, for everyone in it.
 *
 * The copy goes into the space's templates and takes the original's place: a section's in the section
 * list (one write, so a space is never left with both or neither), a slot's page as the community's
 * choice for that slot.
 */
import type { TemplateSchema } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { forkBlocked, type ForkViewDeps, forkViewIntoSpace } from '../src/shared/stores/space/forkView';

function setup(opts: { admin?: boolean; inSpace?: boolean } = {}) {
  const spaceTemplates: TemplateSchema[] = [];
  let enabled = ['about', 'cards', 'graph'];
  const writes: string[][] = [];
  /** The slot choices made for the space: slot key, then the view. */
  const slotChoices: [string, string][] = [];
  /** How each save was asked to behave — whether it was to become the template on screen. */
  const saves: { activate?: boolean; rename?: boolean }[] = [];
  const deps: ForkViewDeps = {
    space: {
      routableViews: () => [
        {
          id: 'cards',
          segment: 'cards',
          schema: { id: 'cards', type: 'Column', meta: { name: 'Cards', role: 'view' } },
        },
      ],
      slotViewPool: () => [
        {
          id: 'slot:flow',
          schema: {
            type: 'Column',
            meta: { name: 'Flow', role: 'view', draws: [{ subject: 'record', entity: 'Workflow' }] },
          },
        },
        {
          id: 'slot:record',
          schema: { type: 'Column', meta: { name: 'Record', role: 'view', draws: [{ subject: 'record' }] } },
        },
      ],
      setSlotView: async (slot: string, viewId: string) => {
        slotChoices.push([slot, viewId]);
      },
      enabledViewIds: () => enabled,
      setViewEnabled: async (id: string, on: boolean) => {
        enabled = on ? [...enabled, id] : enabled.filter((v) => v !== id);
      },
      reorderViews: async (ids: string[]) => {
        enabled = ids.filter((id) => enabled.includes(id));
        writes.push(enabled);
      },
    } as never,
    policy: { canAdministerCurrentSpace: () => opts.admin ?? true },
    dataset: { currentDataset: () => (opts.inSpace === false ? null : { id: 'ds' }) } as never,
    template: {
      spaceTemplates: () => spaceTemplates,
      saveTemplateAs: async (
        schema: TemplateSchema,
        _where?: string,
        options: { activate?: boolean; rename?: boolean } = {},
      ) => {
        saves.push(options);
        spaceTemplates.push({ ...schema, id: 'cards-yours' });
        return true;
      },
    } as never,
  };
  return { deps, slotChoices, enabled: () => enabled, writes, spaceTemplates, saves };
}

describe('copying the page of a slot', () => {
  it('saves the copy and makes it the slot choice, leaving the section list alone', async () => {
    const { deps, enabled, spaceTemplates, slotChoices } = setup();
    expect(await forkViewIntoSpace(deps, 'slot:flow')).toBe('cards-yours');
    expect(spaceTemplates[0].forkedFrom).toBe('slot:flow');
    expect(slotChoices).toEqual([['flow', 'cards-yours']]);
    expect(enabled()).toEqual(['about', 'cards', 'graph']);
  });

  it('is refused to somebody who does not run the space', async () => {
    const { deps, slotChoices, spaceTemplates } = setup({ admin: false });
    expect(forkBlocked(deps, 'slot:flow')).toMatch(/runs this space/);
    expect(await forkViewIntoSpace(deps, 'slot:flow')).toBeNull();
    expect(slotChoices).toEqual([]);
    expect(spaceTemplates).toEqual([]);
  });

  it('is refused for a page that shows every kind of record, which has no one choice to take', async () => {
    const { deps, slotChoices, spaceTemplates } = setup();
    expect(forkBlocked(deps, 'slot:record')).toMatch(/every kind of record/);
    expect(await forkViewIntoSpace(deps, 'slot:record')).toBeNull();
    expect(slotChoices).toEqual([]);
    expect(spaceTemplates).toEqual([]);
  });
});

describe('copying a section in its place', () => {
  it('puts the copy where the original was, and the original out of the list', async () => {
    const { deps, enabled, spaceTemplates, saves } = setup();
    expect(await forkViewIntoSpace(deps, 'cards')).toBe('cards-yours');
    expect(enabled()).toEqual(['about', 'cards-yours', 'graph']);
    expect(spaceTemplates[0].forkedFrom).toBe('cards');
    expect(spaceTemplates[0].meta?.role).toBe('view');
    // Not made the template on screen, which replaced the whole shell with the one section; and not
    // renamed "(yours)", which every member would read in the nav.
    expect(saves).toEqual([{ activate: false, rename: false }]);
  });

  it('is refused to somebody who does not run the space, and says so', async () => {
    const { deps, enabled } = setup({ admin: false });
    expect(forkBlocked(deps, 'cards')).toMatch(/runs this space/);
    expect(await forkViewIntoSpace(deps, 'cards')).toBeNull();
    expect(enabled()).toEqual(['about', 'cards', 'graph']);
  });

  it('is offered only inside a space', () => {
    expect(forkBlocked(setup({ inSpace: false }).deps, 'cards')).toMatch(/Open a space/);
  });

  it('copies nothing for a page that is not there', async () => {
    const { deps, spaceTemplates } = setup();
    expect(await forkViewIntoSpace(deps, 'no-such-view')).toBeNull();
    expect(spaceTemplates).toEqual([]);
  });
});
