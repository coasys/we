/**
 * peopleStore and guardianStore: what they read from the identity port, how the exchange of a
 * credential moves from one step to the next, how a refusal is worded, and that the 12 words never
 * pass through them.
 *
 * Plain store tests, run once under each engine.
 */
import type {
  AdmissionRuleView,
  ApprovalRequestView,
  CredentialStepView,
  CredentialView,
  GuardianPort,
  GuardiansView,
  IdentityPort,
  PendingChangeView,
} from '@we/backend-shared';
import { NO_IDENTITY_CAPABILITIES } from '@we/backend-shared';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { knownAs, meetDate, ruleLine, vouchCount } from '../src/shared/peopleRows';
import { createTestPlatform, type TestPlatform } from '../src/shared/platform/testPlatform';
import { qrSvgUrl } from '../src/shared/qrSvg';
import { createGuardianStore, type GuardianStore } from '../src/shared/stores/GuardianStore';
import type { IdentitySession } from '../src/shared/stores/IdentityStore';
import { createPeopleStore, type PeopleStore } from '../src/shared/stores/PeopleStore';
import { reactivityPorts } from './support/engines';

const flush = () => new Promise((r) => setTimeout(r, 0));
const MARCH = Date.UTC(2026, 2, 3);
const OFFER = JSON.stringify({ did: 'did:test:ana', keyId: 'k1', expires: 1900000000 });

const ben: CredentialView = { id: 'c1', other: 'did:test:ben', context: 'friend', issuedMs: MARCH };
const cy: CredentialView = { id: 'c2', other: 'did:test:cy', context: 'neighbour', issuedMs: MARCH + 86_400_000 };

/** An identity port over test data, counting what it was asked. */
function backend(state: {
  held?: CredentialView[];
  rule?: AdmissionRuleView | null;
  admit?: { admitted: boolean; reason: string };
  propose?: CredentialStepView;
  receive?: CredentialStepView;
  verdict?: { valid: true } | { valid: false; code: string; message: string };
  members?: string[];
  mayChange?: boolean;
  guardians?: GuardiansView | null;
  pending?: PendingChangeView[];
  asked?: ApprovalRequestView[];
  /** The guardian flows take a guardian's code typed in the window (the Electron app). */
  keepShare?: boolean;
}) {
  const calls: string[] = [];
  const guardianPort: GuardianPort = {
    connected: true,
    guardians: async () => state.guardians ?? null,
    pendingChanges: async () => state.pending ?? [],
    openGuardians: async () => (calls.push('openGuardians'), 'done'),
    openApproveRecovery: async (request) => (calls.push(`approve:${request?.id}`), 'done'),
    openRecover: async () => (calls.push('openRecover'), 'cancelled'),
    ...(state.keepShare ? { openKeepShare: async () => (calls.push('openKeepShare'), 'done' as const) } : {}),
    cancelPending: async (id) => {
      calls.push(`cancel:${id}`);
      state.pending = (state.pending ?? []).map((c) => (c.id === id ? { ...c, state: 'cancelled' as const } : c));
    },
    approvalRequests: async () => state.asked ?? [],
  };
  const port: IdentityPort = {
    capabilities: () => NO_IDENTITY_CAPABILITIES,
    unlinkSelf: async () => undefined,
    credentialOffer: async () => (calls.push('offer'), { code: OFFER, expires: 1900000000 }),
    credentialPropose: async (code, context) => (
      calls.push(`propose:${context}`),
      state.propose ?? { ok: true, made: false, reply: `sealed-for:${code.length}` }
    ),
    credentialReceive: async (sealed) => (
      calls.push(`receive:${sealed}`),
      state.receive ?? { ok: true, made: true, credential: ben, reply: 'reply-1' }
    ),
    credentials: async () => state.held ?? [],
    credentialCheck: async (id) => (calls.push(`check:${id}`), state.verdict ?? { valid: true }),
    admissionRule: async () => state.rule ?? null,
    setAdmissionRule: async (_id, rule) => {
      calls.push(`rule:${JSON.stringify(rule)}`);
      return state.mayChange ?? true;
    },
    requestAdmission: async () => (
      calls.push('request'),
      state.admit ?? { admitted: true, reason: 'Members vouched for you.' }
    ),
    admittedMembers: async () => (state.members ?? []).map((did) => ({ did })),
    guardians: guardianPort,
  };
  return { port, calls };
}

describe('rows', () => {
  it('words a date in UTC', () => {
    expect(meetDate(MARCH)).toBe('3 March 2026');
  });
  it('says a rule in a sentence', () => {
    expect(ruleLine(null)).toBe('Anyone with the link can join.');
    expect(ruleLine({ kind: 'vouches', minCount: 2, context: 'friend' })).toBe(
      'Joining needs 2 vouches from members who know the newcomer as a friend.',
    );
    expect(ruleLine({ kind: 'vouches', minCount: 1, context: 'neighbour' })).toBe(
      'Joining needs 1 vouch from a member who knows the newcomer as a neighbour.',
    );
    expect(ruleLine({ kind: 'vouches', minCount: 3, context: 'family' })).toContain('as family.');
  });
  it('says how people know each other with the right article', () => {
    expect(knownAs('friend')).toBe('a friend');
    expect(knownAs('friend', 2)).toBe('friends');
    expect(knownAs('acquaintance')).toBe('an acquaintance');
    expect(knownAs('family', 2)).toBe('family');
  });
  it('says the rule once to the newcomer, with what they hold', () => {
    const rule: AdmissionRuleView = { kind: 'vouches', minCount: 3, context: 'friend' };
    expect(vouchCount(rule, [ben]).line).toBe(
      'Joining needs 3 vouches from members who know you as a friend. You know 1 person as a friend so far.',
    );
    const many = ['a', 'b', 'c'].map((id) => ({ ...ben, id, other: `did:test:${id}` }));
    expect(vouchCount(rule, many).line).toBe(
      'Joining needs 3 vouches from members who know you as a friend. You know 3 people as friends. That may be enough.',
    );
    expect(vouchCount(rule, [ben]).line).not.toMatch(/as friend[. ]/);
  });
  it('counts a person once, in the rule’s context only', () => {
    const rule: AdmissionRuleView = { kind: 'vouches', minCount: 2, context: 'friend' };
    const twice = [ben, { ...ben, id: 'c3' }, cy];
    expect(vouchCount(rule, twice)).toMatchObject({ held: 1, need: 2, enough: false });
    expect(vouchCount(rule, [ben, { ...cy, context: 'friend' }]).enough).toBe(true);
    expect(vouchCount({ kind: 'open' }, []).enough).toBe(true);
  });
  it('draws a QR code for a short text and nothing for none', () => {
    expect(qrSvgUrl(OFFER)).toMatch(/^data:image\/svg\+xml;utf8,/);
    expect(qrSvgUrl('')).toBe('');
  });
});

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  let reactivity: ReactivityPort;
  let platform: TestPlatform;
  const disposers: (() => void)[] = [];
  let spaceId = '';
  let setSpaceId: (id: string) => void;

  function mount(port: IdentityPort | null): { people: PeopleStore; guardians: GuardianStore } {
    const session = { backendPorts: () => (port ? { identity: port } : null) } as unknown as IdentitySession;
    let people!: PeopleStore;
    let guardians!: GuardianStore;
    disposers.push(
      reactivity.root(() => {
        const [id, write] = reactivity.signal(spaceId);
        setSpaceId = write;
        people = createPeopleStore({ reactivity, platform, sessionStore: session, spaceId: id });
        guardians = createGuardianStore({ reactivity, sessionStore: session });
      }),
    );
    return { people, guardians };
  }

  beforeEach(() => {
    reactivity = makePort();
    platform = createTestPlatform();
    spaceId = '';
  });
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  describe('people', () => {
    it('is unavailable on a backend without credentials', async () => {
      const { people } = mount(null);
      await flush();
      expect(people.available()).toBe(false);
      expect(people.people()).toEqual([]);
    });

    it('lists the people held, newest first, with a name only this device gave', async () => {
      platform.storage.setItem('we.people.names', JSON.stringify({ 'did:test:ben': 'Ben' }));
      const { people } = mount(backend({ held: [ben, cy] }).port);
      await flush();
      expect(people.people().map((p) => [p.name, p.context, p.since])).toEqual([
        ['Someone you met', 'Neighbour', 'Met 4 March 2026'],
        ['Ben', 'Friend', 'Met 3 March 2026'],
      ]);
      expect(people.peopleLoaded()).toBe(true);
    });

    it('checks a credential and says the verdict in words', async () => {
      const valid = mount(backend({ held: [ben] }).port);
      await flush();
      await valid.people.check('c1');
      expect(valid.people.people()[0]).toMatchObject({ check: 'valid' });

      const gone = mount(
        backend({
          held: [ben],
          verdict: {
            valid: false,
            code: 'key-revoked',
            message: 'One of you removed the device that signed this. It no longer counts.',
          },
        }).port,
      );
      await flush();
      await gone.people.check('c1');
      expect(gone.people.people()[0]).toMatchObject({
        check: 'invalid',
        checkText: 'One of you removed the device that signed this. It no longer counts.',
      });
    });
  });

  describe('exchange', () => {
    it('shows a code with its QR image, then waits after answering the other code', async () => {
      const { port, calls } = backend({});
      const { people } = mount(port);
      await people.startExchange();
      expect(people.step()).toBe('offer');
      expect(people.myCode()).toBe(OFFER);
      expect(people.myCodeImage()).toMatch(/^data:image\/svg\+xml/);
      expect(people.codeExpires()).toBe(1900000000);

      people.setContext('neighbour');
      people.setTheirCode(OFFER);
      await people.submitCode();
      expect(calls).toContain('propose:neighbour');
      expect(people.step()).toBe('waiting');
      expect(people.replyCode()).toMatch(/^sealed-for:/);
    });

    it('finishes with the other reply, keeps the name it was given, and reads the list again', async () => {
      const state: Parameters<typeof backend>[0] = { held: [] };
      const { port } = backend(state);
      const { people } = mount(port);
      await people.startExchange();
      people.setTheirName('Ben');
      people.setTheirCode('sealed-from-ben');
      state.held = [ben];
      await people.submitCode();
      expect(people.step()).toBe('done');
      expect(people.madeWith()).toBe('Ben');
      expect(people.replyCode()).toBe('reply-1');
      expect(people.people()[0].name).toBe('Ben');
      expect(JSON.parse(platform.storage.getItem('we.people.names') ?? '{}')).toEqual({ 'did:test:ben': 'Ben' });
    });

    it('says a refusal in words and can start again', async () => {
      const message = 'This code has run out. Ask them to show a new one.';
      const { people } = mount(backend({ propose: { ok: false, code: 'vrc-offer-expired', message } }).port);
      await people.startExchange();
      people.setTheirCode(OFFER);
      await people.submitCode();
      expect(people.step()).toBe('refused');
      expect(people.refusal()).toBe(message);
      people.endExchange();
      expect(people.step()).toBe('idle');
      expect(people.refusal()).toBe('');
    });

    it('does nothing for an empty field', async () => {
      const { port, calls } = backend({});
      const { people } = mount(port);
      await people.startExchange();
      await people.submitCode();
      expect(calls).toEqual(['offer']);
    });

    it('keeps a context to what the executor takes', () => {
      const { people } = mount(backend({}).port);
      people.setContext('x'.repeat(200));
      expect(people.context().length).toBe(128);
    });
  });

  describe('admission', () => {
    it('reads the rule of the space open and counts what the person holds', async () => {
      spaceId = 'space-1';
      const { people } = mount(
        backend({ held: [ben], rule: { kind: 'vouches', minCount: 2, context: 'friend' } }).port,
      );
      await flush();
      expect(people.rule()).toEqual({ kind: 'vouches', minCount: 2, context: 'friend' });
      expect(people.admissionNeeded()).toBe(true);
      expect(people.vouchesHeld()).toBe(1);
      expect(people.vouchesNeeded()).toBe(2);
      expect(people.vouchText()).toBe(
        'Joining needs 2 vouches from members who know you as a friend. You know 1 person as a friend so far.',
      );
    });

    it('needs nothing from a space that is open', async () => {
      spaceId = 'space-1';
      const { people } = mount(backend({ rule: { kind: 'open' } }).port);
      await flush();
      expect(people.admissionNeeded()).toBe(false);
      expect(people.ruleText()).toBe('Anyone with the link can join.');
    });

    it('asks to be let in and holds the answer: refused, then admitted', async () => {
      spaceId = 'space-1';
      const state: Parameters<typeof backend>[0] = {
        rule: { kind: 'vouches', minCount: 2, context: 'friend' },
        admit: { admitted: false, reason: '1 of 2 vouches counted. Meet more members to get the rest.' },
      };
      const { people } = mount(backend(state).port);
      await flush();
      await people.requestAdmission();
      expect(people.admissionState()).toBe('refused');
      expect(people.admissionReason()).toContain('1 of 2 vouches counted');
      expect(people.admissionNeeded()).toBe(true);

      state.admit = { admitted: true, reason: 'Members vouched for you.' };
      await people.requestAdmission();
      expect(people.admissionState()).toBe('admitted');
      expect(people.admissionNeeded()).toBe(true);
      people.continueIntoSpace();
      expect(people.admissionNeeded()).toBe(false);
    });

    it('keeps the gate up when Continue comes before an admitted answer', async () => {
      spaceId = 'space-1';
      const { people } = mount(
        backend({
          rule: { kind: 'vouches', minCount: 2, context: 'friend' },
          admit: { admitted: false, reason: 'No.' },
        }).port,
      );
      await flush();
      await people.requestAdmission();
      people.continueIntoSpace();
      expect(people.admissionNeeded()).toBe(true);
    });

    it('forgets an answer when another space opens', async () => {
      spaceId = 'space-1';
      const { people } = mount(backend({ rule: { kind: 'vouches', minCount: 1, context: 'friend' } }).port);
      await flush();
      await people.requestAdmission();
      expect(people.admissionState()).toBe('admitted');
      setSpaceId('space-2');
      await flush();
      expect(people.admissionState()).toBe('idle');
    });

    it('sets the rule for the members, and lists who was admitted', async () => {
      spaceId = 'space-1';
      const { port, calls } = backend({ members: ['did:test:ben'], rule: { kind: 'open' } });
      const { people } = mount(port);
      await flush();
      expect(people.canSetRule()).toBe(true);
      await people.setRuleVouches(2, 'friend');
      expect(calls).toContain('rule:{"kind":"vouches","minCount":2,"context":"friend"}');
      expect(people.rule()).toEqual({ kind: 'vouches', minCount: 2, context: 'friend' });
      await people.setRuleOpen();
      expect(people.rule()).toEqual({ kind: 'open' });
      expect(people.requests()).toEqual([
        { id: 'did:test:ben', name: 'A member', state: 'admitted', reason: 'Members vouched for them.' },
      ]);
    });

    it('says so when the executor refuses a rule change', async () => {
      spaceId = 'space-1';
      const { people } = mount(backend({ mayChange: false, rule: { kind: 'open' } }).port);
      await flush();
      await people.setRuleVouches(2, 'friend');
      expect(people.rule()).toEqual({ kind: 'open' });
      expect(people.error()).toBe('Only the person who made this space can change who may join.');
    });
  });

  describe('guardians', () => {
    const view: GuardiansView = {
      guardians: ['did:test:ana', 'did:test:ben', 'did:test:cy'],
      threshold: 2,
      delayS: 604800,
    };
    const due = Date.UTC(2026, 11, 31);

    it('is empty until guardians are set', async () => {
      const { guardians } = mount(backend({}).port);
      await flush();
      expect(guardians.available()).toBe(true);
      expect(guardians.guardians()).toEqual([]);
      expect(guardians.summary()).toBe('');
    });

    it('words the guardians and the change that waits', async () => {
      const { guardians } = mount(
        backend({
          guardians: view,
          pending: [{ id: 'p1', kind: 'guard', dueAtMs: due, state: 'pending', canCancel: true }],
        }).port,
      );
      await flush();
      expect(guardians.guardians().map((g) => g.name)).toEqual(['Guardian 1', 'Guardian 2', 'Guardian 3']);
      expect(guardians.summary()).toBe('2 of 3 guardians must agree.');
      expect(guardians.pending()).toEqual([
        {
          id: 'p1',
          title: 'New guardians',
          line: 'Takes effect on 31 December 2026 unless you cancel it.',
          canCancel: true,
        },
      ]);
    });

    it('cancels a pending change and reads the list again', async () => {
      const { port, calls } = backend({
        pending: [{ id: 'p1', kind: 'recover', dueAtMs: due, state: 'pending', canCancel: true }],
      });
      const { guardians } = mount(port);
      await flush();
      await guardians.cancel('p1');
      expect(calls).toContain('cancel:p1');
      expect(guardians.pending()).toEqual([]);
    });

    it('opens the identity window for a step and passes on only how it ended', async () => {
      const { port, calls } = backend({ asked: [{ id: 'r1', owner: 'did:test:dana', nonce: 'n-1' }] });
      const { guardians } = mount(port);
      await flush();
      expect(guardians.requests()).toEqual([{ id: 'r1', nonce: 'n-1' }]);
      expect(await guardians.choose()).toBe('done');
      expect(await guardians.approve('r1')).toBe('done');
      expect(await guardians.recover()).toBe('cancelled');
      expect(calls).toEqual(expect.arrayContaining(['openGuardians', 'approve:r1', 'openRecover']));
    });

    it('offers a guardian the code steps only where the host takes a typed code', async () => {
      const without = backend({});
      const off = mount(without.port).guardians;
      await flush();
      expect(off.canGuard()).toBe(false);
      expect(await off.keepShare()).toBe('cancelled');

      const { port, calls } = backend({ keepShare: true });
      const { guardians } = mount(port);
      await flush();
      expect(guardians.canGuard()).toBe(true);
      expect(await guardians.keepShare()).toBe('done');
      // No request waits in an inbox: the guardian types the ask in the window.
      expect(await guardians.approveRecovery()).toBe('done');
      expect(calls).toEqual(expect.arrayContaining(['openKeepShare', 'approve:undefined']));
    });

    it('is unavailable on a backend without guardians', async () => {
      const { port } = backend({});
      const { guardians } = mount({ ...port, guardians: undefined });
      await flush();
      expect(guardians.available()).toBe(false);
      expect(await guardians.choose()).toBe('cancelled');
    });
  });
});
