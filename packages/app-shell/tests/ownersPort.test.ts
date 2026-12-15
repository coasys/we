/**
 * Copying a section in place of the original, for everyone in the space.
 *
 * The copy goes into the space's templates and takes the original's place in the section list — the
 * same position, the original gone from it — in one write of the list, so a space is never left with
 * both or neither.
 */
import type { TemplateSchema } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { createOwnersPort } from '../src/frameworks/solid/providers/ownersPort';

function setup(opts: { admin?: boolean; inSpace?: boolean } = {}) {
  const spaceTemplates: TemplateSchema[] = [];
  let enabled = ['about', 'cards', 'graph'];
  const writes: string[][] = [];
  /** The slot choices made for the space: slot key, then the view. */
  const slotChoices: [string, string][] = [];
  /** How each save was asked to behave — whether it was to become the template on screen. */
  const saves: { activate?: boolean; rename?: boolean }[] = [];
  const switches: string[] = [];
  const screen = {
    switcherId: 'my-shell',
    template: { id: 'my-shell', type: 'Column', meta: { name: 'My shell' } } as TemplateSchema,
  };
  const view = {
    id: 'cards',
    segment: 'cards',
    schema: { id: 'cards', type: 'Column', meta: { name: 'Cards', role: 'view' } },
  };
  const port = createOwnersPort({
    space: {
      routableViews: () => [view],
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
      activeModules: () => [],
      installedModules: () => [],
      enabledModules: () => [],
    } as never,
    policy: { canAdministerCurrentSpace: () => opts.admin ?? true },
    shell: {} as never,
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
      // The template on screen and the switcher's id for it, moved by switchTemplate as the store does.
      get currentTemplate() {
        return screen.template;
      },
      currentSwitcherId: () => screen.switcherId,
      switchTemplate: (id: string) => {
        switches.push(id);
        screen.switcherId = id;
        screen.template =
          id === 'my-shell'
            ? ({ id: 'my-shell', type: 'Column', meta: { name: 'My shell' } } as TemplateSchema)
            : ({ id, type: 'Column', meta: { name: 'Cards (yours)', role: 'view' } } as TemplateSchema);
      },
    } as never,
  });
  return { port, slotChoices, enabled: () => enabled, writes, spaceTemplates, saves, switches, screen };
}

describe('copying the page of a slot', () => {
  it('is a view built into the product, copied for the space', () => {
    const { port } = setup();
    expect(port.view('slot:flow')).toMatchObject({ name: 'Flow', forkBlocked: '' });
    expect(port.view('slot:flow')?.source).toMatch(/^built into /);
  });

  // The copy itself is `forkViewIntoSpace`'s, judged in forkView.test.ts; the port hands it the stores.
  it('saves the copy and makes it the slot choice, leaving the section list alone', async () => {
    const { port, enabled, spaceTemplates, slotChoices } = setup();
    expect(await port.forkView!('slot:flow')).toBe('cards-yours');
    expect(spaceTemplates[0].forkedFrom).toBe('slot:flow');
    expect(slotChoices).toEqual([['flow', 'cards-yours']]);
    expect(enabled()).toEqual(['about', 'cards', 'graph']);
  });

  it('says why it cannot be copied to somebody who does not run the space', () => {
    expect(setup({ admin: false }).port.view('slot:flow')?.forkBlocked).toMatch(/runs this space/);
  });

  it('says why a page that shows every kind of record cannot be copied', () => {
    expect(setup().port.view('slot:record')?.forkBlocked).toMatch(/every kind of record/);
  });
});

describe('copying a section in its place', () => {
  it('puts the copy where the original was, and the original out of the list', async () => {
    const { port, enabled, saves } = setup();
    expect(await port.forkView!('cards')).toBe('cards-yours');
    expect(enabled()).toEqual(['about', 'cards-yours', 'graph']);
    expect(saves).toEqual([{ activate: false, rename: false }]);
  });

  it('says why it cannot be copied to somebody who does not run the space', () => {
    expect(setup({ admin: false }).port.view('cards')?.forkBlocked).toMatch(/runs this space/);
  });

  it('is offered only inside a space', () => {
    expect(setup({ inSpace: false }).port.view('cards')?.forkBlocked).toMatch(/Open a space/);
  });
});

/*
  What arranging a module's panel keeps the module's is read off the panel: the parts it places, by
  name. A panel that pasted a piece in rather than placing it is not credited with keeping it.
*/
describe('what arranging a module’s panel keeps', () => {
  it('names the parts a panel places, in order, and only those', async () => {
    const { moduleRegistry } = await import('../src/shared/registries/moduleRegistry');
    moduleRegistry.register(
      {
        manifest: { id: 'kept', name: 'Kept' },
        contributes: {
          parts: {
            meter: { node: { type: 'we-badge' }, label: 'Meter' },
            feed: { node: { type: 'Column' }, label: 'Feed' },
          },
          panels: [
            {
              name: 'main',
              title: 'Main',
              node: {
                type: 'Column',
                children: [
                  { type: '$part', props: { id: 'kept.feed' } },
                  { type: 'we-text', children: ['pasted'] },
                  { type: '$part', props: { id: 'kept.meter' } },
                  { type: '$part', props: { id: 'kept.feed' } },
                ],
              },
            },
            { name: 'flat', title: 'Flat', node: { type: 'Column', children: [{ type: 'we-badge' }] } },
          ],
        },
      },
      { backend: 'ad4m', framework: 'solid' },
    );
    try {
      const { port } = setup();
      expect(port.panel('kept:main')).toMatchObject({ composed: true, placed: ['Feed', 'Meter'] });
      expect(port.panel('kept:flat')).toMatchObject({ composed: false, placed: [] });
    } finally {
      moduleRegistry.unregister('kept');
    }
  });
});

/*
  Editing a copied section opens it on its own, the shell around it gone. The way back to that shell
  is remembered, so the editor can offer it instead of leaving somebody to find the template menu.
*/
describe('a section edited on its own', () => {
  it('says nothing while a shell is on screen', () => {
    const { port } = setup();
    expect(port.sectionOnItsOwn!()).toBeNull();
  });

  it('remembers the shell it was opened from, and goes back to it', () => {
    const { port, switches } = setup();
    port.openTemplate!('cards-yours');
    const on = port.sectionOnItsOwn!();
    expect(on).toMatchObject({ section: 'Cards (yours)', shell: { name: 'My shell' } });
    on!.shell!.back();
    expect(switches.at(-1)).toBe('my-shell');
    expect(port.sectionOnItsOwn!()).toBeNull();
  });

  it('still says what is on screen with no shell to go back to', () => {
    const { port, screen } = setup();
    screen.template = { id: 'x', type: 'Column', meta: { name: 'About', role: 'view' } } as TemplateSchema;
    expect(port.sectionOnItsOwn!()).toEqual({ section: 'About' });
  });
});
