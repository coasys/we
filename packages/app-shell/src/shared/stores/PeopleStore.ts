/**
 * PeopleStore — the people this person knows, and what a space asks of them.
 *
 * Three things, all over `IdentityPort` members the backend answers:
 *
 * - **Credentials.** Meeting a person in person makes a relationship credential that both of them
 *   hold (`credentialOffer`, `credentialPropose`, `credentialReceive`). The store keeps the steps of
 *   that exchange for the screen: showing a code, waiting for the other device, done, or refused.
 *   "People I know" is the list of the credentials held, each checkable (`credentialCheck`).
 * - **Names.** A credential names the other person by identifier only. The name a person gives at
 *   the meeting is kept on this device (`platform.storage`) and nowhere else.
 * - **Admission.** The rule of the space now open (`admissionRule`), what this person holds toward it,
 *   asking to be let in (`requestAdmission`), and, for the members, who was admitted.
 *
 * Nothing here handles a master key or the 12 words. Chrome tier only (`people` in `templateSurface.ts`).
 */
import type { AdmissionRuleView, AdmittedMemberView, CredentialOfferView, CredentialView } from '@we/backend-shared';
import { latest } from '@we/module-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import { type CheckResult, DEFAULT_CONTEXT, type PersonRow, personRows, ruleLine, vouchCount } from '../peopleRows';
import type { PlatformPort } from '../platform/port';
import { qrSvgUrl } from '../qrSvg';
import type { IdentitySession } from './IdentityStore';

/** Where a person is in making a credential. */
export type ExchangeStep =
  /** Nothing started. */
  | 'idle'
  /** This device shows its code and can take the other person's. */
  | 'offer'
  /** This device answered the other person's code and waits for their reply. */
  | 'waiting'
  /** The credential is made. */
  | 'done'
  /** The executor refused a step; `refusal` says why. */
  | 'refused';

/** Where a request to join a space is. */
export type AdmissionState = 'idle' | 'sending' | 'admitted' | 'refused';

/** One line of the members' view of who joined, or asked to. */
export interface AdmissionRequestRow {
  id: string;
  name: string;
  state: 'admitted' | 'refused';
  /** Why, in words. */
  reason: string;
}

const NAMES_KEY = 'we.people.names';
const CODE_LIMIT_BYTES = 128;

function readNames(storage: PlatformPort['storage']): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(NAMES_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export interface PeopleStore {
  /** The backend answers credentials. */
  available: Accessor<boolean>;
  people: Accessor<PersonRow[]>;
  peopleLoaded: Accessor<boolean>;
  error: Accessor<string>;
  refresh: () => Promise<void>;
  /** Checks one credential against both key logs. */
  check: (id: string) => Promise<void>;

  step: Accessor<ExchangeStep>;
  /** The text of this device's offer, for the field a person can copy from. */
  myCode: Accessor<string>;
  /** The QR code of the offer, as an image address. */
  myCodeImage: Accessor<string>;
  /** Unix seconds the offer stops working, or 0. */
  codeExpires: Accessor<number>;
  /** What this device hands the other one after a step. */
  replyCode: Accessor<string>;
  /** What the person typed or pasted from the other device. */
  theirCode: Accessor<string>;
  setTheirCode: (text: string) => void;
  context: Accessor<string>;
  setContext: (context: string) => void;
  theirName: Accessor<string>;
  setTheirName: (name: string) => void;
  /** Who the new credential is with, as the person named them. */
  madeWith: Accessor<string>;
  refusal: Accessor<string>;
  busy: Accessor<boolean>;
  startExchange: () => Promise<void>;
  /** Answers the other device's code, or finishes with its reply: told apart by what was typed. */
  submitCode: () => Promise<void>;
  endExchange: () => void;

  /** The rule of the space now open, or `null` until read. */
  rule: Accessor<AdmissionRuleView | null>;
  ruleText: Accessor<string>;
  /**
   * The space asks for vouches and this person has not gone on since it let them in: the gate stays up
   * through the answer, so the person reads it, until `continueIntoSpace`.
   */
  admissionNeeded: Accessor<boolean>;
  /** Goes on into the space once it let this person in. */
  continueIntoSpace: () => void;
  /** People this person knows in the rule's context. */
  vouchesHeld: Accessor<number>;
  vouchesNeeded: Accessor<number>;
  vouchText: Accessor<string>;
  admissionState: Accessor<AdmissionState>;
  admissionReason: Accessor<string>;
  requestAdmission: () => Promise<void>;
  /** The rule can be changed from this device. */
  canSetRule: Accessor<boolean>;
  setRuleOpen: () => Promise<void>;
  setRuleVouches: (minCount: number, context: string) => Promise<void>;
  /** The members' view: who the space admitted. */
  requests: Accessor<AdmissionRequestRow[]>;
}

export function createPeopleStore({
  reactivity,
  platform,
  sessionStore: session,
  spaceId,
}: {
  reactivity: ReactivityPort;
  platform: Pick<PlatformPort, 'storage'>;
  sessionStore: IdentitySession;
  /** The id of the space now open, or empty. */
  spaceId: Accessor<string>;
}): PeopleStore {
  const { signal, memo, effect, untrack, batch } = reactivity;
  const port = () => session.backendPorts()?.identity ?? null;

  const [credentials, setCredentials] = signal<CredentialView[]>([]);
  const [peopleLoaded, setPeopleLoaded] = signal(false);
  const [error, setError] = signal('');
  const [names, setNames] = signal<Record<string, string>>(readNames(platform.storage));
  const [checks, setChecks] = signal<Record<string, CheckResult>>({});

  const available = memo(() => !!port()?.credentials);
  const people = memo(() => personRows(credentials(), names(), checks()));

  const reads = latest();
  let seen: ReturnType<typeof port> | undefined;

  async function refresh(): Promise<void> {
    const p = port();
    if (!p?.credentials) return;
    const isLatest = reads.begin();
    try {
      const next = await p.credentials();
      if (!isLatest() || port() !== p) return;
      batch(() => {
        setCredentials(next);
        setPeopleLoaded(true);
        setError('');
      });
    } catch (e) {
      if (isLatest()) setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function check(id: string): Promise<void> {
    const p = port();
    if (!p?.credentialCheck) return;
    setChecks({ ...checks(), [id]: { state: 'checking', text: 'Checking…' } });
    let result: CheckResult;
    try {
      const verdict = await p.credentialCheck(id);
      result = verdict.valid
        ? { state: 'valid', text: 'Still valid. Both of you keep the devices that signed it.' }
        : { state: 'invalid', text: verdict.message };
    } catch (e) {
      result = { state: 'invalid', text: e instanceof Error ? e.message : String(e) };
    }
    setChecks({ ...checks(), [id]: result });
  }

  // --- The exchange ---------------------------------------------------------------------------

  const [step, setStep] = signal<ExchangeStep>('idle');
  const [offer, setOffer] = signal<CredentialOfferView | null>(null);
  const [replyCode, setReplyCode] = signal('');
  const [theirCode, setTheirCode] = signal('');
  const [context, setContextRaw] = signal<string>(DEFAULT_CONTEXT);
  const [theirName, setTheirName] = signal('');
  const [madeWith, setMadeWith] = signal('');
  const [refusal, setRefusal] = signal('');
  const [busy, setBusy] = signal(false);

  const myCode = memo(() => offer()?.code ?? '');
  const myCodeImage = memo(() => qrSvgUrl(myCode()));
  const codeExpires = memo(() => offer()?.expires ?? 0);

  const refuse = (message: string) =>
    batch(() => {
      setRefusal(message);
      setStep('refused');
    });

  function setContext(next: string) {
    // The executor takes one to 128 bytes; the field holds what fits, so a refusal is never the first sign.
    let kept = next;
    while (new TextEncoder().encode(kept).length > CODE_LIMIT_BYTES) kept = kept.slice(0, -1);
    setContextRaw(kept);
  }

  async function startExchange(): Promise<void> {
    const p = port();
    if (!p?.credentialOffer || busy()) return;
    batch(() => {
      setBusy(true);
      setRefusal('');
      setReplyCode('');
      setTheirCode('');
      setTheirName('');
      setMadeWith('');
    });
    try {
      const made = await p.credentialOffer();
      batch(() => {
        setOffer(made);
        setStep('offer');
      });
    } catch (e) {
      refuse(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(): Promise<void> {
    const p = port();
    const text = theirCode().trim();
    if (!p || !text || busy()) return;
    setBusy(true);
    try {
      if (text.startsWith('{')) {
        const result = await p.credentialPropose?.(text, context().trim() || DEFAULT_CONTEXT);
        if (!result) return;
        if (!result.ok) return refuse(result.message);
        if (!result.made) {
          batch(() => {
            setReplyCode(result.reply);
            setTheirCode('');
            setStep('waiting');
          });
        }
        return;
      }
      const result = await p.credentialReceive?.(text);
      if (!result) return;
      if (!result.ok) return refuse(result.message);
      if (result.made) {
        const name = theirName().trim();
        if (name) {
          const next = { ...names(), [result.credential.other]: name };
          setNames(next);
          try {
            platform.storage.setItem(NAMES_KEY, JSON.stringify(next));
          } catch {
            // The name stays for this run; the row says "Someone you met" next time, which is harmless.
          }
        }
        batch(() => {
          setMadeWith(name || 'this person');
          setReplyCode(result.reply ?? '');
          setTheirCode('');
          setStep('done');
        });
        await refresh();
      }
    } catch (e) {
      refuse(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function endExchange() {
    batch(() => {
      setStep('idle');
      setOffer(null);
      setReplyCode('');
      setTheirCode('');
      setRefusal('');
    });
  }

  // --- Admission ------------------------------------------------------------------------------

  const [rule, setRule] = signal<AdmissionRuleView | null>(null);
  const [admissionState, setAdmissionState] = signal<AdmissionState>('idle');
  const [admissionReason, setAdmissionReason] = signal('');
  const [admitted, setAdmitted] = signal<AdmittedMemberView[]>([]);
  const [gone, setGone] = signal(false);
  const ruleReads = latest();

  async function readSpace(): Promise<void> {
    const p = port();
    const id = spaceId();
    if (!p || !id) return;
    const isLatest = ruleReads.begin();
    try {
      const [nextRule, members] = await Promise.all([
        p.admissionRule?.(id) ?? Promise.resolve(null),
        p.admittedMembers?.(id) ?? Promise.resolve([]),
      ]);
      if (!isLatest() || port() !== p || spaceId() !== id) return;
      batch(() => {
        setRule(nextRule);
        setAdmitted(members);
      });
    } catch {
      // A space that answers nothing about admission has no rule: it is open.
      if (isLatest()) batch(() => (setRule(null), setAdmitted([])));
    }
  }

  const ruleText = memo(() => ruleLine(rule()));
  const count = memo(() => vouchCount(rule(), credentials()));
  const admissionNeeded = memo(() => rule()?.kind === 'vouches' && !gone());
  const continueIntoSpace = () => {
    if (admissionState() === 'admitted') setGone(true);
  };

  async function requestAdmission(): Promise<void> {
    const p = port();
    const id = spaceId();
    if (!p?.requestAdmission || !id || admissionState() === 'sending') return;
    batch(() => {
      setAdmissionState('sending');
      setAdmissionReason('');
    });
    try {
      const outcome = await p.requestAdmission(id);
      batch(() => {
        setAdmissionState(outcome.admitted ? 'admitted' : 'refused');
        setAdmissionReason(outcome.reason);
      });
    } catch (e) {
      batch(() => {
        setAdmissionState('refused');
        setAdmissionReason(e instanceof Error ? e.message : String(e));
      });
    }
  }

  async function changeRule(next: AdmissionRuleView): Promise<void> {
    const p = port();
    const id = spaceId();
    if (!p?.setAdmissionRule || !id) return;
    try {
      if (await p.setAdmissionRule(id, next)) setRule(next);
      else setError('Only the person who made this space can change who may join.');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const requests = memo<AdmissionRequestRow[]>(() =>
    admitted().map((member) => ({
      id: member.did,
      name: names()[member.did]?.trim() || 'A member',
      state: 'admitted' as const,
      reason: 'Members vouched for them.',
    })),
  );

  // Read what the backend holds when it arrives, and again for another one or another space.
  effect(() => {
    const p = port();
    if (p !== seen) {
      seen = p;
      untrack(() => {
        reads.cancel();
        batch(() => {
          setCredentials([]);
          setPeopleLoaded(false);
          setChecks({});
        });
      });
    }
    if (p?.credentials) void refresh();
  });
  effect(() => {
    spaceId();
    untrack(() =>
      batch(() => {
        setRule(null);
        setAdmitted([]);
        setAdmissionState('idle');
        setAdmissionReason('');
        setGone(false);
      }),
    );
    void readSpace();
  });

  return {
    available,
    people,
    peopleLoaded,
    error,
    refresh,
    check,
    step,
    myCode,
    myCodeImage,
    codeExpires,
    replyCode,
    theirCode,
    setTheirCode,
    context,
    setContext,
    theirName,
    setTheirName,
    madeWith,
    refusal,
    busy,
    startExchange,
    submitCode,
    endExchange,
    rule,
    ruleText,
    admissionNeeded,
    continueIntoSpace,
    vouchesHeld: () => count().held,
    vouchesNeeded: () => count().need,
    vouchText: () => count().line,
    admissionState,
    admissionReason,
    requestAdmission,
    canSetRule: memo(() => !!port()?.setAdmissionRule && !!spaceId()),
    setRuleOpen: () => changeRule({ kind: 'open' }),
    setRuleVouches: (minCount, ruleContext) =>
      changeRule({
        kind: 'vouches',
        minCount: Math.max(1, Math.floor(minCount)),
        context: ruleContext.trim() || DEFAULT_CONTEXT,
      }),
    requests,
  };
}
