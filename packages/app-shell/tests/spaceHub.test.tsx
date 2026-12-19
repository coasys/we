/**
 * WE's space panel, the hub: it opens on the space and a tile for each area, opens one and goes back, and a
 * caller that names one of the tabbed panel's sections lands in the area that holds it now.
 *
 * Rendered through the real schema and renderer. Narrow, as a test's box has no width.
 */
import { chromeComponentRegistry } from '@solid/registries/componentRegistry';
import { cleanup, render } from '@solidjs/testing-library';
import { RenderSchema } from '@we/schema-solid';
import { spaceHubPanel } from '@we/template-shell';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);

function renderHub(openedOn: string, addable: { id: string; name: string; installed: boolean }[] = []) {
  const addHere = vi.fn(async () => undefined);
  const watched: string[] = [];
  const stores = {
    shell: { spaces: [{ id: 'space-1', name: 'Allotment', kind: 'shared', canAdminister: true, isWeSpace: true }] },
    currentDataset: { handle: true },
    $currentDataset: () => ({ handle: true }),
    weApp: {
      chrome: { spaceSettingsTab: openedOn, spaceSettingsFocus: '' },
      bundles: {
        socialDnaHere: addable.map((entry) => ({ ...entry, icon: 'stack', description: '', includes: '2 flows' })),
        addHere,
        busy: false,
      },
      layout: { narrowWindow: false },
      spaces: {
        currentDataset: { id: 'space-1' },
        spaceInvites: { 'space-1': { shareLink: 'https://we.example/space/space-1' } },
        watchSpaceStatus: (id: string) => watched.push(id),
        unwatchSpaceStatus: (id: string) => watched.splice(watched.indexOf(id), 1),
        spaceStatus: { phase: 'unavailable', state: '', light: '', summary: null, groups: [] },
        spaceLog: { available: false, level: 'info', following: true, dropped: false, text: '' },
        spaceFeatures: {
          'space-1': {
            usesViews: true,
            views: [{ id: 'feed', label: 'Feed', enabled: true, visible: true }],
            modules: [],
          },
        },
        spaceSync: {},
      },
    },
  };
  const { container } = render(() => (
    <RenderSchema node={spaceHubPanel as never} stores={stores} registry={chromeComponentRegistry as never} />
  ));
  const pressable = () => [...container.querySelectorAll<HTMLElement>('[role="button"]')];
  const press = (label: string) => {
    const found = pressable().find(
      (el) => el.getAttribute('aria-label')?.startsWith(label) || el.textContent?.includes(label),
    );
    expect(found, label).toBeDefined();
    found!.click();
  };
  const text = () => container.textContent ?? '';
  return { watched, press, text, pressable, addHere, container };
}

describe("WE's space panel", () => {
  it('opens on the space, with a tile for every area, the overview first', () => {
    const { text, container } = renderHub('about');
    expect(text()).toContain('Allotment');
    for (const area of [
      'Overview',
      'Content',
      'Graph',
      'People',
      'How it works',
      'Views & modules',
      'Look',
      'Advanced',
    ])
      expect(text()).toContain(area);
    expect(text()).not.toContain('About this space');
    // The invite link is a read-only field's value, not words on the page.
    const link = 'https://we.example/space/space-1';
    const fields = [...container.querySelectorAll('we-input')] as (HTMLElement & { value?: unknown })[];
    expect(fields.some((field) => field.value === link || field.getAttribute('value') === link)).toBe(true);
  });

  it('opens an area from its tile, and Back returns to the hub', () => {
    const { watched, press, text } = renderHub('about');
    press('Advanced');
    // Advanced holds the status, which is read while it is on screen.
    expect(watched).toEqual(['space-1']);
    expect(text()).not.toContain('How it works');
    press('Back');
    expect(watched).toEqual([]);
    expect(text()).toContain('How it works');
  });

  it('opens the overview as an area of its own, with Back to the hub', () => {
    const { press, text } = renderHub('about');
    press('Overview');
    expect(text()).toContain('Invite people');
    expect(text()).not.toContain('How it works');
    press('Back');
    expect(text()).not.toContain('Invite people');
    expect(text()).toContain('How it works');
  });

  it("lands a caller naming the tabbed panel's section in the area that holds it", () => {
    const { watched, pressable } = renderHub('status');
    expect(watched).toEqual(['space-1']);
    // In an area, the only way out is Back.
    expect(pressable().map((el) => el.getAttribute('aria-label'))).toContain('Back to the space');
  });

  it('offers what the space can add from the library, and adds the one chosen', () => {
    const { text, pressLabelled, addHere } = (() => {
      const hub = renderHub('features', [
        { id: 'review', name: 'Review kit', installed: false },
        { id: 'chores', name: 'Chores', installed: true },
      ]);
      const pressLabelled = (label: string) => {
        const found = [...document.querySelectorAll<HTMLElement>('we-button')].find(
          (el) => el.textContent?.trim() === label || (el as HTMLElement & { label?: string }).label === label,
        );
        expect(found, label).toBeDefined();
        found!.click();
      };
      return { ...hub, pressLabelled };
    })();
    pressLabelled('Add a view');
    expect(text()).toContain('Adds 2 flows');
    expect(text()).toContain('In this space');
    pressLabelled('Add Review kit to this space');
    expect(addHere).toHaveBeenCalledWith('review');
  });

  it('offers no picker where nothing can be added here', () => {
    renderHub('features');
    const adds = [...document.querySelectorAll<HTMLElement>('we-button')].filter(
      (el) => el.textContent?.trim() === 'Add',
    );
    expect(adds).toHaveLength(0);
  });
});
