/**
 * The custody service's guardian screens, drawn as the window's guardian screens.
 *
 * The custody service (`ad4m-custody`) runs the guardian, approval and recovery steps and sends its
 * own screens: `choose-guardians`, `guardians-queued` with a handover for each guardian,
 * `approve-recovery`, `recovery-approved` with the approval to give back, `recovery-asks`,
 * `recovery-waiting` and `guardian-recovered`. The window draws the screens of
 * `guardianTransport.notConnected.ts`. This wrapper maps the one to the other, and the window's
 * inputs back to the service's, so one set of screens serves both and the preview keeps its fixed
 * data. Screens the two share by name (`enter-words`, `enter-ask`, `enter-identity`, …) pass through.
 *
 * The words, the asks and the approvals are typed and shown in the window and go no further than the
 * service. Nothing here keeps them: the maps hold names and the last choice, never a code.
 */
import { qrSvg } from './qr';
import type { GuardianCandidate, Handover, RecoverGuardian, Screen, StepInput } from './screens';
import type { IdentityTransport } from './window';

const DAY_S = 86400;

/** A person of the private record, as the service lists them for the choice. */
interface CustodyPerson {
  did: string;
  context: string;
  madeAtMs: number;
  eligible: boolean;
  daysLeft?: number | null;
}

/** The screens of the service the window does not draw by name. */
type CustodyScreen =
  | {
      screen: 'choose-guardians';
      did: string;
      people: CustodyPerson[];
      changeDelayS: number;
      minDelayS: number;
      maxDelayS: number;
      defaultDelayS: number;
      error: string | null;
    }
  | {
      screen: 'guardians-queued';
      id: string;
      dueAtMs: number;
      guardians: string[];
      threshold: number;
      delayS: number;
      handovers: Array<{ guardian: string; code: string }>;
      card: string | null;
    }
  | { screen: 'approve-recovery'; owner: string; context: string; error: string | null }
  | { screen: 'recovery-approved'; owner: string; code: string; qrSvg: string }
  | {
      screen: 'recovery-asks';
      did: string;
      threshold: number;
      approved: number;
      asks: Array<{ code: string; qrSvg: string; approvedBy?: string | null }>;
      error: string | null;
    }
  | { screen: 'recovery-waiting'; did: string; id: string; dueAtMs: number }
  | { screen: 'guardian-recovered'; did: string; name: string; keyId: string; people: number; guardians: number };

/** What the host's preload answers: the window's screens and the service's guardian screens. */
export interface CustodyTransport {
  deviceNoun?: IdentityTransport['deviceNoun'];
  start(): Promise<Screen | CustodyScreen>;
  step(input: StepInput | CustodyInput): Promise<Screen | CustodyScreen>;
  cancel: IdentityTransport['cancel'];
  finish: IdentityTransport['finish'];
  scan?: IdentityTransport['scan'];
}

/** The inputs the service takes that the window does not name. */
type CustodyInput =
  { kind: 'guardians'; guardians: string[]; threshold: number } | { kind: 'check' } | { kind: 'confirm' };

/** A DID as a person reads it: its last characters, since the front of every DID is alike. */
export function shortDid(did: string): string {
  const tail = did.length > 12 ? did.slice(-8) : did;
  return `…${tail}`;
}

function days(seconds: number): number {
  return Math.max(1, Math.ceil(seconds / DAY_S));
}

function waitWords(daysLeft: number | null | undefined): string {
  if (!daysLeft || daysLeft < 1) return 'They can be a guardian soon.';
  return `They can be a guardian in ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}.`;
}

/** How many of the choice start ticked: the window's default of 2, or fewer where fewer can be chosen. */
export function defaultThreshold(eligible: number): number {
  return Math.max(1, Math.min(2, eligible));
}

/**
 * `raw`'s guardian screens as the window's own. A choice the service refused is drawn again with the
 * people who were ticked still ticked and the same number, so it is corrected rather than retyped.
 */
export function withGuardianScreens(raw: CustodyTransport): IdentityTransport {
  /** The names of the people of the last choice, to name each handover. */
  const names = new Map<string, string>();
  let last: { dids: string[]; threshold: number } | null = null;

  const name = (did: string) => names.get(did) ?? shortDid(did);

  function choose(screen: Extract<CustodyScreen, { screen: 'choose-guardians' }>): Screen {
    const candidates: GuardianCandidate[] = screen.people.map((person) => {
      names.set(person.did, `${shortDid(person.did)} (${person.context})`);
      return {
        did: person.did,
        name: names.get(person.did) as string,
        chosen: Boolean(person.eligible && last?.dids.includes(person.did)),
        eligible: person.eligible,
        reason: person.eligible ? null : waitWords(person.daysLeft),
      };
    });
    return {
      screen: 'guardians-choose',
      candidates,
      threshold: last?.threshold || defaultThreshold(candidates.filter((c) => c.eligible).length),
      delayDays: days(screen.defaultDelayS),
      error: screen.error,
    };
  }

  function asks(screen: Extract<CustodyScreen, { screen: 'recovery-asks' }>): Screen {
    const guardians: RecoverGuardian[] = screen.asks.map((ask, i) => ({
      name: ask.approvedBy ? name(ask.approvedBy) : `Guardian ${i + 1}`,
      approved: Boolean(ask.approvedBy),
      ask: { code: ask.code, qrSvg: ask.qrSvg },
    }));
    return { screen: 'recover-waiting', needed: screen.threshold, guardians, entry: { error: screen.error } };
  }

  function map(screen: Screen | CustodyScreen): Screen {
    // The window's own `guardians-queued` has a count; the service's has the guardians themselves.
    if (screen.screen === 'guardians-queued' && 'guardians' in screen) {
      const handovers: Handover[] = screen.handovers.map((h) => ({
        name: name(h.guardian),
        code: h.code,
        qrSvg: qrSvg(h.code),
      }));
      last = null;
      return {
        screen: 'guardians-queued',
        count: screen.guardians.length,
        threshold: screen.threshold,
        delayDays: days(screen.delayS),
        handovers,
        card: screen.card,
      };
    }
    switch (screen.screen) {
      case 'choose-guardians':
        return choose(screen);
      case 'approve-recovery':
        return {
          screen: 'recovery-request',
          owner: shortDid(screen.owner),
          code: null,
          context: screen.context,
          error: screen.error,
        };
      case 'recovery-approved':
        return 'code' in screen
          ? {
              screen: 'recovery-approved',
              owner: shortDid(screen.owner),
              approval: { code: screen.code, qrSvg: screen.qrSvg },
            }
          : screen;
      case 'recovery-asks':
        return asks(screen);
      case 'recovery-waiting':
        return { screen: 'recover-delay', ends: screen.dueAtMs / 1000, oldDeviceCanCancel: true };
      case 'guardian-recovered':
        return {
          screen: 'recovered',
          name: screen.name,
          restored: { credentials: screen.people, guardians: screen.guardians },
        };
      default:
        return screen;
    }
  }

  /** The window's input as the service takes it. */
  function input(step: StepInput): StepInput | CustodyInput {
    switch (step.kind) {
      case 'guardians':
        last = { dids: step.dids, threshold: step.threshold };
        return { kind: 'guardians', guardians: step.dids, threshold: step.threshold };
      case 'approve':
        return { kind: 'confirm' };
      case 'check-recovery':
        return { kind: 'check' };
      default:
        return step;
    }
  }

  return {
    deviceNoun: raw.deviceNoun,
    scan: raw.scan?.bind(raw),
    async start() {
      return map(await raw.start());
    },
    async step(step) {
      return map(await raw.step(input(step)));
    },
    cancel: (drawn) => raw.cancel(drawn),
    finish: (drawn) => raw.finish(drawn),
  };
}
