/**
 * The shell store's template-panels part: a panel an interface supplies becomes a dock, closes and
 * opens by its id, opens once per set of inputs, goes when the interface stops declaring it, and the
 * arrangement on screen can be saved back as a template. Under each reactivity port.
 */
import { runWithGesture, type TemplateSchema } from '@we/schema-shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestPlatform, type TestPlatform } from '../src/shared/platform/testPlatform';
import { dockRegistry } from '../src/shared/registries/dockRegistry';
import { setTemplatePanels } from '../src/shared/registries/templatePanels';
import { reactivityPorts } from './support/engines';
import { buildParts } from './support/shellPorts';

const SCOPE = 'template-panels-test';
const panels = [{ id: 'inspector', title: 'Inspector', snap: 'left' as const, node: { type: 'div' } }];

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  let platform: TestPlatform;
  const build = () => {
    const parts = buildParts(makePort(), platform);
    disposers.push(parts.dispose);
    parts.arrangement.members.provideAgentDid(() => 'did:me');
    return parts;
  };
  beforeEach(() => {
    platform = createTestPlatform({ url: '/space/test' });
    setTemplatePanels(panels, SCOPE);
  });
  afterEach(() => {
    disposers.splice(0).forEach((dispose) => dispose());
    setTemplatePanels(undefined);
  });

  it('makes a supplied panel a dock, and closes and opens it by its id', () => {
    const { docks, templatePanels, arrangement } = build();
    expect(dockRegistry.get('template:inspector')).toBeDefined();
    expect(docks.dockRequests().find((request) => request.id === 'template:inspector')?.edge).toBe('left');

    arrangement.members.closeTemplatePanel('inspector');
    expect(docks.dockRequests().find((request) => request.id === 'template:inspector')?.edge).toBe(null);
    templatePanels.members.openTemplatePanel('inspector');
    expect(docks.dockRequests().find((request) => request.id === 'template:inspector')?.edge).toBe('left');
  });

  it('withdraws the dock when the interface stops declaring it', () => {
    build();
    setTemplatePanels(undefined);
    expect(dockRegistry.get('template:inspector')).toBeUndefined();
  });

  it('opens one instance per set of inputs, and refuses a panel the interface does not supply', () => {
    const { templatePanels, arrangement, docks } = build();
    const ada = templatePanels.members.openPanel('inspector', { name: 'Ada' });
    expect(templatePanels.members.openPanel('inspector', { name: 'Ada' })).toBe(ada);
    expect(arrangement.members.panelInstances().map((instance) => instance.id)).toEqual([ada]);
    expect(docks.dockRequests().some((request) => request.id === ada)).toBe(true);

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(templatePanels.members.openPanel('nowhere')).toBe('');
    warn.mockRestore();
  });

  describe('dragged out by a press', () => {
    const pointer = { x: 10, y: 20, pointerId: 7 };
    const press = <T>(fn: () => T): T => runWithGesture({ at: {} as Event }, fn);
    const event = (init: { clientX: number; clientY: number; pointerId: number }) => init as unknown as PointerEvent;

    it('opens an instance and hands it the pointer, until the pointer is let go', () => {
      const { templatePanels, arrangement, drag } = build();
      const id = press(() => templatePanels.members.dragPanel('inspector', { name: 'Ada' }, pointer));
      expect(id).not.toBe('');
      expect(arrangement.members.panelInstances().map((instance) => instance.id)).toEqual([id]);
      expect(drag.members.movingDock()).toBe(id);

      platform.emit('pointermove', event({ clientX: 60, clientY: 70, pointerId: 7 }));
      expect(drag.members.movingDock()).toBe(id);

      platform.emit('pointerup', event({ clientX: 60, clientY: 70, pointerId: 7 }));
      expect(drag.members.movingDock()).toBe(null);
      // Dropped outside every snap, it stays where it was dropped: the instance is still open.
      expect(arrangement.members.panelInstances().map((instance) => instance.id)).toEqual([id]);
      // And nothing is left listening.
      expect(platform.listeners('pointermove')).toBe(0);
      expect(platform.listeners('pointerup')).toBe(0);
    });

    it('lets go when its pointer is cancelled, and stops listening', () => {
      const { templatePanels, drag } = build();
      const id = press(() => templatePanels.members.dragPanel('inspector', {}, pointer));
      expect(drag.members.movingDock()).toBe(id);
      // Another finger's cancel is not this drag's.
      platform.emit('pointercancel', event({ clientX: 0, clientY: 0, pointerId: 99 }));
      expect(platform.listeners('pointermove')).toBeGreaterThan(0);
      platform.emit('pointercancel', event({ clientX: 0, clientY: 0, pointerId: 7 }));
      expect(drag.members.movingDock()).toBe(null);
      expect(platform.listeners('pointercancel')).toBe(0);
    });

    it('opens nothing for a call nobody pressed', () => {
      const { templatePanels, arrangement, drag } = build();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      expect(templatePanels.members.dragPanel('inspector', {}, pointer)).toBe('');
      warn.mockRestore();
      expect(arrangement.members.panelInstances()).toEqual([]);
      expect(drag.members.movingDock()).toBe(null);
    });
  });

  it('saves the arrangement on screen over the declaration, and nothing else of it', async () => {
    const { templatePanels, docks } = build();
    docks.members.snapDock('template:inspector', 'bottom-right');
    const saved: TemplateSchema[] = [];
    const schema = { type: 'Column', meta: { name: 'Mine', panels } } as unknown as TemplateSchema;
    templatePanels.members.provideTemplateSaver({
      current: () => schema,
      save: (next) => {
        saved.push(next);
        return Promise.resolve(true);
      },
    });
    await expect(templatePanels.members.saveArrangementAsTemplate()).resolves.toBe(true);
    expect(saved[0].meta?.panels?.[0]).toMatchObject({ id: 'inspector', title: 'Inspector', snap: 'bottom-right' });
  });
});
