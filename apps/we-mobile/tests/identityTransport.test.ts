/**
 * The phone's identity page: the shared window's screens made from the DeviceKey plugin's calls,
 * against a plugin that answers as the Kotlin one does.
 */
import { describe, expect, it, vi } from 'vitest';

import type {
  DeviceKeyPlugin,
  DeviceKeyStatus,
  DeviceRequestView,
  LinkStep,
  PhoneDeviceView,
} from '../../we-web/src/platform/deviceKey';
import deviceKeySource from '../../we-web/src/platform/deviceKey.ts?raw';
import keyHostSource from '../../we-web/src/platform/keyHost.ts?raw';
import mainSource from '../src/identity/main.ts?raw';
import {
  ANSWER_ON_A_COMPUTER,
  backPath,
  NO_HARDWARE_PROTECTION,
  NOT_SECURE,
  ON_A_COMPUTER,
  PAGE_READY_WAIT_MS,
  pageStart,
  type PhoneOutcome,
  phoneTransport,
  revokeTargets,
  ROTATE_AFTER,
  STORE_UNREACHABLE,
} from '../src/identity/transport';
import transportSource from '../src/identity/transport.ts?raw';

type Calls = Array<[string, unknown]>;

/** A refusal as Capacitor rejects one: an Error with the plugin's code. */
function refusal(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

const laptop: PhoneDeviceView = {
  keyId: 'd1',
  fingerprint: 'AbCd 1234',
  name: 'Laptop',
  kind: 'desktop-app',
  addedSeq: 0,
  revokedSeq: null,
  thisDevice: false,
  holdsMaster: 'yes',
  masterIndex: 0,
  mayKeepMaster: true,
  bot: false,
};
const thisPhone: PhoneDeviceView = {
  ...laptop,
  keyId: 'd2',
  fingerprint: 'EfGh 5678',
  name: 'Phone',
  kind: 'phone-app',
  addedSeq: 1,
  thisDevice: true,
};

const emptyStatus: DeviceKeyStatus = { keys: null, identity: null, pending: null, protection: 'none' };

const OPEN_GATE: Record<string, unknown> = { pageReady: { ready: true } };

/**
 * A plugin whose answers the test gives: each method answers from `answers` (a value, a function of
 * the call's options, or a list taken in order), and every call is recorded.
 */
function plugin(answers: Partial<Record<keyof DeviceKeyPlugin, unknown>>, calls: Calls = []): DeviceKeyPlugin {
  const queues = new Map<string, unknown[]>();
  return new Proxy({} as DeviceKeyPlugin, {
    get(_, method: string) {
      return async (options?: unknown) => {
        calls.push([method, options]);
        // The page gate is open unless the test says otherwise.
        let answer = method in answers ? answers[method as keyof DeviceKeyPlugin] : OPEN_GATE[method];
        if (Array.isArray(answer)) {
          if (!queues.has(method)) queues.set(method, [...answer]);
          answer = queues.get(method)!.shift();
        }
        if (answer === undefined) throw new Error(`${method} was not expected`);
        const value = typeof answer === 'function' ? (answer as (o: unknown) => unknown)(options) : answer;
        if (value instanceof Error) throw value;
        return value;
      };
    },
  });
}

function left(): { outcomes: PhoneOutcome[]; leave: (o: PhoneOutcome) => void } {
  const outcomes: PhoneOutcome[] = [];
  return { outcomes, leave: (o) => outcomes.push(o) };
}

describe('before the phone lets the identity page use the device key', () => {
  /** The Kotlin gate: shut until the page's load has committed, finished and drained. */
  function gated(opensAt: number, calls: Calls) {
    let asked = 0;
    const open = () => asked >= opensAt;
    return plugin(
      {
        pageReady: () => {
          asked += 1;
          return { ready: open() };
        },
        takeMaster: () =>
          open()
            ? { taken: { did: 'did:scid:coasys:1:abc', index: 0, note: null } }
            : refusal('NotAllowed', "This page can't use the device key."),
      },
      calls,
    );
  }

  it('waits for the gate before the first call that needs the identity page', async () => {
    const calls: Calls = [];
    const transport = phoneTransport({ kind: 'take-master' }, { plugin: gated(3, calls), leave: left().leave });

    expect(await transport.start()).toMatchObject({ screen: 'master-taken' });
    expect(calls.map(([m]) => m)).toEqual(['pageReady', 'pageReady', 'pageReady', 'takeMaster']);
  });

  it('stops waiting after a while, and shows the phone’s own refusal', async () => {
    vi.useFakeTimers();
    try {
      const calls: Calls = [];
      const transport = phoneTransport(
        { kind: 'take-master' },
        { plugin: gated(Number.POSITIVE_INFINITY, calls), leave: left().leave },
      );
      const screen = transport.start();
      await vi.advanceTimersByTimeAsync(PAGE_READY_WAIT_MS + 1_000);
      expect(await screen).toEqual({ screen: 'failed', message: "This page can't use the device key." });
      expect(calls.filter(([m]) => m === 'takeMaster')).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does nothing more once the person has cancelled', async () => {
    const calls: Calls = [];
    const transport = phoneTransport(
      { kind: 'take-master' },
      { plugin: gated(Number.POSITIVE_INFINITY, calls), leave: left().leave },
    );
    const screen = transport.start();
    await transport.cancel(Promise.resolve());
    expect(await screen).toEqual({ screen: 'failed', message: 'Cancelled.' });
    expect(calls.map(([m]) => m)).not.toContain('takeMaster');
  });
});

describe('joining an identity on the phone', () => {
  it('makes the keys, asks for the offer alone (no host), and waits to be added', async () => {
    const calls: Calls = [];
    const { outcomes, leave } = left();
    const transport = phoneTransport(
      { kind: 'join' },
      {
        plugin: plugin(
          {
            status: emptyStatus,
            create: { sign: 'z6Mk', enc: 'z6LS', didKey: 'did:key:z6Mk', protection: 'tee' },
            join: {
              did: 'did:scid:coasys:1:abc',
              matchCode: 'R7K Q2M',
              progress: { state: 'waiting', detail: 'open' },
            },
            waitJoined: [
              { progress: { state: 'waiting', detail: 'claimed' } },
              { progress: { state: 'joined', did: 'did:scid:coasys:1:abc', scid: 'abc', seq: 1 } },
            ],
            identityStatus: { keyId: 'd2' },
          },
          calls,
        ),
        leave,
        hint: 'Phone',
      },
    );

    expect(await transport.start()).toEqual({ screen: 'enter-offer', error: null });
    expect(calls.map(([m]) => m)).toEqual(['pageReady', 'status', 'create']);

    // An offer with no host joins: hosts are added in Settings > Devices, not here.
    const match = await transport.step({
      kind: 'offer',
      link: 'https://coasys.id/o#coasys:offer:1:x',
    });
    expect(match).toEqual({
      screen: 'device-match',
      code: 'R7K Q2M',
      did: 'did:scid:coasys:1:abc',
      needsAccept: false,
      accepted: false,
      confirmed: false,
    });
    expect(calls.find(([m]) => m === 'join')?.[1]).toEqual({
      link: 'https://coasys.id/o#coasys:offer:1:x',
      hint: 'Phone',
    });

    expect(await transport.step({ kind: 'wait-join' })).toEqual({
      screen: 'joined',
      did: 'did:scid:coasys:1:abc',
      keyId: 'd2',
    });
    await transport.finish(Promise.resolve());
    expect(outcomes).toEqual(['done']);
  });

  it('tells the person when the phone keeps the key without hardware protection', async () => {
    for (const protection of ['software', 'unknown'] as const) {
      const transport = phoneTransport(
        { kind: 'join' },
        {
          plugin: plugin({
            status: emptyStatus,
            create: { sign: 'a', enc: 'b', didKey: 'c', protection },
            join: {
              did: 'did:scid:coasys:1:abc',
              matchCode: 'R7K Q2M',
              progress: { state: 'waiting', detail: 'open' },
            },
          }),
          leave: () => {},
        },
      );
      await transport.start();
      const match = await transport.step({ kind: 'offer', link: 'coasys:offer:1:x' });
      expect(match).toMatchObject({ screen: 'device-match', notice: NO_HARDWARE_PROTECTION });
    }
    // A pending claim on a phone whose key is in software says so too; hardware says nothing.
    const pending = {
      did: 'did:scid:coasys:1:abc',
      offerId: 'o',
      store: 's',
      matchCode: 'R7K Q2M',
    };
    const soft = phoneTransport(
      { kind: 'join' },
      {
        plugin: plugin({
          status: { ...emptyStatus, keys: { sign: 'a', enc: 'b', didKey: 'c' }, pending, protection: 'software' },
        }),
        leave: () => {},
      },
    );
    expect(await soft.start()).toMatchObject({ notice: NO_HARDWARE_PROTECTION });
    const hard = phoneTransport(
      { kind: 'join' },
      {
        plugin: plugin({
          status: { ...emptyStatus, keys: { sign: 'a', enc: 'b', didKey: 'c' }, pending, protection: 'strongbox' },
        }),
        leave: () => {},
      },
    );
    expect(await hard.start()).not.toHaveProperty('notice');
  });

  it('shows a refused offer on the offer screen with the link the person gave still in it', async () => {
    const transport = phoneTransport(
      { kind: 'join' },
      {
        plugin: plugin({
          status: { ...emptyStatus, keys: { sign: 'a', enc: 'b', didKey: 'c' } },
          join: refusal('Invalid', 'that offer has expired'),
        }),
        leave: () => {},
      },
    );
    expect(await transport.start()).toEqual({ screen: 'enter-offer', error: null });
    expect(await transport.step({ kind: 'offer', link: 'coasys:offer:1:x' })).toEqual({
      screen: 'enter-offer',
      error: 'that offer has expired',
      link: 'coasys:offer:1:x',
    });
  });

  it('goes back to the code it showed when a claim is pending, and refuses a phone that joined already', async () => {
    const pending = phoneTransport(
      { kind: 'join' },
      {
        plugin: plugin({
          status: {
            ...emptyStatus,
            keys: { sign: 'a', enc: 'b', didKey: 'c' },
            pending: { did: 'did:scid:coasys:1:abc', offerId: 'o', store: 's', matchCode: 'R7K Q2M' },
          },
        }),
        leave: () => {},
      },
    );
    expect(await pending.start()).toEqual({
      screen: 'device-match',
      code: 'R7K Q2M',
      did: 'did:scid:coasys:1:abc',
      needsAccept: false,
      accepted: false,
      confirmed: false,
    });
    // The window words its screens for a phone: "This phone then joins your identity".
    expect(pending.deviceNoun).toBe('phone');

    const joined = phoneTransport(
      { kind: 'join' },
      {
        plugin: plugin({
          status: { ...emptyStatus, identity: { scid: 'abc', did: 'did:scid:coasys:1:abc', seq: 1 } },
        }),
        leave: () => {},
      },
    );
    expect(await joined.start()).toMatchObject({ screen: 'failed' });
  });

  it('drops the pending claim on Cancel, so the next start asks for an offer again', async () => {
    const calls: Calls = [];
    const { outcomes, leave } = left();
    let pending: unknown = null;
    const answers = {
      status: () => ({ ...emptyStatus, keys: { sign: 'a', enc: 'b', didKey: 'c' }, pending }),
      join: () => {
        pending = { did: 'did:scid:coasys:1:abc', offerId: 'o', store: 's', matchCode: 'R7K Q2M' };
        return { did: 'did:scid:coasys:1:abc', matchCode: 'R7K Q2M', progress: { state: 'waiting', detail: 'open' } };
      },
      cancelJoin: () => {
        pending = null;
        return {};
      },
    };
    const first = phoneTransport({ kind: 'join' }, { plugin: plugin(answers, calls), leave });
    await first.start();
    expect(await first.step({ kind: 'offer', link: 'coasys:offer:1:x' })).toMatchObject({ screen: 'device-match' });
    await first.cancel(Promise.resolve());
    expect(calls.filter(([m]) => m === 'cancelJoin')).toHaveLength(1);
    expect(outcomes).toEqual(['cancelled']);
    // A wait that was running when Cancel came ends as cancelled, not by asking the store again.
    expect(await first.step({ kind: 'wait-join' })).toEqual({ screen: 'failed', message: 'Cancelled.' });

    const second = phoneTransport({ kind: 'join' }, { plugin: plugin(answers, calls), leave });
    expect(await second.start()).toEqual({ screen: 'enter-offer', error: null });
  });

  it('still leaves when the plugin cannot drop the claim', async () => {
    const { outcomes, leave } = left();
    const transport = phoneTransport(
      { kind: 'join' },
      { plugin: plugin({ cancelJoin: refusal('NoKeys', 'no keys') }), leave },
    );
    await transport.cancel(Promise.resolve());
    expect(outcomes).toEqual(['cancelled']);
  });

  it('tells the person when the store cannot be reached, and takes the notice back when it can', async () => {
    const transport = phoneTransport(
      { kind: 'join' },
      {
        plugin: plugin({
          status: { ...emptyStatus, keys: { sign: 'a', enc: 'b', didKey: 'c' } },
          join: {
            did: 'did:scid:coasys:1:abc',
            matchCode: 'R7K Q2M',
            progress: { state: 'waiting', detail: 'unreachable' },
          },
          waitJoined: [
            { progress: { state: 'waiting', detail: 'unreachable' } },
            { progress: { state: 'waiting', detail: 'open' } },
            { progress: { state: 'ended', reason: 'expired' } },
          ],
        }),
        leave: () => {},
      },
    );
    await transport.start();
    const shown = await transport.step({ kind: 'offer', link: 'coasys:offer:1:x' });
    expect(shown).toMatchObject({ screen: 'device-match', code: 'R7K Q2M', notice: STORE_UNREACHABLE });
    expect(STORE_UNREACHABLE).toBe("Can't reach the store. Check your connection, or cancel and scan a new code.");
    // Still unreachable after a wait: the same screen again, so the window waits again.
    expect(await transport.step({ kind: 'wait-join' })).toMatchObject({ code: 'R7K Q2M', notice: STORE_UNREACHABLE });
    // The store answers: the notice goes, and the wait goes on.
    const back = await transport.step({ kind: 'wait-join' });
    expect(back).toMatchObject({ screen: 'device-match', code: 'R7K Q2M' });
    expect(back).not.toHaveProperty('notice');
    expect(await transport.step({ kind: 'wait-join' })).toEqual({ screen: 'failed', message: 'expired' });
  });

  it('shows the notice when the store answers with a server error, and takes it back when it answers normally', async () => {
    const transport = phoneTransport(
      { kind: 'join' },
      {
        plugin: plugin({
          status: { ...emptyStatus, keys: { sign: 'a', enc: 'b', didKey: 'c' } },
          join: {
            did: 'did:scid:coasys:1:abc',
            matchCode: 'R7K Q2M',
            progress: { state: 'waiting', detail: 'http 502' },
          },
          waitJoined: [
            { progress: { state: 'waiting', detail: 'http 503' } },
            { progress: { state: 'waiting', detail: 'claimed' } },
            { progress: { state: 'ended', reason: 'expired' } },
          ],
        }),
        leave: () => {},
      },
    );
    await transport.start();
    expect(await transport.step({ kind: 'offer', link: 'coasys:offer:1:x' })).toMatchObject({
      screen: 'device-match',
      notice: STORE_UNREACHABLE,
    });
    expect(await transport.step({ kind: 'wait-join' })).toMatchObject({ code: 'R7K Q2M', notice: STORE_UNREACHABLE });
    const back = await transport.step({ kind: 'wait-join' });
    expect(back).toMatchObject({ screen: 'device-match', code: 'R7K Q2M' });
    expect(back).not.toHaveProperty('notice');
    expect(await transport.step({ kind: 'wait-join' })).toEqual({ screen: 'failed', message: 'expired' });
  });

  it('says why a claim ended, and leaves as cancelled on Not now', async () => {
    const { outcomes, leave } = left();
    const transport = phoneTransport(
      { kind: 'join' },
      {
        plugin: plugin({
          status: { ...emptyStatus, keys: { sign: 'a', enc: 'b', didKey: 'c' } },
          waitJoined: { progress: { state: 'ended', reason: 'the holder denied it' } },
        }),
        leave,
      },
    );
    expect(await transport.start()).toEqual({ screen: 'enter-offer', error: null });
    expect(await transport.step({ kind: 'wait-join' })).toEqual({ screen: 'failed', message: 'the holder denied it' });
    await transport.cancel(Promise.resolve());
    expect(outcomes).toEqual(['cancelled']);
  });
});

describe('adding a device by the code it shows', () => {
  it('sends the ticket, shows the claim, and adds the device with the name and the master key chosen', async () => {
    const calls: Calls = [];
    const { outcomes, leave } = left();
    const steps: LinkStep[] = [
      { step: 'ticket-sent', expires: 1_900_000_000 },
      { step: 'claimed', code: 'Q2M R7K', hint: 'Desktop', canKeepMaster: true },
      { step: 'linked', keyId: 'd3', seq: 4, masterSent: true, note: null },
    ];
    const transport = phoneTransport(
      { kind: 'scan-device' },
      {
        plugin: plugin({ scanDevice: { link: 'L1' }, linkNext: steps, linkConfirm: {} }, calls),
        leave,
      },
    );
    expect(await transport.start()).toEqual({ screen: 'enter-code', error: null });
    // The camera reads the code inside the plugin, which starts the link: the page gets no text.
    expect(await transport.scan!('coasys:device:1:')).toBe('scanned');
    expect(await transport.step({ kind: 'code', code: 'scanned' })).toEqual({
      screen: 'code-sent',
      expires: 1_900_000_000,
    });
    expect(calls.find(([m]) => m === 'scanDevice')?.[1]).toBeUndefined();
    expect(await transport.step({ kind: 'wait-claim' })).toEqual({
      screen: 'match',
      code: 'Q2M R7K',
      hint: 'Desktop',
      canKeep: true,
      ownName: false,
      bot: false,
    });
    expect(await transport.step({ kind: 'confirm', name: 'Office', keepMaster: true })).toEqual({
      screen: 'linked',
      seq: 4,
      masterSent: true,
      note: null,
      bot: false,
    });
    expect(calls.find(([m]) => m === 'linkConfirm')?.[1]).toEqual({ link: 'L1', name: 'Office', keepMaster: true });
    await transport.finish(Promise.resolve());
    expect(outcomes).toEqual(['done']);
  });

  it('shows a refused code on the code screen, and cancels a link that runs', async () => {
    const calls: Calls = [];
    const refused = phoneTransport(
      { kind: 'scan-device' },
      { plugin: plugin({ scanDevice: refusal('Refused', 'that code is for another store') }), leave: () => {} },
    );
    await refused.start();
    await expect(refused.scan!('coasys:device:1:')).rejects.toThrow('that code is for another store');

    const { outcomes, leave } = left();
    const running = phoneTransport(
      { kind: 'scan-device' },
      {
        plugin: plugin(
          { scanDevice: { link: 'L2' }, linkNext: { step: 'ticket-sent', expires: 1 }, linkCancel: {} },
          calls,
        ),
        leave,
      },
    );
    await running.start();
    await running.scan!('coasys:device:1:');
    await running.step({ kind: 'code', code: 'scanned' });
    await running.cancel(Promise.resolve());
    expect(calls.find(([m]) => m === 'linkCancel')?.[1]).toEqual({ link: 'L2' });
    expect(outcomes).toEqual(['cancelled']);
  });

  it('starts no link from a code the page types or pastes', async () => {
    const calls: Calls = [];
    const transport = phoneTransport(
      { kind: 'scan-device' },
      { plugin: plugin({ scanDevice: { link: 'L9' } }, calls), leave: () => {} },
    );
    await transport.start();
    const refused = await transport.step({ kind: 'code', code: 'coasys:device:1:pasted' });
    expect(refused).toMatchObject({ screen: 'enter-code' });
    expect((refused as { error: string }).error).toContain('camera');
    expect(calls.map(([m]) => m)).not.toContain('scanDevice');
    expect(calls.map(([m]) => m)).not.toContain('linkNext');
  });

  it('ends the link when the phone refuses the match or the master key, so the page cannot retry past it', async () => {
    const calls: Calls = [];
    const transport = phoneTransport(
      { kind: 'scan-device' },
      {
        plugin: plugin(
          {
            scanDevice: { link: 'L3' },
            linkNext: { step: 'claimed', code: 'Q2M R7K', hint: null, canKeepMaster: true },
            linkConfirm: refusal('Mismatch', 'The codes didn’t match, so nothing was added. Start again.'),
          },
          calls,
        ),
        leave: () => {},
      },
    );
    await transport.start();
    await transport.scan!('coasys:device:1:');
    await transport.step({ kind: 'wait-claim' });
    expect(await transport.step({ kind: 'confirm', keepMaster: true })).toEqual({
      screen: 'failed',
      message: 'The codes didn’t match, so nothing was added. Start again.',
    });
    // The link is gone on this side too: a second confirm does not reach the plugin.
    expect(await transport.step({ kind: 'confirm', keepMaster: true })).toMatchObject({ screen: 'failed' });
    expect(calls.filter(([m]) => m === 'linkConfirm')).toHaveLength(1);
  });

  it('reads a QR code through the camera, and treats closing it as no code', async () => {
    const scanning = phoneTransport(
      { kind: 'join' },
      {
        plugin: plugin({
          scanCode: [
            { text: 'coasys:offer:1:x' },
            refusal('Cancelled', 'the scan was cancelled'),
            refusal('CameraDenied', 'Allow camera access to scan, or paste the code.'),
          ],
        }),
        leave: () => {},
      },
    );
    expect(await scanning.scan!('coasys:offer:1:')).toBe('coasys:offer:1:x');
    expect(await scanning.scan!('coasys:offer:1:')).toBeNull();
    await expect(scanning.scan!('coasys:offer:1:')).rejects.toThrow('paste the code');
  });

  it('treats closing the camera on a device code as no code, and starts no link', async () => {
    const scanning = phoneTransport(
      { kind: 'scan-device' },
      { plugin: plugin({ scanDevice: refusal('Cancelled', 'the scan was cancelled') }), leave: () => {} },
    );
    expect(await scanning.scan!('coasys:device:1:')).toBeNull();
    expect(await scanning.step({ kind: 'code', code: 'scanned' })).toMatchObject({ screen: 'enter-code' });
  });
});

describe('the master key on the phone', () => {
  it('takes the master key, or says none waits', async () => {
    const taken = phoneTransport(
      { kind: 'take-master' },
      {
        plugin: plugin({ takeMaster: { taken: { did: 'did:scid:coasys:1:abc', index: 0, note: null } } }),
        leave: () => {},
      },
    );
    expect(await taken.start()).toEqual({ screen: 'master-taken', did: 'did:scid:coasys:1:abc', note: null });

    const { outcomes, leave } = left();
    const none = phoneTransport({ kind: 'take-master' }, { plugin: plugin({ takeMaster: { taken: null } }), leave });
    expect(await none.start()).toMatchObject({ screen: 'failed' });
    await none.finish(Promise.resolve());
    expect(outcomes).toEqual(['failed']);
  });

  it('says the phone needs a biometric, in the plugin’s words', async () => {
    const transport = phoneTransport(
      { kind: 'take-master' },
      {
        plugin: plugin({
          takeMaster: refusal(
            'NoBiometrics',
            'Set up fingerprint or face unlock to keep the master key on this phone.',
          ),
        }),
        leave: () => {},
      },
    );
    expect(await transport.start()).toEqual({
      screen: 'failed',
      message: 'Set up fingerprint or face unlock to keep the master key on this phone.',
    });
  });

  it('asks for the master key and shows the code the holder shows', async () => {
    const transport = phoneTransport(
      { kind: 'ask-master' },
      {
        plugin: plugin({ askForMaster: { requestId: 'r1', keyId: 'd2', fingerprint: 'EfGh 5678', code: 'K2P 9QX' } }),
        leave: () => {},
      },
    );
    expect(await transport.start()).toEqual({
      screen: 'asked',
      keyId: 'd2',
      fingerprint: 'EfGh 5678',
      code: 'K2P 9QX',
    });
  });
});

const sendMaster: DeviceRequestView = {
  id: 'r1',
  kind: 'send-master',
  by: 'd1',
  device: 'Laptop',
  fingerprint: 'AbCd 1234',
  code: 'K2P 9QX',
  targets: [],
  targetKeys: [],
  rotate: false,
  expires: 1_900_000_000,
  problem: null,
};

describe('answering another device', () => {
  it('shows who asks and sends the master key', async () => {
    const calls: Calls = [];
    const transport = phoneTransport(
      { kind: 'answer-request', id: 'r1' },
      {
        plugin: plugin(
          {
            requests: { requests: [sendMaster] },
            devices: { devices: [laptop, thisPhone] },
            answer: { kind: 'send-master', device: 'Laptop', note: null },
          },
          calls,
        ),
        leave: () => {},
      },
    );
    expect(await transport.start()).toEqual({
      screen: 'request',
      id: 'r1',
      kind: 'send-master',
      device: 'Laptop',
      keyId: 'd1',
      fingerprint: 'AbCd 1234',
      code: 'K2P 9QX',
      targets: [],
      passphrase: false,
      error: null,
    });
    expect(await transport.step({ kind: 'answer' })).toEqual({
      screen: 'request-answered',
      kind: 'send-master',
      device: 'Laptop',
      note: null,
    });
    expect(calls.find(([m]) => m === 'answer')?.[1]).toEqual({ id: 'r1' });
  });

  it('lists a revoke request’s keys by id, and sends one that needs the words to a computer', async () => {
    const revokeRequest: DeviceRequestView = {
      ...sendMaster,
      id: 'r2',
      kind: 'confirm-revoke',
      targets: ['Phone'],
      targetKeys: ['d2'],
      rotate: true,
    };
    expect(revokeTargets(revokeRequest, [laptop, thisPhone])).toEqual([
      { keyId: 'd2', fingerprint: 'EfGh 5678', recordName: 'Phone', mayHoldMaster: true },
    ]);
    const transport = phoneTransport(
      { kind: 'answer-request', id: 'r2' },
      {
        plugin: plugin({
          requests: { requests: [revokeRequest] },
          devices: { devices: [laptop, thisPhone] },
          answer: refusal('NeedsWords', 'the 12 words are needed'),
        }),
        leave: () => {},
      },
    );
    await transport.start();
    expect(await transport.step({ kind: 'answer' })).toMatchObject({
      screen: 'request',
      id: 'r2',
      error: ANSWER_ON_A_COMPUTER,
    });
  });

  it('says a request it cannot answer is gone, or why', async () => {
    const gone = phoneTransport(
      { kind: 'answer-request', id: 'r9' },
      { plugin: plugin({ requests: { requests: [sendMaster] }, devices: { devices: [] } }), leave: () => {} },
    );
    expect(await gone.start()).toMatchObject({ screen: 'failed' });
    const problem = phoneTransport(
      { kind: 'answer-request', id: 'r1' },
      {
        plugin: plugin({
          requests: { requests: [{ ...sendMaster, problem: 'its poster is not a device of this identity' }] },
          devices: { devices: [] },
        }),
        leave: () => {},
      },
    );
    expect(await problem.start()).toEqual({ screen: 'failed', message: 'its poster is not a device of this identity' });
  });
});

describe('naming and revoking a device', () => {
  it('renames a device', async () => {
    const calls: Calls = [];
    const transport = phoneTransport(
      { kind: 'rename', keyId: 'd1' },
      { plugin: plugin({ devices: { devices: [laptop, thisPhone] }, rename: {} }, calls), leave: () => {} },
    );
    expect(await transport.start()).toEqual({ screen: 'rename', keyId: 'd1', name: 'Laptop', error: null });
    expect(await transport.step({ kind: 'name', name: 'Old laptop' })).toEqual({
      screen: 'renamed',
      keyId: 'd1',
      name: 'Old laptop',
    });
    expect(calls.find(([m]) => m === 'rename')?.[1]).toEqual({ keyId: 'd1', name: 'Old laptop' });
  });

  it('revokes without rotating the master key, which Settings rotates after, and names the entry', async () => {
    const calls: Calls = [];
    const transport = phoneTransport(
      { kind: 'revoke', keyId: 'd1' },
      {
        plugin: plugin(
          {
            devices: [{ devices: [laptop, thisPhone] }, { devices: [{ ...laptop, revokedSeq: 5 }, thisPhone] }],
            revoke: { note: null },
          },
          calls,
        ),
        leave: () => {},
      },
    );
    expect(await transport.start()).toEqual({
      screen: 'revoke-confirm',
      keyId: 'd1',
      name: 'Laptop',
      mayHoldMaster: true,
      rotate: false,
      passphrase: false,
      error: null,
    });
    const rotate = await transport.step({ kind: 'revoke', rotate: true });
    expect(rotate).toMatchObject({ screen: 'revoke-confirm', keyId: 'd1' });
    expect((rotate as { error: string }).error).toBe(ROTATE_AFTER);
    expect((rotate as { error: string }).error).toContain('Replace master key');
    expect(calls.map(([m]) => m)).not.toContain('revoke');

    expect(await transport.step({ kind: 'revoke', rotate: false })).toEqual({ screen: 'revoked', keyId: 'd1', seq: 5 });
    expect(calls.find(([m]) => m === 'revoke')?.[1]).toEqual({ keyIds: ['d1'] });
  });

  it('does not revoke the phone from itself', async () => {
    const transport = phoneTransport(
      { kind: 'revoke', keyId: 'd2' },
      { plugin: plugin({ devices: { devices: [laptop, thisPhone] } }), leave: () => {} },
    );
    expect(await transport.start()).toMatchObject({ screen: 'failed' });
  });
});

const WORDS = 'abandon ability able about above absent absorb abstract absurd abuse access accident';
const keys = { sign: 'a', enc: 'b', didKey: 'c' };
const MADE = 'did:scid:coasys:1:made';

/** The methods and options called, the secure marks shown as `secure:on` / `secure:off`. */
const trail = (calls: Calls): string[] =>
  calls.map(([m, o]) => (m === 'setSecure' ? `secure:${(o as { on: boolean }).on ? 'on' : 'off'}` : m));

describe('making an identity on the phone', () => {
  it('shows the words, asks two back, names the phone, and shows the identity it made', async () => {
    const calls: Calls = [];
    const { outcomes, leave } = left();
    const transport = phoneTransport(
      { kind: 'create' },
      {
        plugin: plugin(
          {
            status: emptyStatus,
            create: { ...keys, protection: 'tee' },
            setSecure: {},
            startMake: { flow: 'f1', ended: false, screen: { screen: 'show-words', words: WORDS.split(' ') } },
            identityStep: [
              { ended: false, screen: { screen: 'confirm-words', positions: [3, 9], error: null } },
              {
                ended: false,
                screen: { screen: 'confirm-words', positions: [2, 7], error: 'Those are not the words.' },
              },
              { ended: false, screen: { screen: 'name-device' } },
              {
                ended: true,
                screen: { screen: 'identity-ready', did: MADE, keyId: 'd0', note: null },
              },
            ],
          },
          calls,
        ),
        leave,
        hint: 'Pixel',
      },
    );

    expect(await transport.start()).toEqual({ screen: 'show-words', words: WORDS.split(' ') });
    // The window is secure before the plugin makes a word, once the page may use the device key.
    expect(trail(calls)).toEqual(['pageReady', 'status', 'create', 'secure:on', 'startMake']);

    expect(await transport.step({ kind: 'words-written' })).toEqual({
      screen: 'confirm-words',
      positions: [3, 9],
      error: null,
    });
    expect(await transport.step({ kind: 'words', answers: ['about', 'absurd'] })).toEqual({
      screen: 'confirm-words',
      positions: [2, 7],
      error: 'Those are not the words.',
    });
    expect(await transport.step({ kind: 'words', answers: ['ability', 'abstract'] })).toEqual({
      screen: 'name-device',
      name: 'Pixel',
    });
    expect(await transport.step({ kind: 'name-device', name: 'My phone' })).toEqual({
      screen: 'identity-ready',
      did: MADE,
      keyId: 'd0',
      vouched: false,
      note: null,
    });
    expect(calls.filter(([m]) => m === 'identityStep').map(([, o]) => o)).toEqual([
      { flow: 'f1', input: { input: 'words-written' } },
      { flow: 'f1', input: { input: 'confirm-words', first: 'about', second: 'absurd' } },
      { flow: 'f1', input: { input: 'confirm-words', first: 'ability', second: 'abstract' } },
      { flow: 'f1', input: { input: 'name-device', name: 'My phone' } },
    ]);
    // Secure from before the words through every step: a screen is answered before the window draws
    // it, so the words are still in the page when the screen after them is answered.
    expect(trail(calls)).toEqual([
      'pageReady',
      'status',
      'create',
      'secure:on',
      'startMake',
      'identityStep',
      'identityStep',
      'identityStep',
      'identityStep',
    ]);

    await transport.finish(Promise.resolve());
    expect(outcomes).toEqual(['done']);
    // The flow had ended: nothing to cancel. The mark goes only as the page leaves.
    expect(trail(calls)).not.toContain('identityCancel');
    expect(trail(calls).slice(-2)).toEqual(['identityStep', 'secure:off']);
  });

  it('says a make that stopped, and tries the publish again', async () => {
    const calls: Calls = [];
    const transport = phoneTransport(
      { kind: 'create' },
      {
        plugin: plugin(
          {
            status: { ...emptyStatus, keys },
            setSecure: {},
            startMake: { flow: 'f2', ended: false, screen: { screen: 'name-device' } },
            identityStep: [
              {
                ended: false,
                screen: { screen: 'make-stopped', did: MADE, reason: 'The store did not answer.', pending: true },
              },
              { ended: true, screen: { screen: 'identity-ready', did: MADE, keyId: 'd0', note: null } },
            ],
          },
          calls,
        ),
        leave: () => {},
      },
    );
    expect(await transport.start()).toEqual({ screen: 'name-device', name: 'Phone' });
    const stopped = await transport.step({ kind: 'name-device' });
    // No DID on the stop screen: only `identity-ready` shows it.
    expect(stopped).toEqual({ screen: 'make-stopped', reason: 'The store did not answer.', pending: true });
    expect(await transport.step({ kind: 'try-again' })).toMatchObject({ screen: 'identity-ready' });
    expect(calls.filter(([m]) => m === 'identityStep').map(([, o]) => o)).toEqual([
      { flow: 'f2', input: { input: 'name-device' } },
      { flow: 'f2', input: { input: 'try-again' } },
    ]);
  });

  it('shows a restore whose revoke was refused, and retries it from now with no words', async () => {
    const calls: Calls = [];
    const notRevoked = {
      screen: 'rotated-not-revoked' as const,
      index: 1,
      keyIds: ['d1'],
      names: ['Laptop'],
      reason: 'The revoke was not accepted.',
      needsWords: false as const,
    };
    const transport = phoneTransport(
      { kind: 'restore' },
      {
        plugin: plugin(
          {
            status: { ...emptyStatus, keys },
            setSecure: {},
            startRestore: {
              flow: 'r1',
              ended: false,
              screen: { screen: 'restore-devices', did: MADE, devices: [], note: null },
            },
            identityStep: [
              { ended: false, screen: notRevoked },
              {
                ended: true,
                screen: { screen: 'restored', did: MADE, name: 'Pixel', keyId: 'd2', revoked: ['d1'], note: null },
              },
            ],
          },
          calls,
        ),
        leave: () => {},
      },
    );
    await transport.start();
    expect(await transport.step({ kind: 'lock-out', keyIds: ['d1'] })).toEqual(notRevoked);
    // A time the window sends is not carried: the phone revokes from now.
    expect(await transport.step({ kind: 'retry-revoke', since: 5 })).toMatchObject({ screen: 'restored' });
    expect(calls.filter(([m]) => m === 'identityStep').map(([, o]) => o)).toEqual([
      { flow: 'r1', input: { input: 'lock-out', keyIds: ['d1'] } },
      { flow: 'r1', input: { input: 'try-again' } },
    ]);
  });

  it('shows the identity at once when the phone had one made and not published', async () => {
    const transport = phoneTransport(
      { kind: 'create' },
      {
        plugin: plugin({
          status: { ...emptyStatus, keys },
          setSecure: {},
          startMake: {
            flow: 'f3',
            ended: true,
            screen: { screen: 'identity-ready', did: MADE, keyId: 'd0', note: null },
          },
        }),
        leave: () => {},
      },
    );
    expect(await transport.start()).toMatchObject({ screen: 'identity-ready', did: MADE });
  });

  it('says why a make could not start, in the page’s words, and leaves the window as it was', async () => {
    const cases: Array<[string, RegExp]> = [
      ['NoBiometrics', /fingerprint or face unlock/],
      ['WeakProtection', /No identity was created/],
      ['AlreadyJoined', /already linked/],
      ['Unavailable', /Can’t save your identity/],
      ['Rpc', /the plugin’s own words/],
    ];
    for (const [code, text] of cases) {
      const calls: Calls = [];
      const transport = phoneTransport(
        { kind: 'create' },
        {
          plugin: plugin(
            {
              status: { ...emptyStatus, keys },
              setSecure: {},
              startMake: refusal(code, 'the plugin’s own words'),
            },
            calls,
          ),
          leave: () => {},
        },
      );
      const screen = await transport.start();
      expect(screen).toMatchObject({ screen: 'failed' });
      expect((screen as { message: string }).message).toMatch(text);
      expect(trail(calls).filter((m) => m.startsWith('secure'))).toEqual(['secure:on', 'secure:off']);
    }
  });

  it('shows no words when the window cannot be kept out of screenshots', async () => {
    const calls: Calls = [];
    const transport = phoneTransport(
      { kind: 'create' },
      {
        plugin: plugin({ status: { ...emptyStatus, keys }, setSecure: refusal('Unavailable', 'no window') }, calls),
        leave: () => {},
      },
    );
    expect(await transport.start()).toEqual({ screen: 'failed', message: NOT_SECURE });
    expect(trail(calls)).not.toContain('startMake');
  });

  it('ends the flow and clears the secure mark when the person leaves', async () => {
    const calls: Calls = [];
    const { outcomes, leave } = left();
    const transport = phoneTransport(
      { kind: 'create' },
      {
        plugin: plugin(
          {
            status: { ...emptyStatus, keys },
            setSecure: {},
            startMake: { flow: 'f4', ended: false, screen: { screen: 'show-words', words: WORDS.split(' ') } },
            identityCancel: {},
          },
          calls,
        ),
        leave,
      },
    );
    await transport.start();
    expect(await transport.cancel(Promise.resolve())).toBeNull();
    expect(calls.find(([m]) => m === 'identityCancel')?.[1]).toEqual({ flow: 'f4' });
    expect(trail(calls).slice(-2)).toEqual(['identityCancel', 'secure:off']);
    expect(outcomes).toEqual(['cancelled']);
  });

  it('clears the secure mark only as the page leaves, after the flow has ended', async () => {
    for (const leaveBy of ['cancel', 'finish'] as const) {
      const calls: Calls = [];
      const { outcomes, leave } = left();
      const transport = phoneTransport(
        { kind: 'create' },
        {
          plugin: plugin(
            {
              status: { ...emptyStatus, keys },
              setSecure: {},
              startMake: { flow: 'f9', ended: false, screen: { screen: 'show-words', words: WORDS.split(' ') } },
              identityStep: [
                { ended: false, screen: { screen: 'confirm-words', positions: [3, 9], error: null } },
                { ended: false, screen: { screen: 'name-device' } },
                { ended: false, screen: { screen: 'make-stopped', reason: 'No answer.', pending: true } },
              ],
              identityCancel: {},
            },
            calls,
          ),
          leave,
        },
      );
      await transport.start();
      await transport.step({ kind: 'words-written' });
      // The words were on screen when this was answered: the next screens leave the mark on.
      await transport.step({ kind: 'words', answers: ['about', 'absurd'] });
      await transport.step({ kind: 'name-device' });
      expect(trail(calls)).not.toContain('secure:off');

      await (leaveBy === 'cancel' ? transport.cancel(Promise.resolve()) : transport.finish(Promise.resolve()));
      const secure = trail(calls).filter((m) => m.startsWith('secure'));
      expect(secure).toEqual(['secure:on', 'secure:off']);
      expect(trail(calls).slice(-2)).toEqual(['identityCancel', 'secure:off']);
      expect(outcomes).toEqual([leaveBy === 'cancel' ? 'cancelled' : 'done']);
    }
  });

  it('cancels the flow at once, and keeps the window secure until the blank screen is drawn', async () => {
    for (const leaveBy of ['cancel', 'finish'] as const) {
      const calls: Calls = [];
      const { outcomes, leave } = left();
      const transport = phoneTransport(
        { kind: 'create' },
        {
          plugin: plugin(
            {
              status: { ...emptyStatus, keys },
              setSecure: {},
              startMake: { flow: 'f6', ended: false, screen: { screen: 'show-words', words: WORDS.split(' ') } },
              identityCancel: {},
            },
            calls,
          ),
          leave,
        },
      );
      await transport.start();
      let draw: () => void = () => {};
      const drawn = new Promise<void>((resolve) => (draw = resolve));
      const leaving = leaveBy === 'cancel' ? transport.cancel(drawn) : transport.finish(drawn);
      // No frame yet (the app went to the background): the flow is ended, the mark stays.
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(trail(calls)).toContain('identityCancel');
      expect(trail(calls)).not.toContain('secure:off');
      expect(outcomes).toEqual([]);
      draw();
      await leaving;
      expect(trail(calls).slice(-2)).toEqual(['identityCancel', 'secure:off']);
      expect(outcomes).toEqual([leaveBy === 'cancel' ? 'cancelled' : 'done']);
    }
  });

  it('ends the flow and clears the mark when the page goes without Cancel or Done', async () => {
    const calls: Calls = [];
    const { outcomes, leave } = left();
    const transport = phoneTransport(
      { kind: 'create' },
      {
        plugin: plugin(
          {
            status: { ...emptyStatus, keys },
            setSecure: {},
            startMake: { flow: 'f5', ended: false, screen: { screen: 'show-words', words: WORDS.split(' ') } },
            identityCancel: {},
          },
          calls,
        ),
        leave,
      },
    );
    await transport.start();
    await transport.gone();
    expect(calls.find(([m]) => m === 'identityCancel')?.[1]).toEqual({ flow: 'f5' });
    expect(trail(calls).slice(-2)).toEqual(['identityCancel', 'secure:off']);
    // The page is going already: nothing is sent back to WE.
    expect(outcomes).toEqual([]);
    // After Cancel or Done it finds nothing to end.
    await transport.gone();
    expect(trail(calls).filter((m) => m === 'identityCancel' || m === 'secure:off')).toHaveLength(2);
    // The page empties itself before it asks, on `pagehide`.
    expect(mainSource).toMatch(
      /addEventListener\('pagehide', \(\) => \{\n {4}document\.body\.replaceChildren\(\);\n {4}void transport\.gone\(\);/,
    );
  });

  it('keeps the flow open on an input it did not take, and leaves through it', async () => {
    const calls: Calls = [];
    const transport = phoneTransport(
      { kind: 'create' },
      {
        plugin: plugin(
          {
            status: { ...emptyStatus, keys },
            setSecure: {},
            startMake: { flow: 'f7', ended: false, screen: { screen: 'name-device' } },
            identityStep: refusal('WrongInput', 'That does not answer this screen.'),
            identityCancel: {},
          },
          calls,
        ),
        leave: () => {},
      },
    );
    await transport.start();
    expect(await transport.step({ kind: 'try-again' })).toEqual({
      screen: 'failed',
      message: 'That does not answer this screen.',
    });
    // The failed screen's Done leaves the page, and the flow the plugin kept open ends with it.
    await transport.finish(Promise.resolve());
    expect(calls.find(([m]) => m === 'identityCancel')?.[1]).toEqual({ flow: 'f7' });
  });

  it('ends a flow a refusal ended, and sends nothing more to it', async () => {
    const calls: Calls = [];
    const transport = phoneTransport(
      { kind: 'create' },
      {
        plugin: plugin(
          {
            status: { ...emptyStatus, keys },
            setSecure: {},
            startMake: { flow: 'f5', ended: false, screen: { screen: 'name-device' } },
            identityStep: refusal('Rpc', 'the flow is gone'),
          },
          calls,
        ),
        leave: () => {},
      },
    );
    await transport.start();
    expect(await transport.step({ kind: 'name-device' })).toEqual({ screen: 'failed', message: 'the flow is gone' });
    expect(await transport.step({ kind: 'try-again' })).toMatchObject({ screen: 'failed' });
    expect(calls.filter(([m]) => m === 'identityStep')).toHaveLength(1);
    await transport.cancel(Promise.resolve());
    expect(trail(calls)).not.toContain('identityCancel');
  });

  it('keeps none of the words it showed or was given', async () => {
    const calls: Calls = [];
    const transport = phoneTransport(
      { kind: 'restore' },
      {
        plugin: plugin(
          {
            status: { ...emptyStatus, keys },
            setSecure: {},
            startRestore: {
              flow: 'f6',
              ended: false,
              screen: { screen: 'enter-words', purpose: 'restore', error: null, position: null },
            },
            identityStep: { ended: false, screen: { screen: 'show-words', words: WORDS.split(' ') } },
            identityCancel: {},
          },
          calls,
        ),
        leave: () => {},
      },
    );
    await transport.start();
    await transport.step({ kind: 'twelve-words', words: WORDS });
    // Whatever the transport closes over, a fresh look at it finds no word: it keeps screen names.
    expect(JSON.stringify(transport)).not.toContain('abandon');
    expect(transportSource).not.toMatch(/let \w+: Screen \| null/);
    expect(transportSource).not.toMatch(/console\.|localStorage|sessionStorage|navigator\.clipboard|history\./);
  });
});

describe('restoring an identity on the phone', () => {
  it('takes the 12 words, asks which devices to lock out, and restores', async () => {
    const calls: Calls = [];
    const transport = phoneTransport(
      { kind: 'restore' },
      {
        plugin: plugin(
          {
            status: emptyStatus,
            create: { ...keys, protection: 'tee' },
            setSecure: {},
            startRestore: {
              flow: 'r1',
              ended: false,
              screen: { screen: 'enter-words', purpose: 'restore', error: null, position: null },
            },
            identityStep: [
              {
                ended: false,
                screen: { screen: 'enter-words', purpose: 'restore', error: 'Not one of the 2048 words.', position: 4 },
              },
              {
                ended: false,
                screen: {
                  screen: 'restore-devices',
                  did: MADE,
                  devices: [{ keyId: 'd1', name: 'Laptop', kind: 'desktop-app', lockOut: true }],
                  note: null,
                },
              },
              {
                ended: true,
                screen: { screen: 'restored', did: MADE, name: 'Phone', keyId: 'd3', revoked: ['d1'], note: null },
              },
            ],
          },
          calls,
        ),
        leave: () => {},
      },
    );
    expect(await transport.start()).toMatchObject({ screen: 'enter-words', purpose: 'restore' });
    expect(await transport.step({ kind: 'twelve-words', words: WORDS })).toEqual({
      screen: 'enter-words',
      purpose: 'restore',
      error: 'Not one of the 2048 words.',
      position: 4,
    });
    const devices = await transport.step({ kind: 'twelve-words', words: WORDS });
    expect(devices).toMatchObject({ screen: 'restore-devices' });
    expect(await transport.step({ kind: 'lock-out', keyIds: ['d1'], name: 'Phone' })).toMatchObject({
      screen: 'restored',
      revoked: ['d1'],
    });
    expect(calls.filter(([m]) => m === 'identityStep').map(([, o]) => o)).toEqual([
      { flow: 'r1', input: { input: 'twelve-words', words: WORDS } },
      { flow: 'r1', input: { input: 'twelve-words', words: WORDS } },
      { flow: 'r1', input: { input: 'lock-out', keyIds: ['d1'], name: 'Phone' } },
    ]);
    // The window is secure while the words are asked, the failed answer included, and stays so to
    // the end of the flow.
    expect(trail(calls).filter((m) => m !== 'identityStep')).toEqual([
      'pageReady',
      'status',
      'create',
      'secure:on',
      'startRestore',
    ]);
    await transport.finish(Promise.resolve());
    expect(trail(calls).at(-1)).toBe('secure:off');
  });

  it('says a phone of an identity already restores none', async () => {
    const transport = phoneTransport(
      { kind: 'restore' },
      {
        plugin: plugin({
          status: { ...emptyStatus, keys },
          setSecure: {},
          startRestore: refusal('AlreadyJoined', 'joined as did:scid:coasys:1:abc'),
        }),
        leave: () => {},
      },
    );
    const screen = await transport.start();
    expect((screen as { message: string }).message).toMatch(/already linked/);
    expect((screen as { message: string }).message).not.toContain('did:');
  });
});

describe('rotating the master key on the phone', () => {
  it('takes the 12 words and rotates the key, or says it could not keep it and tries again', async () => {
    const calls: Calls = [];
    const transport = phoneTransport(
      { kind: 'rotate-master' },
      {
        plugin: plugin(
          {
            status: { ...emptyStatus, keys, identity: { scid: 'abc', did: MADE, seq: 4 } },
            setSecure: {},
            startRotate: {
              flow: 'm1',
              ended: false,
              screen: { screen: 'enter-words', purpose: 'rotate', error: null, position: null },
            },
            identityStep: [
              {
                ended: false,
                screen: { screen: 'master-not-kept', index: 2, revoked: [], reason: 'Keystore busy.', note: null },
              },
              { ended: true, screen: { screen: 'master-rotated', index: 2, revoked: [], note: null } },
            ],
          },
          calls,
        ),
        leave: () => {},
      },
    );
    expect(await transport.start()).toMatchObject({ screen: 'enter-words', purpose: 'rotate' });
    expect(await transport.step({ kind: 'twelve-words', words: WORDS })).toMatchObject({
      screen: 'master-not-kept',
      index: 2,
    });
    expect(await transport.step({ kind: 'try-again' })).toEqual({
      screen: 'master-rotated',
      index: 2,
      revoked: [],
      note: null,
    });
    expect(trail(calls).filter((m) => m.startsWith('secure'))).toEqual(['secure:on']);
    await transport.finish(Promise.resolve());
    expect(trail(calls).filter((m) => m.startsWith('secure'))).toEqual(['secure:on', 'secure:off']);
  });

  it('says a phone in no identity has no master key to replace', async () => {
    const transport = phoneTransport(
      { kind: 'rotate-master' },
      {
        plugin: plugin({ status: { ...emptyStatus, keys }, setSecure: {}, startRotate: refusal('NoIdentity', 'x') }),
        leave: () => {},
      },
    );
    expect(((await transport.start()) as { message: string }).message).toMatch(/no master key to replace/);
  });
});

describe('what the phone does not run', () => {
  it('sends removing the master key and adding a bot to a computer', async () => {
    for (const kind of ['remove-master', 'add-bot']) {
      const transport = phoneTransport({ kind }, { plugin: plugin({}), leave: () => {} });
      expect(await transport.start()).toEqual({ screen: 'failed', message: ON_A_COMPUTER });
    }
  });
});

describe('the page’s address', () => {
  it('reads the change it was opened on, and nothing else', () => {
    expect(pageStart('?join')).toEqual({ kind: 'join' });
    expect(pageStart(`?change=${encodeURIComponent('{"kind":"take-master"}')}`)).toEqual({ kind: 'take-master' });
    expect(pageStart(`?change=${encodeURIComponent('{"kind":"answer-request","id":"r1"}')}`)).toEqual({
      kind: 'answer-request',
      id: 'r1',
    });
    expect(pageStart(`?change=${encodeURIComponent('{"kind":"revoke"}')}`)).toBeNull();
    expect(pageStart('?change=%7Bnot')).toBeNull();
    expect(pageStart('')).toBeNull();
  });

  it('reads the addresses WE’s phone connector builds (`identityPageUrl` in apps/we-web)', () => {
    // As apps/we-web/src/platform/phoneCustody.test.ts asserts them, built with URLSearchParams.
    expect(pageStart('?join=&back=%2F')).toEqual({ kind: 'join' });
    const params = new URLSearchParams();
    params.set('change', JSON.stringify({ kind: 'revoke', keyId: 'd3' }));
    params.set('back', '/settings/identity?tab=devices');
    expect(pageStart(`?${params}`)).toEqual({ kind: 'revoke', keyId: 'd3' });
    expect(backPath(`?${params}`, 'https://localhost')).toBe('/settings/identity?tab=devices');
  });

  it('goes back only to a path of the app’s own', () => {
    const origin = 'https://localhost';
    expect(backPath('?back=%2Fsettings%2Fidentity', origin)).toBe('/settings/identity');
    expect(backPath('?back=%2Fsettings%2Fidentity%3Ftab%3Ddevices%23top', origin)).toBe(
      '/settings/identity?tab=devices#top',
    );
    expect(backPath('?back=https%3A%2F%2Fevil.example', origin)).toBe('/');
    expect(backPath('?back=%2F%2Fevil.example', origin)).toBe('/');
    expect(backPath('?back=%2F%5Cevil.example', origin)).toBe('/');
    expect(backPath('', origin)).toBe('/');
  });

  it('goes back nowhere a URL parser could make into another origin', () => {
    const origin = 'https://localhost';
    // A tab or newline between the first two slashes: URL parsing removes control characters,
    // which would turn `/\tevil` into `//evil` — a network-path reference off the app.
    expect(backPath(`?back=${encodeURIComponent('/\t/evil.example')}`, origin)).toBe('/');
    expect(backPath(`?back=${encodeURIComponent('/\n/evil.example')}`, origin)).toBe('/');
    expect(backPath('?back=/%09/evil.example', origin)).toBe('/');
    expect(backPath('?back=/%0A/evil.example', origin)).toBe('/');
    // A literal protocol-relative or backslash reference, and the same percent-encoded.
    expect(backPath(`?back=${encodeURIComponent('//evil.example')}`, origin)).toBe('/');
    expect(backPath(`?back=${encodeURIComponent('/\\evil.example')}`, origin)).toBe('/');
    expect(backPath(`?back=${encodeURIComponent('/\\\\evil.example')}`, origin)).toBe('/');
    expect(backPath('?back=%2F%2Fevil.example%2Fpath', origin)).toBe('/');
    expect(backPath('?back=%2f%2fevil.example', origin)).toBe('/');
    // Another scheme entirely, and one merely spelled like the app.
    expect(backPath('?back=javascript%3Aalert(1)', origin)).toBe('/');
    expect(backPath('?back=https%3A%2F%2Flocalhost.evil.example%2Fx', origin)).toBe('/');
    // A same-origin URL or a plain relative path normalizes to its own path — that is allowed.
    expect(backPath(`?back=${encodeURIComponent('https://localhost/settings/identity')}`, origin)).toBe(
      '/settings/identity',
    );
  });

  it('imports only the shared window and the plugin bridge, which import nothing', () => {
    const imports = (source: string) => [...source.matchAll(/(?:from|import) '([^']+)'/g)].map((m) => m[1]);
    expect(imports(mainSource).sort()).toEqual([
      '../../../we-web/src/platform/deviceKey',
      '../../../we-web/src/platform/keyHost',
      './transport',
      '@coasys/identity-portal',
    ]);
    expect(imports(deviceKeySource)).toEqual([]);
    expect(imports(keyHostSource)).toEqual([]);
  });
});
