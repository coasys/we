/**
 * What the assistant may do on the person's screen: each action is one the person could press, and
 * does what that press does; a panel or a space that is not there is said rather than guessed at;
 * what begins a call asks first; and every rail button can be pointed at.
 */
import { describe, expect, it, vi } from 'vitest';

import { assistantPointTargets, assistantScreenActions, pointSelector } from '../src/shared/assistant/screenActions';
import type { LauncherRow } from '../src/shared/stores/space/types';

const launchers: LauncherRow[] = [
  { id: 'notes:panel', icon: 'note', label: 'Notes', active: false, busy: false, concealed: false },
  {
    id: 'call',
    icon: 'phone',
    label: 'Start call',
    active: false,
    busy: false,
    concealed: false,
    starts: 'a call in this space, with your microphone on',
  },
];

function setUp(opts: { available?: boolean; editing?: boolean } = {}) {
  let visual = false;
  const deps = {
    shellStore: { openSpaceSettings: vi.fn(), openView: vi.fn(), openCreateSpace: vi.fn(), openJoinSpace: vi.fn() },
    editorStore: { enterThemeEditing: vi.fn() },
    spaceStore: {
      moduleLaunchers: vi.fn(() => launchers),
      launchModule: vi.fn(),
      spaces: () => [
        { id: 'd1', spaceId: 's1', recordId: 'r1', name: 'Book Club', kind: 'shared' },
        { id: 'd2', spaceId: 's2', recordId: 'r2', name: 'Garden', kind: 'shared' },
      ],
      currentSpace: () => ({ id: 'r1' }),
      navigateToSpace: vi.fn(() => Promise.resolve()),
    },
    layout: {
      available: () => opts.available ?? true,
      visual: () => visual,
      set: vi.fn((v: boolean) => ((visual = v), true)),
      stop: vi.fn(),
    },
  };
  return { deps, ui: assistantScreenActions(deps as never) };
}

const action = (ui: ReturnType<typeof setUp>['ui'], name: string) => ui.actions.find((a) => a.name === name)!;

describe('the assistant on the person’s screen', () => {
  it('opens the space’s settings at the section asked for, which are the panel’s own', async () => {
    const { deps, ui } = setUp();
    expect(action(ui, 'open_space_settings').arg?.options).toContain('people');
    await ui.invoke('open_space_settings', 'people');
    expect(deps.shellStore.openSpaceSettings).toHaveBeenCalledWith('people');
  });

  it('opens the person’s own settings at the path of the section asked for', async () => {
    const { deps, ui } = setUp();
    await ui.invoke('open_my_settings', 'ai');
    expect(deps.shellStore.openView).toHaveBeenCalledWith('settings', '/ai');
    await ui.invoke('open_my_settings', 'profile');
    expect(deps.shellStore.openView).toHaveBeenLastCalledWith('settings', '/');
  });

  it('opens the marketplace at a tab', async () => {
    const { deps, ui } = setUp();
    await ui.invoke('open_marketplace', 'themes');
    expect(deps.shellStore.openView).toHaveBeenCalledWith('marketplace', '/themes');
  });

  it('presses a rail button the space has, and names the ones it has when asked for another', async () => {
    const { deps, ui } = setUp();
    await ui.invoke('open_panel', 'notes:panel');
    expect(deps.spaceStore.launchModule).toHaveBeenCalledWith('notes:panel');
    await expect(ui.invoke('open_panel', 'nope')).rejects.toThrow('The panels are: notes:panel, call');
  });

  it('asks before pressing the button that starts a call, and says the call is running once pressed', async () => {
    const { ui } = setUp();
    const open = action(ui, 'open_panel');
    expect(open.confirm?.('call')).toBe('Start a call in this space, with your microphone on?');
    expect(open.confirm?.('notes:panel')).toBeUndefined();
    expect(await ui.invoke('open_panel', 'call')).toContain('It is running now');
  });

  it('switches the layout into visual editing and back, and closes the editor', async () => {
    const { deps, ui } = setUp();
    await ui.invoke('edit_layout', undefined);
    expect(deps.layout.set).toHaveBeenLastCalledWith(true);
    await ui.invoke('preview_layout', undefined);
    expect(deps.layout.set).toHaveBeenLastCalledWith(false);
    await ui.invoke('stop_editing', undefined);
    expect(deps.layout.stop).toHaveBeenCalled();
  });

  it('does not open the editor on a layout the space does not keep', async () => {
    const { deps, ui } = setUp({ available: false });
    await expect(ui.invoke('edit_layout', undefined)).rejects.toThrow('not one this space keeps');
    expect(deps.layout.set).not.toHaveBeenCalled();
  });

  it('goes to another space by name after asking, ending the reply; names their spaces for one they lack', async () => {
    const { deps, ui } = setUp();
    expect(action(ui, 'go_to_space').confirm?.('garden')).toBe('Go to Garden? This conversation stays here.');
    const done = await ui.invoke('go_to_space', 'garden');
    expect(deps.spaceStore.navigateToSpace).toHaveBeenCalledWith('s2');
    expect(done).toMatchObject({ ends: expect.stringContaining('Garden') });
    await expect(ui.invoke('go_to_space', 'Chess')).rejects.toThrow('Their spaces: Book Club, Garden');
    expect(await ui.invoke('go_to_space', 'Book Club')).toBe('They are in Book Club already.');
  });

  it('opens the dialogs for a new space and for joining one, filling in nothing but the address given', async () => {
    const { deps, ui } = setUp();
    await ui.invoke('start_new_space', undefined);
    expect(deps.shellStore.openCreateSpace).toHaveBeenCalled();
    await ui.invoke('join_space', 'https://example.org/invite');
    expect(deps.shellStore.openJoinSpace).toHaveBeenCalledWith('https://example.org/invite');
  });
});

describe('what the assistant may point at', () => {
  it('names the chrome it can light up, with no rail to point into', () => {
    const names = assistantPointTargets().map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['assistant_button', 'edit_toggle_button', 'my_settings_button']));
    expect(names.some((name) => name.startsWith('panel:') || name === 'space_settings_button')).toBe(false);
  });

  it('finds a piece of chrome by its key', () => {
    expect(pointSelector('my_settings_button')).toEqual({ selector: '[data-we-key="app-settings"]' });
    expect(pointSelector('panel:call')).toBeUndefined();
  });

  it('offers the panels there are to open, as they are at each reply', () => {
    const { deps, ui } = setUp();
    const panel = () => ui.actions.find((a) => a.name === 'open_panel')?.arg?.options;
    expect(panel()).toEqual(launchers.map((l) => l.id));
    vi.mocked(deps.spaceStore.moduleLaunchers).mockReturnValue([]);
    expect(panel()).toEqual([]);
  });
});
