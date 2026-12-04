/**
 * latestBy: a call under one key is superseded by a newer call under that key, and by nothing done
 * under another — a template choose still reading for the space just left must not stale the one for
 * the space the user arrived in.
 */
import { describe, expect, it } from 'vitest';

import { latestBy } from '../src/shared/latestBy';

describe('a tracker for each key', () => {
  it('lets a newer call under the same key supersede an older one', () => {
    const forSpace = latestBy<string>();
    const older = forSpace('a').begin();
    const newer = forSpace('a').begin();
    expect(older()).toBe(false);
    expect(newer()).toBe(true);
  });

  it('does not let a call under another key supersede a pending one', () => {
    const forSpace = latestBy<string>();
    const pendingForA = forSpace('a').begin();
    const forB = forSpace('b').begin();
    expect(pendingForA()).toBe(true);
    expect(forB()).toBe(true);
  });

  it('cancels one key’s calls and leaves the others current', () => {
    const forSpace = latestBy<string>();
    const forA = forSpace('a').begin();
    const forB = forSpace('b').begin();
    forSpace('a').cancel();
    expect(forA()).toBe(false);
    expect(forB()).toBe(true);
  });
});
