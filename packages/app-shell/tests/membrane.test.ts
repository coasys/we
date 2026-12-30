/**
 * What a person is told when the shared store refuses a write for want of a vouched identity.
 * The executor's error carries `membrane-required` and a reason in its message text.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { joinErrorMessage } from '../src/shared/stores/space/joining';
import { explain, membraneRefusal } from '../src/shared/userMessage';

const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
afterEach(() => errors.mockClear());

const refused = (reason: string) => new Error(`RPC error: membrane-required: ${reason}`);

describe('membraneRefusal', () => {
  it('asks for the email check when the identity is not vouched', () => {
    expect(membraneRefusal(refused('not-vouched'))).toEqual({
      message: 'Verify your email to share this',
      needsEmail: true,
    });
  });

  it('sends a sign-in key to a linked device', () => {
    expect(membraneRefusal(refused('sign-in-key'))).toEqual({
      message: 'Use a linked device to share this',
      needsEmail: false,
    });
  });

  it('says a banned account cannot share', () => {
    expect(membraneRefusal(refused('denied'))).toEqual({
      message: "This account can't share right now",
      needsEmail: false,
    });
  });

  it.each(['missing', 'pass-expired', 'request-expired', ''])('says to try again for reason %j', (reason) => {
    expect(membraneRefusal(refused(reason))).toEqual({ message: "Couldn't share this. Try again.", needsEmail: false });
  });

  it('reads the message of a plain object and of a string', () => {
    expect(membraneRefusal({ message: 'membrane-required not-vouched' })?.needsEmail).toBe(true);
    expect(membraneRefusal('membrane-required denied')?.message).toBe("This account can't share right now");
  });

  it('leaves any other error alone', () => {
    expect(membraneRefusal(new Error('Request timed out'))).toBeNull();
    expect(membraneRefusal(new Error('not-vouched'))).toBeNull();
    expect(membraneRefusal(undefined)).toBeNull();
  });
});

describe('where it is told', () => {
  it('explain answers with the refusal instead of the caller’s fallback', () => {
    expect(explain(refused('not-vouched'), 'Could not publish that app')).toBe('Verify your email to share this');
  });

  it('explain keeps its own words for other errors', () => {
    expect(explain(new Error('gql: boom'), 'Could not publish that app')).toBe('Could not publish that app');
  });

  it('a refused join says why rather than to check the link', () => {
    expect(joinErrorMessage(refused('sign-in-key'))).toBe('Use a linked device to share this');
    expect(joinErrorMessage(new Error('No neighbourhood at that address'))).toMatch(/Check the link/);
  });
});
