/**
 * The shell store's prompts part: the host's own screen picker, and the one confirmation every
 * destructive action a template names asks for — answered once. Under each reactivity port.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { createTestPlatform } from '../src/shared/platform/testPlatform';
import type { ScreenSource } from '../src/shared/platform/types';
import type { ShellStoreDeps } from '../src/shared/stores/ShellStore';
import { reactivityPorts } from './support/engines';
import { buildParts } from './support/shellPorts';

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    disposers.splice(0).forEach((dispose) => dispose());
  });
  const build = (platform?: Pick<ShellStoreDeps['platform'], 'screenSources'>) => {
    const parts = buildParts(makePort(), { ...createTestPlatform(), ...platform });
    disposers.push(parts.dispose);
    return parts.prompts.members;
  };

  it('asks which screen to share when the host does, and answers it', () => {
    let ask: (sources: ScreenSource[]) => void = () => {};
    const chosen: string[] = [];
    const prompts = build({
      screenSources: {
        onRequest: (listener) => {
          ask = listener;
          return () => {};
        },
        choose: (id) => chosen.push(id),
      },
    });
    ask([{ id: 'screen:1', name: 'Entire screen', thumbnail: '' }]);
    expect(prompts.pendingScreenSources().map((source) => source.id)).toEqual(['screen:1']);
    prompts.chooseScreenSource('screen:1');
    expect(prompts.pendingScreenSources()).toEqual([]);
    expect(chosen).toEqual(['screen:1']);
  });

  it('resolves with the answer, and clears the question', async () => {
    const prompts = build();
    const answer = prompts.requestDestructive('record.delete', ['CollectionBlock', 'c1']);
    expect(prompts.pendingDestructive()).toMatchObject({ path: 'record.delete' });
    prompts.confirmDestructive();
    await expect(answer).resolves.toBe(true);
    expect(prompts.pendingDestructive()).toBe(null);
  });

  it('answers no to a question still open when a second is asked', async () => {
    const prompts = build();
    const first = prompts.requestDestructive('record.delete', ['CollectionBlock', 'c1']);
    const second = prompts.requestDestructive('record.delete', ['CollectionBlock', 'c2']);
    await expect(first).resolves.toBe(false);
    prompts.cancelDestructive();
    await expect(second).resolves.toBe(false);
  });

  it("asks before leaving, with the guard's words, and answers with the person's", async () => {
    const prompts = build();
    const leave = prompts.requestLeave('Your note is not saved.');
    expect(prompts.pendingLeave()).toEqual({ message: 'Your note is not saved.' });
    prompts.confirmLeave();
    await expect(leave).resolves.toBe(true);
    expect(prompts.pendingLeave()).toBe(null);

    const stay = prompts.requestLeave('');
    prompts.cancelLeave();
    await expect(stay).resolves.toBe(false);
    expect(prompts.pendingLeave()).toBe(null);
  });

  it('answers no to a leave still open when a second navigation asks', async () => {
    const prompts = build();
    const first = prompts.requestLeave('');
    const second = prompts.requestLeave('');
    await expect(first).resolves.toBe(false);
    prompts.confirmLeave();
    await expect(second).resolves.toBe(true);
  });
});
