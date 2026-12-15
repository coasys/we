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

  it('reveals an instance that is open without writing it, and says there is none when it is not', () => {
    const { templatePanels, arrangement } = build();
    const press = <T>(fn: () => T): T => runWithGesture({ at: {} as Event }, fn);
    expect(press(() => templatePanels.members.revealPanel('inspector', { name: 'Ada' }))).toBe('');
    const ada = templatePanels.members.openPanel('inspector', { name: 'Ada' });
    // The record stays the same object: a page in the panel keeps where it has gone since.
    const record = arrangement.members.panelInstances()[0];
    expect(press(() => templatePanels.members.revealPanel('inspector', { name: 'Ada' }))).toBe(ada);
    expect(arrangement.members.panelInstances()[0]).toBe(record);
    expect(press(() => templatePanels.members.revealPanel('inspector', { name: 'Bo' }))).toBe('');
  });

  describe('dragged out by a press', () => {
    const pointer = { x: 10, y: 20, pointerId: 7 };
    const press = <T>(fn: () => T): T => runWithGesture({ at: {} as Event }, fn);
    const event = (init: { clientX: number; clientY: number; pointerId: number }) => init as unknown as PointerEvent;
    // A panel declared closed, as the page panel is: nothing of it is on screen until it is dropped.
    const page = { id: 'page', title: 'Page', snap: 'right' as const, open: false, node: { type: 'div' } };
    const STAND_IN = 'template:page';
    beforeEach(() => setTemplatePanels([...panels, page], SCOPE));
    const instances = (parts: ReturnType<typeof build>) =>
      parts.arrangement.members.panelInstances().map((instance) => instance.id);
    const release = (x: number, y: number) => {
      platform.emit('pointerup', event({ clientX: x, clientY: y, pointerId: 7 }));
      platform.flushFrames();
    };

    // The middle of a snap point's target, read from what the drag offers.
    const centreOf = (parts: ReturnType<typeof build>, snap: string) => {
      const target = parts.drag.members.snapTargets().find((entry) => entry.id === snap)!;
      const px = (value: string) => Number.parseFloat(value);
      return { x: px(target.left) + px(target.width) / 2, y: px(target.top) + px(target.height) / 2 };
    };
    it('opens nothing while the pointer is held, and shows the guides and an outline named as the drag asks', () => {
      const parts = build();
      void press(() => parts.templatePanels.members.dragPanel('page', { path: '/a' }, pointer, { title: 'A' }));
      platform.emit('pointermove', event({ clientX: 1430, clientY: 450, pointerId: 7 }));
      platform.flushFrames();
      expect(instances(parts)).toEqual([]);
      expect(parts.drag.members.movingDock()).toBe(STAND_IN);
      expect(parts.drag.members.dragGhost()).toMatchObject({ title: 'A' });
      expect(parts.drag.members.snapTargets().length).toBeGreaterThan(0);
      release(1430, 450);
    });

    it('opens the instance at the snap point under the pointer when it is released there', async () => {
      const parts = build();
      const done = press(() => parts.templatePanels.members.dragPanel('page', { path: '/a' }, pointer, { title: 'A' }));
      const at = centreOf(parts, 'bottom-left');
      platform.emit('pointermove', event({ clientX: at.x, clientY: at.y, pointerId: 7 }));
      expect(parts.drag.members.activeSnap()).toBe('bottom-left');
      release(at.x, at.y);
      const id = await done;
      expect(id).not.toBe('');
      expect(instances(parts)).toEqual([id]);
      const request = parts.docks.dockRequests().find((entry) => entry.id === id)!;
      expect(parts.docks.placementOf(request).snap).toBe('bottom-left');
      expect(parts.drag.members.movingDock()).toBe(null);
      expect(platform.listeners('pointermove')).toBe(0);
    });

    it('opens nothing when it is released over no target', async () => {
      const parts = build();
      // Nothing else floats, so the middle of the screen offers no stack to join.
      parts.arrangement.members.closeTemplatePanel('inspector');
      const done = press(() => parts.templatePanels.members.dragPanel('page', { path: '/a' }, pointer));
      platform.emit('pointermove', event({ clientX: 720, clientY: 450, pointerId: 7 }));
      release(720, 450);
      await expect(done).resolves.toBe('');
      expect(instances(parts)).toEqual([]);
      expect(parts.drag.members.movingDock()).toBe(null);
      expect(parts.drag.members.dragGhost()).toBe(null);
      expect(platform.listeners('pointerup')).toBe(0);
    });

    it('opens nothing when the pointer is cancelled over a target', async () => {
      const parts = build();
      const done = press(() => parts.templatePanels.members.dragPanel('page', { path: '/a' }, pointer));
      const at = centreOf(parts, 'bottom-left');
      platform.emit('pointermove', event({ clientX: at.x, clientY: at.y, pointerId: 7 }));
      platform.emit('pointercancel', event({ clientX: at.x, clientY: at.y, pointerId: 7 }));
      platform.flushFrames();
      await expect(done).resolves.toBe('');
      expect(instances(parts)).toEqual([]);
      expect(parts.drag.members.movingDock()).toBe(null);
    });

    it('moves a page that is already open instead of opening a second', async () => {
      const parts = build();
      const open = parts.templatePanels.members.openPanel('page', { path: '/a' });
      const record = parts.arrangement.members.panelInstances()[0];
      const done = press(() => parts.templatePanels.members.dragPanel('page', { path: '/a' }, pointer));
      expect(parts.arrangement.members.panelInstances()[0]).toBe(record);
      const at = centreOf(parts, 'bottom-left');
      expect(parts.drag.members.movingDock()).toBe(open);
      platform.emit('pointermove', event({ clientX: at.x, clientY: at.y, pointerId: 7 }));
      release(at.x, at.y);
      await expect(done).resolves.toBe(open);
      expect(instances(parts)).toEqual([open]);
      const request = parts.docks.dockRequests().find((entry) => entry.id === open)!;
      expect(parts.docks.placementOf(request).snap).toBe('bottom-left');
    });

    it("lets go when its pointer is cancelled, and ignores another finger's", async () => {
      const { templatePanels, drag } = build();
      const done = press(() => templatePanels.members.dragPanel('page', {}, pointer));
      expect(drag.members.movingDock()).toBe(STAND_IN);
      platform.emit('pointercancel', event({ clientX: 0, clientY: 0, pointerId: 99 }));
      expect(drag.members.movingDock()).toBe(STAND_IN);
      platform.emit('pointercancel', event({ clientX: 0, clientY: 0, pointerId: 7 }));
      await expect(done).resolves.toBe('');
      expect(drag.members.movingDock()).toBe(null);
      expect(platform.listeners('pointercancel')).toBe(0);
    });

    it('opens nothing for a call nobody pressed', async () => {
      const { templatePanels, arrangement, drag } = build();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      await expect(templatePanels.members.dragPanel('page', {}, pointer)).resolves.toBe('');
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
