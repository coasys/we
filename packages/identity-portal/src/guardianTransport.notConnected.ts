/**
 * NOT CONNECTED TO AN IDENTITY CLIENT. The identity window's guardian screens, answered with fixed test data.
 *
 * The guardian, approval and recovery steps are client flows of ad4m (`ad4m-identity-client`). They
 * need the vault, the 12 words and the private record. The custody service sends none of them yet.
 * This transport lets the window draw them and lets a person click through each one. It pairs with
 * `guardianFlows.notConnected.ts` in `@we/backend-ad4m`. Delete both when a host runs those flows.
 *
 * The screens show the real shapes: a person whose credential is too young is not yet a candidate,
 * a recovery asks each guardian with one code (a fresh nonce and the share key), and the record is
 * restored at the end. The code here is made up and opens nothing.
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
  { did: 'did:test:eli', name: 'Eli', chosen: false, eligible: true, reason: null },
  { did: 'did:test:ben', name: 'Ben', chosen: false, eligible: true, reason: null },
  { did: 'did:test:cy', name: 'Cy', chosen: false, eligible: true, reason: null },
  {
    did: 'did:test:dee',
    name: 'Dee',
    chosen: false,
    eligible: false,
    reason: 'You met 2 days ago. They can be a guardian in 5 days.',
  },
];

/** A made-up ask: a nonce and a share key. It opens nothing. */
export const TEST_ASK = 'we-recover:1:test-nonce-4821:test-share-key-0001';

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
export function guardianScreens(
  nowSeconds: number,
  qrSvg: (text: string) => string = () => '',
): Record<string, Screen> {
  const ask = (name: string) => ({
    code: `${TEST_ASK}:${name.toLowerCase()}`,
    qrSvg: qrSvg(`${TEST_ASK}:${name.toLowerCase()}`),
  });
  const guardians = [
    { name: 'Eli', approved: true },
    { name: 'Ben', approved: false, ask: ask('Ben') },
    { name: 'Cy', approved: false, ask: ask('Cy') },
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
    request: { screen: 'recovery-request', owner: 'Ana', code: '482 913', error: null },
    approved: { screen: 'recovery-approved', owner: 'Ana' },
    'recover-start': { screen: 'recover-start', needed: 2, delayDays: DELAY_DAYS, error: null },
    'recover-waiting': { screen: 'recover-waiting', needed: 2, guardians },
    'recover-delay': {
      screen: 'recover-delay',
      ends: nowSeconds + 6 * DAY_S + 23 * 3600,
      oldDeviceCanCancel: true,
    },
    'recover-words': { screen: 'show-words', words: TEST_WORDS },
    recovered: { screen: 'recovered', name: 'My laptop', restored: { credentials: 3, guardians: 3 } },
    cancelled: { screen: 'recover-cancelled', by: 'old-device' },
    // The screens the custody service adds: the handovers, typed codes, and the approval to give back.
    'queued-handovers': {
      screen: 'guardians-queued',
      count: 3,
      threshold: 2,
      delayDays: DELAY_DAYS,
      handovers: ['Eli', 'Ben', 'Cy'].map((name) => ({ name, ...ask(name) })),
      card: `${TEST_ASK}:card`,
    },
    'enter-share': { screen: 'enter-share', error: null },
    'share-kept': { screen: 'share-kept' },
    'enter-ask': { screen: 'enter-ask', error: null },
    'approved-code': { screen: 'recovery-approved', owner: 'Ana', approval: ask('approval') },
    'enter-identity': { screen: 'enter-identity', error: null },
    'recover-waiting-entry': { screen: 'recover-waiting', needed: 2, guardians, entry: { error: null } },
  };
}

/** A transport that walks one flow with fixed answers. `now` is in seconds, for the waiting time. */
export function createNotConnectedGuardianTransport(
  flow: GuardianFlow,
  now: () => number = () => Date.now() / 1000,
  qrSvg: (text: string) => string = () => '',
): IdentityTransport {
  const screens = () => guardianScreens(now(), qrSvg);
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
      case 'guardians': {
        const young = TEST_CANDIDATES.find((c) => !c.eligible && input.dids.includes(c.did));
        if (young) {
          return {
            ...(all.choose as Extract<Screen, { screen: 'guardians-choose' }>),
            error: `${young.name} can't be a guardian yet. ${young.reason}`,
          };
        }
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
      }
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
