/**
 * A device key answers the person its key log lists it under; anything else is its own person.
 */
import { describe, expect, it, vi } from 'vitest';

import { createAd4mIdentityPort } from './identityPort';
import { missingExecutorMethods, resetMissingExecutorMethods } from './missingMethods';
import { createAd4mPersonPort, MISS_TTL_MS } from './personPort';

const PERSON = 'did:scid:coasys:1:QmPerson';
const LAPTOP = 'did:key:z6MkLaptop';
const DESKTOP = 'did:key:z6MkDesktop';
const LONER = 'did:key:z6MkLoner';

/** `identity.resolve` as the executor answers it: the person's document for a listed key. */
function resolverFor(listed: Record<string, string>) {
  return vi.fn(async (did: string) =>
    listed[did]
      ? { didDocument: { id: listed[did] }, didResolutionMetadata: { 'coasys:keyValid': true } }
      : { didDocument: null, didResolutionMetadata: { error: 'notFound' } },
  );
}

describe('createAd4mPersonPort', () => {
  it('answers the person both devices of one key log speak for', async () => {
    const resolve = resolverFor({ [LAPTOP]: PERSON, [DESKTOP]: PERSON });
    const persons = createAd4mPersonPort({ identity: { resolve } });

    expect(await persons.personOf(LAPTOP)).toBe(PERSON);
    expect(await persons.personOf(DESKTOP)).toBe(PERSON);
  });

  it('answers a key no log lists as its own person', async () => {
    const persons = createAd4mPersonPort({ identity: { resolve: resolverFor({}) } });
    expect(await persons.personOf(LONER)).toBe(LONER);
  });

  it('answers a revoked device key with its person: revocation is not judged here, and personOf takes no moment', async () => {
    // The executor still lists a revoked key in the log, and resolve answers the person's document.
    const resolve = vi.fn(async () => ({
      didDocument: { id: PERSON },
      didResolutionMetadata: { 'coasys:keyValid': false },
    }));
    const persons = createAd4mPersonPort({ identity: { resolve } });

    expect(persons.personOf.length).toBe(1);
    expect(await persons.personOf(LAPTOP)).toBe(PERSON);
  });

  it('answers a person, and anything that is not a device key, as itself without asking', async () => {
    const resolve = resolverFor({});
    const persons = createAd4mPersonPort({ identity: { resolve } });

    expect(await persons.personOf(PERSON)).toBe(PERSON);
    expect(await persons.personOf('did:test:ann')).toBe('did:test:ann');
    expect(await persons.personOf('')).toBeNull();
    expect(resolve).not.toHaveBeenCalled();
  });

  it('keeps a person it found for the session, and asks once for concurrent callers', async () => {
    const resolve = resolverFor({ [LAPTOP]: PERSON });
    const persons = createAd4mPersonPort({ identity: { resolve } });

    await Promise.all([persons.personOf(LAPTOP), persons.personOf(LAPTOP)]);
    await persons.personOf(LAPTOP);
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it('asks again about an unlisted key once the miss is old: it may be a device linked since', async () => {
    let clock = 1_000;
    const listed: Record<string, string> = {};
    const resolve = resolverFor(listed);
    const persons = createAd4mPersonPort({ identity: { resolve } }, () => clock);

    expect(await persons.personOf(DESKTOP)).toBe(DESKTOP);
    listed[DESKTOP] = PERSON;
    expect(await persons.personOf(DESKTOP)).toBe(DESKTOP);
    expect(resolve).toHaveBeenCalledTimes(1);

    clock += MISS_TTL_MS;
    expect(await persons.personOf(DESKTOP)).toBe(PERSON);
  });

  it('takes every key as its own person on an executor without identity.resolve, and asks no more', async () => {
    resetMissingExecutorMethods();
    const resolve = vi.fn(async () => {
      throw new Error('Unknown type: identity.resolve');
    });
    const persons = createAd4mPersonPort({ identity: { resolve } });

    expect(await persons.personOf(LAPTOP)).toBe(LAPTOP);
    expect(await persons.personOf(DESKTOP)).toBe(DESKTOP);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(missingExecutorMethods().map((m) => m.method)).toContain('identity.resolve');
  });
});

/*
  A backend offering both ports answers this device's own key with the person its status names
  (`PersonPort`'s doc). These cases check the adapter's own mapping of what a client answers: given a
  status and a resolution that agree, the two ports agree. They cannot show that an executor answers
  the two calls consistently; the live conformance run is where an executor is asked.
*/
describe('personOf this device and the identity status', () => {
  const client = (status: { did: string | null }, listed: Record<string, string>) => ({
    identity: {
      resolve: resolverFor(listed),
      status: async () => ({ ...status, deviceKey: 'z6MkDesktop', keyId: status.did ? 'd1' : null }),
      log: async () => ({ did: status.did, events: [] }),
      devices: async () => [],
    },
  });

  it('answers the person the status names', async () => {
    const stub = client({ did: PERSON }, { [DESKTOP]: PERSON });
    const status = await createAd4mIdentityPort(stub).status!();
    expect(await createAd4mPersonPort(stub).personOf(DESKTOP)).toBe(status.did);
  });

  it('answers the key itself where the status names nobody', async () => {
    const stub = client({ did: null }, {});
    expect((await createAd4mIdentityPort(stub).status!()).did).toBeNull();
    expect(await createAd4mPersonPort(stub).personOf(DESKTOP)).toBe(DESKTOP);
  });
});

describe('createAd4mPersonPort.isBot', () => {
  const BOT_KEY = 'did:key:z6MkBot';
  /** The person's document lists the laptop as `d1` and the bot as `d2`, marked. */
  const resolve = vi.fn(async (did: string) => ({
    didDocument: {
      id: PERSON,
      verificationMethod: [
        { id: '#d1', type: 'Multikey' },
        { id: '#d2', type: 'Multikey', 'coasys:bot': { can: ['write'], expires: 0 } },
      ],
    },
    didResolutionMetadata: { 'coasys:keyId': did === BOT_KEY ? 'd2' : 'd1', 'coasys:keyValid': true },
  }));

  it('says a key the person’s log lists with a bot mark is a bot’s, and a device key is not', async () => {
    const persons = createAd4mPersonPort({ identity: { resolve } });
    expect(await persons.isBot(BOT_KEY)).toBe(true);
    expect(await persons.isBot(LAPTOP)).toBe(false);
    expect(await persons.personOf(BOT_KEY)).toBe(PERSON);
  });

  it('says a key no log lists, and anything that is not a device key, is not a bot’s', async () => {
    const persons = createAd4mPersonPort({ identity: { resolve: resolverFor({}) } });
    expect(await persons.isBot(LONER)).toBe(false);
    expect(await persons.isBot(PERSON)).toBe(false);
  });

  it('does not say a key is not a bot’s when the lookup failed: it rejects, and answers once the lookup succeeds', async () => {
    let now = 0;
    const lookup = vi.fn(resolve).mockRejectedValueOnce(new Error('store unreachable'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const persons = createAd4mPersonPort({ identity: { resolve: lookup } }, () => now);

    await expect(persons.isBot(BOT_KEY)).rejects.toThrow(/could not be looked up/);
    // Within the miss window the failure is remembered, not answered as a definite no.
    await expect(persons.isBot(BOT_KEY)).rejects.toThrow(/could not be looked up/);
    expect(lookup).toHaveBeenCalledTimes(1);
    // `personOf` still answers the key itself, as it always has for a key nothing lists.
    expect(await persons.personOf(BOT_KEY)).toBe(BOT_KEY);

    now = MISS_TTL_MS;
    expect(await persons.isBot(BOT_KEY)).toBe(true);
    warn.mockRestore();
  });

  it('answers an executor with no identity RPC as a definite no', async () => {
    const resolveMissing = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('Unknown type: identity.resolve'), { status: 404 }));
    const persons = createAd4mPersonPort({ identity: { resolve: resolveMissing } });
    expect(await persons.isBot(BOT_KEY)).toBe(false);
    resetMissingExecutorMethods();
  });
});
