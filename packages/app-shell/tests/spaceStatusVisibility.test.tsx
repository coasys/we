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

// The page is part of app Settings, so the package exports no node of its own for it.
import { spaceSettingsPage } from '../../templates/shell/src/spaces/SpaceSettings';

afterEach(cleanup);

function renderSettings(options: { narrow: boolean; openedOn: string; surface?: 'page' | 'panel' }) {
  const [narrow, setNarrow] = createSignal(options.narrow);
  /** The watches held now, as `[space, surface]`: one entry for each not yet released. */
  const watched: [string, string][] = [];
  const stores = {
    shell: { spaces: [{ id: 'space-1', name: 'Allotment', kind: 'shared', canAdminister: true, isWeSpace: true }] },
    // The backend's own handle, opaque: the space's id is read off the shell's row instead.
    currentDataset: { handle: true },
    $currentDataset: () => ({ handle: true }),
    navigation: { params: { id: 'space-1' } },
    weApp: {
      chrome: { spaceSettingsTab: options.openedOn, spaceSettingsFocus: '' },
      layout: {
        get narrowWindow() {
          return narrow();
        },
      },
      spaces: {
        currentDataset: { id: 'space-1' },
        watchSpaceStatus: (id: string, surface: string) => watched.push([id, surface]),
        unwatchSpaceStatus: (id: string, surface: string) => {
          const at = watched.findIndex(([space, on]) => space === id && on === surface);
          if (at >= 0) watched.splice(at, 1);
        },
        spaceStatus: { phase: 'unavailable', state: '', light: '', summary: null, groups: [] },
        spaceLog: { available: false, level: 'info', following: true, dropped: false, text: '' },
        spaceFeatures: {},
      },
    },
  };
  const { container, unmount } = render(() => (
    <RenderSchema
      node={(options.surface === 'page' ? spaceSettingsPage : spaceSettingsPanel) as never}
      stores={stores}
      registry={chromeComponentRegistry as never}
    />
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
    const { watched, press } = renderSettings({ narrow: false, openedOn: 'about' });
    expect(watched).toEqual([]);
    press('we-tab', 'Status');
    expect(watched).toEqual([['space-1', 'panel']]);
    press('we-tab', 'People');
    expect(watched).toEqual([]);
  });

  it('starts again when a wider window shows the section Back had left', () => {
    const { watched, setNarrow, press } = renderSettings({ narrow: true, openedOn: 'about' });
    press('we-button', 'Status');
    expect(watched).toEqual([['space-1', 'panel']]);
    press('we-button', 'Back');
    expect(watched).toEqual([]);

    // The tabs are back, on Status: it is on screen again.
    setNarrow(false);
    expect(watched).toEqual([['space-1', 'panel']]);
  });

  it('stops when a narrower window puts the list in front of the section', () => {
    const { watched, setNarrow, press } = renderSettings({ narrow: false, openedOn: 'about' });
    press('we-tab', 'Status');

    // No section was ever opened from the phone's list, so the list is what a phone shows.
    setNarrow(true);
    expect(watched).toEqual([]);
    setNarrow(false);
    expect(watched).toEqual([['space-1', 'panel']]);
  });

  it('names the Settings page as the surface of a watch drawn there', () => {
    const { watched, press } = renderSettings({ narrow: false, openedOn: 'about', surface: 'page' });
    press('we-tab', 'Status');
    expect(watched).toEqual([['space-1', 'page']]);
    press('we-tab', 'People');
    expect(watched).toEqual([]);
  });

  it('stops when the panel goes', () => {
    const { watched, press, unmount } = renderSettings({ narrow: false, openedOn: 'about' });
    press('we-tab', 'Status');
    unmount();
    expect(watched).toEqual([]);
  });
});
