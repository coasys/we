/**
 * NOT CONNECTED TO AN EXECUTOR. The identity window's guardian screens, answered with fixed test data.
 *
 * The custody service sends none of the guardian, approval or recovery screens yet, because the
 * executor has no call for them. This transport lets the window draw them and lets a person click
 * through each one. It pairs with `guardianPort.notConnected.ts` in `@we/backend-ad4m`. Delete both
 * when the executor answers these flows.
 *
 * Everything here is made up for the screens: the people, the code, and the 12 words. The words are
 * a plain test list and open nothing. They appear only in this window's own screens, as a real
 * recovery's would: no call from here carries them to the main window.
 */
import type { GuardianCandidate, Screen, StepInput } from './screens';
import type { IdentityTransport } from './window';

/** Which flow the window opens on. */
export type GuardianFlow = 'choose' | 'approve' | 'recover';

export const TEST_CANDIDATES: GuardianCandidate[] = [
  { did: 'did:test:ana', name: 'Ana', chosen: false },
  { did: 'did:test:ben', name: 'Ben', chosen: false },
  { did: 'did:test:cy', name: 'Cy', chosen: false },
  { did: 'did:test:dee', name: 'Dee', chosen: false },
];

export const TEST_WORDS = [
  'amber',
  'basket',
  'candle',
  'delta',
  'ember',
  'fabric',
  'garden',
  'harbor',
  'island',
  'jungle',
  'kettle',
  'lantern',
];

const DELAY_DAYS = 7;
const DAY_S = 86400;

/** Each screen of the three flows, by the name a preview or a test asks for. */
export function guardianScreens(nowSeconds: number): Record<string, Screen> {
  const guardians = [
    { name: 'Ana', approved: true },
    { name: 'Ben', approved: false },
    { name: 'Cy', approved: false },
  ];
  return {
    choose: {
      screen: 'guardians-choose',
      candidates: TEST_CANDIDATES,
      threshold: 2,
      delayDays: DELAY_DAYS,
      error: null,
    },
    'choose-refused': {
      screen: 'guardians-choose',
      candidates: TEST_CANDIDATES.map((c, i) => ({ ...c, chosen: i === 0 })),
      threshold: 2,
      delayDays: DELAY_DAYS,
      error: 'Choose at least 2 people.',
    },
    queued: { screen: 'guardians-queued', count: 3, threshold: 2, delayDays: DELAY_DAYS },
    request: { screen: 'recovery-request', owner: 'Dana', code: '482 913', error: null },
    approved: { screen: 'recovery-approved', owner: 'Dana' },
    'recover-start': { screen: 'recover-start', needed: 2, delayDays: DELAY_DAYS, error: null },
    'recover-waiting': { screen: 'recover-waiting', needed: 2, guardians },
    'recover-delay': {
      screen: 'recover-delay',
      ends: nowSeconds + 6 * DAY_S + 23 * 3600,
      oldDeviceCanCancel: true,
    },
    'recover-words': { screen: 'show-words', words: TEST_WORDS },
    recovered: { screen: 'recovered', name: 'My laptop' },
    cancelled: { screen: 'recover-cancelled', by: 'old-device' },
  };
}

/** A transport that walks one flow with fixed answers. `now` is in seconds, for the waiting time. */
export function createNotConnectedGuardianTransport(
  flow: GuardianFlow,
  now: () => number = () => Date.now() / 1000,
): IdentityTransport {
  const screens = () => guardianScreens(now());
  let phase = 0;
  const first = { choose: 'choose', approve: 'request', recover: 'recover-start' }[flow];

  return {
    deviceNoun: 'computer',
    start() {
      return Promise.resolve(screens()[first]);
    },
    step(input: StepInput): Promise<Screen> {
      return Promise.resolve(answer(input));
    },
    cancel() {
      return Promise.resolve(null);
    },
    finish() {
      return Promise.resolve();
    },
  };

  /** The screen that follows `input`. */
  function answer(input: StepInput): Screen {
    const all = screens();
    switch (input.kind) {
      case 'guardians':
        return input.dids.length < 2 || input.threshold < 1 || input.threshold > input.dids.length
          ? {
              ...(all['choose-refused'] as Extract<Screen, { screen: 'guardians-choose' }>),
              error: 'Choose at least 2 people, and a number they can reach.',
            }
          : {
              screen: 'guardians-queued',
              count: input.dids.length,
              threshold: input.threshold,
              delayDays: DELAY_DAYS,
            };
      case 'approve':
        return all.approved;
      case 'start-recovery':
        phase = 1;
        return all['recover-waiting'];
      case 'check-recovery':
        phase += 1;
        if (phase === 2) return all['recover-delay'];
        return all['recover-words'];
      case 'words-written':
        return all.recovered;
      default:
        return { screen: 'failed', message: 'This step is not part of the guardian screens.' };
    }
  }
}
