/**
 * WE's space panel, the hub: it opens on the space, opens an area from its tile and goes back, and a
 * caller that names one of the tabbed panel's sections lands in the area that holds it now.
 *
 * Rendered through the real schema and renderer. Narrow, as a test's box has no width.
 */
import { chromeComponentRegistry } from '@solid/registries/componentRegistry';
import { cleanup, render } from '@solidjs/testing-library';
import { RenderSchema } from '@we/schema-solid';
import { spaceHubPanel } from '@we/template-shell';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);

function renderHub(openedOn: string) {
  const watched: string[] = [];
  const stores = {
    shell: { spaces: [{ id: 'space-1', name: 'Allotment', kind: 'shared', canAdminister: true, isWeSpace: true }] },
    currentDataset: { handle: true },
    $currentDataset: () => ({ handle: true }),
    weApp: {
      chrome: { spaceSettingsTab: openedOn, spaceSettingsFocus: '' },
      layout: { narrowWindow: false },
      spaces: {
        currentDataset: { id: 'space-1' },
        spaceInvites: { 'space-1': { shareLink: 'https://we.example/space/space-1' } },
        watchSpaceStatus: (id: string) => watched.push(id),
        unwatchSpaceStatus: (id: string) => watched.splice(watched.indexOf(id), 1),
        spaceStatus: { phase: 'unavailable', state: '', light: '', groups: [] },
        spaceLog: { available: false, level: 'info', following: true, dropped: false, text: '' },
        spaceFeatures: {},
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
  return { watched, press, text, pressable };
}

describe("WE's space panel", () => {
  it('opens on the space, with a tile for every area', () => {
    const { text } = renderHub('about');
    expect(text()).toContain('Allotment');
    for (const area of ['People', 'How it works', 'Views & modules', 'Look', 'Advanced', 'About this space'])
      expect(text()).toContain(area);
    expect(text()).toContain('https://we.example/space/space-1');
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

  it("lands a caller naming the tabbed panel's section in the area that holds it", () => {
    const { watched, pressable } = renderHub('status');
    expect(watched).toEqual(['space-1']);
    // In an area, the only way out is Back.
    expect(pressable().map((el) => el.getAttribute('aria-label'))).toContain('Back to the space');
  });
});
