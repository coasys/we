/**
 * What the assistant may do on the person's screen: each action is one the person could press, and
 * a panel that is not there is said rather than guessed at.
 */
import { describe, expect, it, vi } from 'vitest';

import { assistantScreenActions } from '../src/shared/assistant/screenActions';

function setUp() {
  const deps = {
    shellStore: { openSpaceSettings: vi.fn() },
    editorStore: { enterTemplateEditing: vi.fn(() => true), enterThemeEditing: vi.fn() },
    spaceStore: {
      moduleLaunchers: () => [
        { id: 'call', icon: 'phone', label: 'Call', active: false, busy: false, concealed: false },
      ],
      launchModule: vi.fn(),
    },
  };
  return { deps, ui: assistantScreenActions(deps as never) };
}

describe('the assistant on the person’s screen', () => {
  it('opens the settings at the section asked for, which are the panel’s own', async () => {
    const { deps, ui } = setUp();
    const settings = ui.actions.find((a) => a.name === 'open_space_settings');
    expect(settings?.arg?.options).toContain('people');
    await ui.invoke('open_space_settings', 'people');
    expect(deps.shellStore.openSpaceSettings).toHaveBeenCalledWith('people');
  });

  it('opens a panel the space has, and names the ones it has when asked for another', async () => {
    const { deps, ui } = setUp();
    await ui.invoke('open_panel', 'call');
    expect(deps.spaceStore.launchModule).toHaveBeenCalledWith('call');
    await expect(ui.invoke('open_panel', 'nope')).rejects.toThrow('The panels are: call');
  });
});
