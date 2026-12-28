/**
 * The social screens of the spike, drawn with the real schema over fake stores, in Coasys Glow:
 * People I know, Add a person, Guardians, the newcomer's gate that asks for vouches, and a space's
 * "Who can join" card.
 *
 * Each scenario keeps its state in a signal the case moves (`window.__social(state)`), so one case
 * photographs every state of a screen. The values are test data. The guardians screens are not
 * connected to the identity client's flows (`guardianFlows.notConnected.ts`): their rows are the fixed
 * test data that file answers with.
 */
import { personRows, ruleLine, vouchCount } from '@shared/peopleRows';
import { qrSvgUrl } from '@shared/qrSvg';
import { guardianRows, guardianSummary, pendingRows } from '@shared/stores/GuardianStore';
import type { SchemaNode } from '@we/schema-shared';
import { createSignal } from 'solid-js';

import { addPersonPage, guardiansPage, peoplePage } from '../../../templates/shell/src/PeopleSettingsPages.ts';
import { spaceGateVouches } from '../../../templates/shell/src/spaceGate/vouches.ts';
import { spaceAdmissionCard } from '../../../templates/shell/src/spaces/SpaceAdmissionCard.ts';
// A cycle, read only when a scenario is made: `BUNDLE_LAB_THEMES` is declared in `scenarios.ts`.
import { BUNDLE_LAB_THEMES, type Scenario } from './scenarios';

const glow = () => BUNDLE_LAB_THEMES.find((t) => t.label === 'coasys-glow')?.theme ?? {};

/** A page under Glow, as the settings area draws one: a surface, with room at its sides. */
const framed = (node: SchemaNode, width: string): SchemaNode => ({
  type: 'Column',
  theme: glow(),
  props: { width: '100%', minHeight: '100vh', bg: 'chrome', ax: 'center', py: '500' },
  children: [
    {
      type: '$surface',
      props: { width: '100%', maxWidth: width, px: '400' },
      children: [node],
    },
  ],
});

/** A state the case sets by name; the stores answer from it. */
function stateful<T extends string>(first: T): [() => T, (state: T) => void] {
  const [state, setState] = createSignal<T>(first);
  (window as unknown as { __social: (s: string) => void }).__social = (s) => setState(() => s as T);
  return [state, setState];
}

/**
 * What a real executor answered, when the case was given it (`realExecutor/realOutcomes.ts`). Each word on
 * a screen that comes from it is read through here; the fallback is the fixed test word.
 */
const REFUSED_FIXTURE = '2 of 3 vouches counted. Meet more members to get the rest.';
/** One outcome the real-executor run recorded (`realExecutor/realOutcomes.ts`). */
interface RealOutcome {
  reason?: string;
  message?: string;
  minCount?: number;
}
const real = (): Record<string, RealOutcome | undefined> =>
  (window as unknown as { __REAL_OUTCOMES__?: Record<string, RealOutcome> }).__REAL_OUTCOMES__ ?? {};
const refusedReason = () => real().refused?.reason ?? REFUSED_FIXTURE;
const admittedReason = () => real().admitted?.reason ?? 'Members vouched for you.';
const neededVouches = () => Number(real().ruleSeenByMember?.minCount ?? 3);

const T0 = Date.UTC(2026, 2, 3);
const DAY = 86_400_000;

const credentials = [
  { id: 'vrc-1', other: 'did:test:eli', context: 'neighbour', issuedMs: T0 + 30 * DAY },
  { id: 'vrc-2', other: 'did:test:ben', context: 'friend', issuedMs: T0 + 10 * DAY },
  { id: 'vrc-3', other: 'did:test:cy', context: 'colleague', issuedMs: T0 },
  { id: 'vrc-4', other: 'did:test:gus', context: 'colleague', issuedMs: T0 - 20 * DAY },
];
const names = { 'did:test:eli': 'Eli', 'did:test:ben': 'Ben', 'did:test:cy': 'Cy', 'did:test:gus': 'Gus' };

type PeopleState = 'empty' | 'list' | 'checked';

const peopleScenario = (): Scenario => {
  const [state] = stateful<PeopleState>('empty');
  const rows = () => {
    if (state() === 'empty') return [];
    if (state() === 'list') return personRows(credentials, names, {});
    return personRows(credentials, names, {
      'vrc-1': { state: 'valid', text: 'This credential checks out.' },
      'vrc-2': { state: 'valid', text: 'This credential checks out.' },
      'vrc-3': { state: 'valid', text: 'This credential checks out.' },
      'vrc-4': { state: 'invalid', text: 'One of you removed the device that signed this. It no longer counts.' },
    });
  };
  return {
    node: framed(peoplePage, '720px'),
    tables: {},
    stores: {
      peopleStore: {
        available: true,
        get people() {
          return rows();
        },
        peopleLoaded: true,
        error: '',
        busy: false,
        check: () => {},
      },
      routeStore: {
        params: {},
        currentPath: '/people',
        segments: ['people'],
        templateSegments: [],
        navigate: () => {},
      },
      sessionStore: { bootState: 'ready', devTools: false, devFeatures: false, isGuest: false },
    },
  };
};

type AddState = 'start' | 'waiting' | 'done' | 'refused' | 'refused-key' | 'refused-own';

const OFFER = JSON.stringify({ did: 'did:test:me', expires: 1_900_000_000, key: 'test-key-0001' });

const addPersonScenario = (): Scenario => {
  const [state] = stateful<AddState>('start');
  const step = () =>
    ({
      start: 'offer',
      waiting: 'waiting',
      done: 'done',
      refused: 'refused',
      'refused-key': 'refused',
      'refused-own': 'refused',
    })[state()];
  return {
    node: framed(addPersonPage, '560px'),
    tables: {},
    stores: {
      peopleStore: {
        available: true,
        get step() {
          return step();
        },
        myCode: OFFER,
        myCodeImage: qrSvgUrl(OFFER),
        get replyCode() {
          return state() === 'waiting' ? 'test-sealed-reply-0001' : '';
        },
        theirCode: '',
        context: 'friend',
        theirName: state() === 'done' ? 'Ben' : '',
        get madeWith() {
          return state() === 'done' ? 'Ben' : '';
        },
        get refusal() {
          if (state() === 'refused-own') {
            return (
              real().refusedOwnCode?.message ?? 'This is your own code. Scan the code on the other person’s device.'
            );
          }
          return state() === 'refused-key'
            ? 'Their device was removed from their identity. Ask them to use another device.'
            : 'This code has run out. Ask them to show a new one.';
        },
        error: '',
        busy: false,
        codeExpires: 1_900_000_000,
        setTheirCode: () => {},
        setContext: () => {},
        setTheirName: () => {},
        startExchange: () => {},
        submitCode: () => {},
        endExchange: () => {},
      },
      routeStore: {
        params: {},
        currentPath: '/people/add',
        segments: ['people', 'add'],
        templateSegments: [],
        navigate: () => {},
      },
      sessionStore: { bootState: 'ready', devTools: false, devFeatures: false, isGuest: false },
    },
  };
};

type GateState = 'asking' | 'refused' | 'sending' | 'admitted';

const gateScenario = (): Scenario => {
  const [state] = stateful<GateState>('asking');
  const rule = () => ({ kind: 'vouches' as const, minCount: neededVouches(), context: 'friend' });
  return {
    node: {
      type: 'Column',
      theme: glow(),
      props: { width: '100%', height: '100vh', bg: 'chrome' },
      children: [spaceGateVouches],
    },
    tables: {},
    registry: 'chrome',
    stores: {
      peopleStore: {
        get admissionState() {
          return state() === 'asking' ? 'idle' : state();
        },
        get admissionReason() {
          return state() === 'admitted' ? admittedReason() : refusedReason();
        },
        get ruleText() {
          return ruleLine(rule());
        },
        get vouchText() {
          const known = Array.from({ length: neededVouches() - 1 }, (_, i) => ({
            id: `vrc-g${i}`,
            other: `did:test:friend-${i}`,
            context: 'friend',
            issuedMs: T0,
          }));
          return vouchCount(rule(), known).line;
        },
        requestAdmission: () => {},
        continueIntoSpace: () => {},
      },
    },
  };
};

type AdmissionState = 'open' | 'rule' | 'admitted' | 'refused';

const admissionScenario = (): Scenario => {
  const [state] = stateful<AdmissionState>('open');
  return {
    node: framed(spaceAdmissionCard, '440px'),
    tables: {},
    stores: {
      peopleStore: {
        available: true,
        canSetRule: true,
        error: '',
        get rule() {
          return state() === 'open'
            ? { kind: 'open' }
            : { kind: 'vouches', minCount: neededVouches(), context: 'friend' };
        },
        get ruleText() {
          return state() === 'open'
            ? ruleLine({ kind: 'open' })
            : ruleLine({ kind: 'vouches', minCount: neededVouches(), context: 'friend' });
        },
        get requests() {
          if (state() === 'admitted')
            return [{ id: 'r1', name: 'Ana', state: 'admitted', reason: 'Members vouched for them.' }];
          if (state() === 'refused') {
            return [
              { id: 'r1', name: 'Ana', state: 'admitted', reason: 'Members vouched for them.' },
              // The pinned backend lists admitted members only: this refused row is a fixture, worded for members.
              { id: 'r2', name: 'Dee', state: 'refused', reason: '2 of 3 vouches counted.' },
            ];
          }
          return [];
        },
        setRuleOpen: () => {},
        setRuleVouches: () => {},
      },
    },
  };
};

type GuardianState = 'empty' | 'set' | 'pending' | 'request';

const guardiansScenario = (): Scenario => {
  const [state] = stateful<GuardianState>('empty');
  const view = () =>
    state() === 'empty'
      ? null
      : { guardians: ['did:test:eli', 'did:test:ben', 'did:test:cy'], threshold: 2, delayS: 604_800 };
  return {
    node: framed(guardiansPage, '720px'),
    tables: {},
    stores: {
      guardianStore: {
        available: true,
        loaded: true,
        error: '',
        busy: false,
        get guardians() {
          return guardianRows(view());
        },
        get summary() {
          return guardianSummary(view());
        },
        get pending() {
          return state() === 'pending'
            ? pendingRows([
                {
                  id: 'pending-test-1',
                  kind: 'guard',
                  dueAtMs: Date.UTC(2026, 11, 31),
                  state: 'pending',
                  canCancel: true,
                },
              ])
            : [];
        },
        get requests() {
          return state() === 'request' ? [{ id: 'request-test-1', nonce: 'test-nonce-4821' }] : [];
        },
        canGuard: false,
        choose: () => {},
        approve: () => {},
        approveRecovery: () => {},
        keepShare: () => {},
        recover: () => {},
        cancel: () => {},
      },
      routeStore: {
        params: {},
        currentPath: '/guardians',
        segments: ['guardians'],
        templateSegments: [],
        navigate: () => {},
      },
      sessionStore: { bootState: 'ready', devTools: false, devFeatures: false, isGuest: false },
    },
  };
};

export const socialScenarios: Record<string, () => Scenario> = {
  'social:people': peopleScenario,
  'social:add-person': addPersonScenario,
  'social:gate': gateScenario,
  'social:admission': admissionScenario,
  'social:guardians': guardiansScenario,
};
