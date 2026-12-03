/**
 * "Me" across devices: the person this computer speaks for, and every device key that writes as
 * them, so a post from my other computer is mine.
 */
import { evaluateExpression, parseExpression } from '@we/schema-shared';
import { describe, expect, it, vi } from 'vitest';

import { selfAcrossDevices } from '../src/shared/selfAcrossDevices';

const PERSON = 'did:scid:coasys:1:QmTestPerson';
const DESKTOP_KEY = 'z6MkTestDesktop';
const LAPTOP_KEY = 'z6MkTestLaptop';
const DESKTOP = `did:key:${DESKTOP_KEY}`;
const LAPTOP = `did:key:${LAPTOP_KEY}`;

const device = (sign: string, thisDevice: boolean, revokedSeq: number | null = null) => ({
  keyId: sign,
  // The raw key and the author id are the backend's to relate; the shell reads `author` only.
  sign: `raw-${sign}`,
  author: `did:key:${sign}`,
  thisDevice,
  addedSeq: 0,
  unlinkedSeq: null,
  revokedSeq,
});

describe('selfAcrossDevices', () => {
  it('answers the person and every device the log lists, this device first, revoked ones kept', async () => {
    const identity = {
      status: vi.fn(async () => ({ did: PERSON }) as never),
      devices: vi.fn(async () => [
        device(LAPTOP_KEY, false),
        device(DESKTOP_KEY, true),
        device('z6MkTestOld', false, 3),
      ]),
    };
    expect(await selfAcrossDevices(DESKTOP, identity)).toEqual({
      person: PERSON,
      // The person last: a member or a profile, listed one per person, is "me" by the same test.
      dids: [DESKTOP, LAPTOP, 'did:key:z6MkTestOld', PERSON],
      // What the backend said, kept for the identity store, which reads it rather than asking again.
      status: { did: PERSON },
      error: '',
    });
  });

  // Pinned until we#626 decides whether a key acting for the person, rather than a device of theirs,
  // is them: every key the log lists is, whatever kind of key it is.
  it('counts every key the log lists as this person, none left out by kind', async () => {
    const identity = {
      status: async () => ({ did: PERSON }) as never,
      devices: async () => [device(DESKTOP_KEY, true), { ...device('z6MkTestActsForMe', false), bot: true }],
    };
    expect((await selfAcrossDevices(DESKTOP, identity as never)).dids).toEqual([
      DESKTOP,
      'did:key:z6MkTestActsForMe',
      PERSON,
    ]);
  });

  it('is this device alone without a key log, a person, or an answer', async () => {
    const alone = { person: DESKTOP, dids: [DESKTOP] };
    expect(await selfAcrossDevices(DESKTOP, null)).toEqual({ ...alone, status: null, error: '' });
    expect(await selfAcrossDevices(DESKTOP, { status: async () => ({ did: null }) as never })).toEqual({
      ...alone,
      status: { did: null },
      error: '',
    });
    const failing = {
      status: async () => {
        throw new Error('executor gone');
      },
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await selfAcrossDevices(DESKTOP, failing)).toEqual({ ...alone, status: null, error: 'executor gone' });
    warn.mockRestore();
  });

  it('answers what it last knew when the key log cannot be read now', async () => {
    const known = { person: PERSON, dids: [DESKTOP, LAPTOP, PERSON] };
    const failing = {
      status: async () => {
        throw new Error('identity store unavailable');
      },
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failed = { status: null, error: 'identity store unavailable' };
    expect(await selfAcrossDevices(DESKTOP, failing, known)).toEqual({ ...known, ...failed });
    // Another device's answer is not this one's.
    expect(await selfAcrossDevices('did:key:z6MkTestElsewhere', failing, known)).toEqual({
      person: 'did:key:z6MkTestElsewhere',
      dids: ['did:key:z6MkTestElsewhere'],
      ...failed,
    });
    warn.mockRestore();
    // A log that answers "no person" is an answer, not a failure: it is not overridden.
    expect(await selfAcrossDevices(DESKTOP, { status: async () => ({ did: null }) as never }, known)).toEqual({
      person: DESKTOP,
      dids: [DESKTOP],
      status: { did: null },
      error: '',
    });
  });

  it("makes a post from my other computer mine, as a template's ownership check reads it", async () => {
    const identity = {
      status: async () => ({ did: PERSON }) as never,
      devices: async () => [device(DESKTOP_KEY, true), device(LAPTOP_KEY, false)],
    };
    // What the host hands a template as `identity.ownDids`.
    const { dids } = await selfAcrossDevices(DESKTOP, identity);
    const mine = (author: string) => {
      const roots: Record<string, unknown> = { identity: { ownDids: dids }, post: { author } };
      return evaluateExpression(parseExpression('post.author in identity.ownDids'), {
        root: (name) => ({ bound: name in roots, value: roots[name] }),
        call: () => undefined,
      });
    };

    expect(mine(LAPTOP)).toBe(true);
    expect(mine(DESKTOP)).toBe(true);
    expect(mine('did:key:z6MkTestSomeoneElse')).toBe(false);
  });
});
