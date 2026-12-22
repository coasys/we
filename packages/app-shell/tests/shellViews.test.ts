/**
 * The shell store's views part: which overlay opens at boot, the dialogs more than one control opens,
 * and the space-settings panel scrolling to the record it was opened about once that row is drawn.
 * Under each reactivity port.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createTestPlatform, type TestPlatform } from '../src/shared/platform/testPlatform';
import { reactivityPorts } from './support/engines';
import { buildParts } from './support/shellPorts';

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  let platform: TestPlatform;
  const build = () => {
    const reactivity = makePort();
    const parts = buildParts(reactivity, platform);
    disposers.push(parts.dispose);
    return { ...parts.views, reactivity };
  };
  beforeEach(() => {
    platform = createTestPlatform({ url: '/space/test' });
  });
  afterEach(() => {
    disposers.splice(0).forEach((dispose) => dispose());
    vi.useRealTimers();
  });

  it('opens the landing page at the root, and nothing over an address somebody asked for', () => {
    expect(build().members.activeView()).toBe('');
    platform = createTestPlatform({ url: '/' });
    expect(build().members.activeView()).toBe('about');
  });

  it('wakes nothing for a dialog flag written as it already is', () => {
    const { members, reactivity } = build();
    let runs = 0;
    disposers.push(
      reactivity.root(() =>
        reactivity.effect(() => {
          members.createSpaceOpen();
          runs++;
        }),
      ),
    );
    members.setCreateSpaceOpen(false);
    expect(runs).toBe(1);
    members.setCreateSpaceOpen(true);
    expect(runs).toBe(2);
  });

  it('opens the settings on a record, and scrolls to its row once the row is drawn', () => {
    vi.useFakeTimers();
    const { members } = build();
    members.openSpaceSettings('vocabulary', 'state-1');
    expect(members.spaceSettingsFocus()).toBe('state-1');
    expect(members.spaceSettingsEdge()).toBe('right');

    vi.advanceTimersByTime(250);
    expect(platform.asked.revealed).toEqual([]);
    platform.setDrawnId('vocab-state-1', true);
    vi.advanceTimersByTime(100);
    expect(platform.asked.revealed).toEqual([{ id: 'vocab-state-1', block: 'center' }]);
    vi.advanceTimersByTime(1000);
    expect(platform.asked.revealed).toEqual([{ id: 'vocab-state-1', block: 'center' }]);
  });

  // A page that opens a form and scrolls to it in one handler asks before the form is drawn.
  it('scrolls a template’s target into view once it is drawn, and ignores an id that is not text', () => {
    vi.useFakeTimers();
    const { members } = build();
    members.scrollToId({ type: 'click' } as never);
    members.scrollToId('sign');
    vi.advanceTimersByTime(250);
    expect(platform.asked.revealed).toEqual([]);
    platform.setDrawnId('sign', true);
    vi.advanceTimersByTime(100);
    expect(platform.asked.revealed).toEqual([{ id: 'sign', block: 'start' }]);
  });

  it('forgets the record when the panel is closed', () => {
    const { members } = build();
    members.openSpaceSettings('vocabulary', 'state-1');
    members.closeSpaceSettings();
    expect(members.spaceSettingsOpen()).toBe(false);
    expect(members.spaceSettingsFocus()).toBe('');
    expect(members.spaceSettingsEdge()).toBe(null);
  });

  it('opens a section the panel has, and the top one for anything else', () => {
    const { members } = build();
    members.openSpaceSettings('workflows', 'review');
    expect(members.spaceSettingsTab()).toBe('workflows');
    expect(members.spaceSettingsFocus()).toBe('review');
    members.openSpaceSettings('nowhere');
    expect(members.spaceSettingsTab()).toBe('about');
  });

  it('opens a view there is, and nothing for an id nothing answers to', () => {
    const { members } = build();
    members.openView('somewhere');
    expect(members.activeView()).toBe('');
    members.openView('settings');
    expect(members.activeView()).toBe('settings');
    members.openView('guide--intro');
    expect(members.activeView()).toBe('settings');
    members.provideAppPages((id) => id === 'guide--intro');
    members.openView('guide--intro');
    expect(members.activeView()).toBe('guide--intro');
    members.closeView();
    expect(members.activeView()).toBe('');
  });

  it('picks a hue for the space being made each time the create dialog opens, and keeps it while open', () => {
    const { members } = build();
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    members.openCreateSpace();
    expect(members.createSpaceHue()).toBe(180);

    // Opened again while open, by either way in: the same hue, so the tile does not change colour.
    random.mockReturnValue(0.1);
    members.openCreateSpace('dna');
    members.setCreateSpaceOpen(true);
    expect(members.createSpaceHue()).toBe(180);

    // Closed and opened again: a new one, a whole degree on the wheel.
    members.setCreateSpaceOpen(false);
    random.mockReturnValue(0.9999);
    members.setCreateSpaceOpen(true);
    expect(members.createSpaceHue()).toBe(359);
    random.mockRestore();
  });

  it('opens the join dialog holding the address it was given', () => {
    const { members } = build();
    members.openJoinSpace('neighbourhood://abc');
    expect(members.joinSpaceOpen()).toBe(true);
    expect(members.joinSpaceLink()).toBe('neighbourhood://abc');
    members.setJoinSpaceOpen(false);
    members.openJoinSpace();
    expect(members.joinSpaceLink()).toBe('');
  });
});
