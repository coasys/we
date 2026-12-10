/**
 * A space's status is read exactly while its Status section is on screen — which a press changes, and
 * so does a window crossing the phone breakpoint, where the panel swaps its tabs for a list.
 *
 * Rendered through the real panel schema and renderer, with the store's watch recorded.
 */
import { chromeComponentRegistry } from '@solid/registries/componentRegistry';
import { cleanup, render } from '@solidjs/testing-library';
import { RenderSchema } from '@we/schema-solid';
import { spaceSettingsPanel } from '@we/template-shell';
import { createSignal } from 'solid-js';
import { afterEach, describe, expect, it } from 'vitest';

afterEach(cleanup);

function renderPanel(options: { narrow: boolean; openedOn: string }) {
  const [narrow, setNarrow] = createSignal(options.narrow);
  /** The spaces watched now: one entry for each watch not yet released. */
  const watched: string[] = [];
  const stores = {
    shellStore: { spaceSettingsTab: options.openedOn, spaceSettingsFocus: '' },
    layoutStore: {
      get narrowWindow() {
        return narrow();
      },
    },
    shell: { spaces: [{ id: 'space-1', name: 'Allotment', kind: 'shared', canAdminister: true, isWeSpace: true }] },
    datasetStore: { currentDataset: { id: 'space-1' } },
    $currentDataset: () => ({ id: 'space-1' }),
    spaceStore: {
      watchSpaceStatus: (id: string) => watched.push(id),
      unwatchSpaceStatus: (id: string) => {
        const at = watched.indexOf(id);
        if (at >= 0) watched.splice(at, 1);
      },
      spaceStatus: { phase: 'unavailable', state: '', light: '', groups: [] },
      spaceLog: { available: false, level: 'info', following: true, dropped: false, text: '' },
      spaceFeatures: {},
    },
  };
  const { container, unmount } = render(() => (
    <RenderSchema node={spaceSettingsPanel as never} stores={stores} registry={chromeComponentRegistry as never} />
  ));
  const press = (tag: string, label: string) => {
    const found = [...container.querySelectorAll<HTMLElement>(tag)].find(
      (el) => el.textContent?.trim() === label || (el as HTMLElement & { label?: string }).label === label,
    );
    expect(found, `${tag} ${label}`).toBeDefined();
    found!.click();
  };
  return { watched, setNarrow, press, unmount };
}

describe("reading a space's status", () => {
  it('starts with the Status tab and stops with another one', () => {
    const { watched, press } = renderPanel({ narrow: false, openedOn: 'about' });
    expect(watched).toEqual([]);
    press('we-tab', 'Status');
    expect(watched).toEqual(['space-1']);
    press('we-tab', 'People');
    expect(watched).toEqual([]);
  });

  it('starts again when a wider window shows the section Back had left', () => {
    const { watched, setNarrow, press } = renderPanel({ narrow: true, openedOn: 'about' });
    press('we-button', 'Status');
    expect(watched).toEqual(['space-1']);
    press('we-button', 'Back');
    expect(watched).toEqual([]);

    // The tabs are back, on Status: it is on screen again.
    setNarrow(false);
    expect(watched).toEqual(['space-1']);
  });

  it('stops when a narrower window puts the list in front of the section', () => {
    const { watched, setNarrow, press } = renderPanel({ narrow: false, openedOn: 'about' });
    press('we-tab', 'Status');

    // No section was ever opened from the phone's list, so the list is what a phone shows.
    setNarrow(true);
    expect(watched).toEqual([]);
    setNarrow(false);
    expect(watched).toEqual(['space-1']);
  });

  it('stops when the panel goes', () => {
    const { watched, press, unmount } = renderPanel({ narrow: false, openedOn: 'about' });
    press('we-tab', 'Status');
    unmount();
    expect(watched).toEqual([]);
  });
});
