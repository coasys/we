/**
 * The leave guards a composition holds: whether any held one is active, read when asked, and what
 * the first active one in mount order says.
 */
import { describe, expect, it } from 'vitest';

import { createLeaveGuards } from '../src/shared/leaveGuards';

describe('leave guards', () => {
  it('blocks nothing while no guard is held, or none held is active', () => {
    const guards = createLeaveGuards();
    expect(guards.blocking()).toBe(null);
    guards.hold({ active: () => false, message: 'Unsaved' });
    expect(guards.blocking()).toBe(null);
  });

  it('reads each guard when asked, so a draft typed since it was held counts', () => {
    const guards = createLeaveGuards();
    let typed = '';
    guards.hold({ active: () => typed !== '' });
    expect(guards.blocking()).toBe(null);
    typed = 'half a thought';
    // No message: the prompt words it itself.
    expect(guards.blocking()).toEqual({ message: '' });
  });

  it('answers with the first active guard in the order they were held', () => {
    const guards = createLeaveGuards();
    guards.hold({ active: () => false, message: 'Outer, clean' });
    guards.hold({ active: () => true, message: 'Your note is not saved.' });
    guards.hold({ active: () => true, message: 'Inner' });
    expect(guards.blocking()).toEqual({ message: 'Your note is not saved.' });
  });

  it('lets a guard go when it is released', () => {
    const guards = createLeaveGuards();
    const release = guards.hold({ active: () => true });
    release();
    expect(guards.blocking()).toBe(null);
  });

  it('keeps two compositions apart', () => {
    const one = createLeaveGuards();
    const other = createLeaveGuards();
    one.hold({ active: () => true });
    expect(other.blocking()).toBe(null);
  });
});
