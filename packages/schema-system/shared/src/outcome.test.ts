import { describe, expect, it } from 'vitest';

import { REFUSED } from './gesture';
import { done, fromError, isOutcome, pending, refused, toOutcome } from './outcome';

describe('action outcomes', () => {
  it('brands what a host builds, and only that', () => {
    expect(isOutcome(pending('approvals'))).toBe(true);
    expect(isOutcome(refused('not-allowed', 'No.'))).toBe(true);
    // A task record has a status too; it is a value, not an outcome.
    expect(isOutcome({ status: 'pending', why: 'approvals' })).toBe(false);
  });

  it('keeps the brand out of what a template reads', () => {
    expect(Object.keys(refused('declined'))).toEqual(['status', 'why']);
    expect(JSON.parse(JSON.stringify(pending('approvals', { needed: 2 })))).toEqual({
      needed: 2,
      status: 'pending',
      why: 'approvals',
    });
  });

  it('reads an answer as done unless it is a refusal or an outcome', () => {
    expect(toOutcome(42)).toEqual({ status: 'done', value: 42 });
    expect(toOutcome(undefined)).toEqual({ status: 'done' });
    expect(toOutcome({ status: 'pending', why: 'x' })).toEqual({
      status: 'done',
      value: { status: 'pending', why: 'x' },
    });
    expect(toOutcome(REFUSED)).toEqual({ status: 'refused', why: 'declined' });
    const waiting = pending('unconfirmed');
    expect(toOutcome(waiting)).toBe(waiting);
  });

  it('reads a failure as refused, with its code as why where it has one', () => {
    expect(fromError(new Error('boom'))).toEqual({ status: 'refused', why: 'failed', message: 'boom' });
    expect(fromError(Object.assign(new Error('Taken'), { code: 'recordExists' }))).toEqual({
      status: 'refused',
      why: 'recordExists',
      message: 'Taken',
    });
    expect(fromError('plain')).toEqual({ status: 'refused', why: 'failed', message: 'plain' });
    const thrown = refused('no-gesture');
    expect(fromError(thrown)).toBe(thrown);
  });

  it('a detail never overrides status or why', () => {
    expect(pending('approvals', { status: 'done', why: 'x' })).toMatchObject({ status: 'pending', why: 'approvals' });
    expect(done({ a: 1 })).toEqual({ status: 'done', value: { a: 1 } });
  });
});
