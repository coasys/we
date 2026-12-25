/**
 * The identity port's relationship members over AD4M: credentials (`identity.vrc*`) and space
 * admission (`neighbourhood.*Admission`).
 *
 * The executor makes a credential: it holds the device key that signs it, checks both key logs, and
 * keeps the offer open for five minutes. It keeps no credential. A credential lives in the identity's
 * private record, which a {@link CredentialRecordPort} reads and writes: `credentialReceive` keeps
 * what the executor made there, `credentials` and `credentialCheck` read from there, and
 * `requestAdmission` hands the newcomer's credentials to the executor, which keeps none to give.
 * Where the record opens the sealed message itself (`CredentialRecordPort.receive`, the Electron
 * app's custody), `credentialReceive` gives it the message and does not call `vrcReceive`: the
 * executor spends a message once.
 * Nothing here touches a master key or the 12 words.
 *
 * ad4m reference: `core/src/identity/IdentityClient.ts`, `core/src/neighbourhood/NeighbourhoodClient.ts`,
 * and `docs-src/identity/space-admission.md`.
 */
import type {
  AdmissionOutcomeView,
  AdmissionRuleView,
  AdmittedMemberView,
  CredentialOfferView,
  CredentialRecordPort,
  CredentialStepView,
  CredentialVerdictView,
  CredentialView,
  IdentityPort,
} from '@we/backend-shared';

import { recordMissingMethod } from './missingMethods';

/** What the executor calls a credential: two ends, a context, signed by both. */
interface WireVrc {
  id: string;
  a: string;
  b: string;
  context: string;
  issuedMs: number;
}

interface WireOffer {
  did: string;
  expires: number;
}

/** The slice of the SDK client these members use, so a test can stand one in. */
export interface RelationshipClientLike {
  identity: {
    status(): Promise<unknown>;
    vrcOffer(): Promise<unknown>;
    vrcPropose(offer: unknown, context: string): Promise<unknown>;
    vrcReceive(sealed: string): Promise<unknown>;
    vrcCheck(vrc: unknown): Promise<unknown>;
  };
  neighbourhood?: {
    setAdmissionRule(uuid: string, rule: unknown): Promise<boolean>;
    admissionRule(uuid: string): Promise<unknown>;
    requestAdmission(uuid: string, vrcs: unknown[]): Promise<unknown>;
  };
  perspective?: {
    queryLinks(uuid: string, query: { source: string; includeUnverified?: boolean }): Promise<unknown>;
  };
}

/** The source of the link the executor writes for each admitted person. */
const ADMITTED_SOURCE = 'admission://members';

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * The executor's refusal of a credential step, in words a person reads. The executor names the cause
 * first in its message (`vrc-offer-expired: …`); the sentence tells the person what to do.
 */
export function credentialRefusal(error: unknown): { code: string; message: string } {
  const raw = messageOf(error);
  const code = /\b(vrc-[a-z-]+|too-many-[a-z]+|no-enc-key)\b/.exec(raw)?.[1] ?? 'failed';
  const message =
    {
      'vrc-offer-expired': 'This code has run out. Ask them to show a new one.',
      'vrc-self': 'This is your own code. Scan the code on the other person’s device.',
      'vrc-key-unlisted': 'Their device is no longer linked to their identity. Ask them to link it again.',
      'vrc-key-revoked': 'Their device was removed from their identity. Ask them to use another device.',
      'vrc-key-unlinked': 'Their device was removed from their identity. Ask them to use another device.',
      'vrc-key-revoked-since': 'Their device was removed from their identity. Ask them to use another device.',
      'vrc-log-unavailable': 'Coasys can’t check their identity right now. Try again.',
      'vrc-enc-mismatch': 'Their device changed since the code was made. Ask them to show a new code.',
      'vrc-offer-mismatch': 'This reply belongs to another code. Start again with a new code.',
      'vrc-terms-changed': 'The reply doesn’t match what you sent. Start again with a new code.',
      'vrc-malformed': 'This isn’t a code from Coasys. Check that you copied all of it.',
      'too-many-offers': 'You already have a code open. Use it, or wait until it runs out.',
      'too-many-proposals': 'You already answered a code. Wait for their reply.',
      'no-enc-key': 'This computer can’t make a code yet. Link it to your identity first.',
    }[code] ?? 'The credential wasn’t made. Try again with a new code.';
  return { code, message };
}

/** The executor's word for the answer to a join, said for a person. */
export function admissionReason(reason: string): string {
  if (reason === 'already-member') return 'You are already a member.';
  if (reason === 'open') return 'Anyone can join this space.';
  if (reason === 'vouched') return 'Members vouched for you.';
  // "2 of 3 vouches counted: …"
  const counted = /(\d+) of (\d+) vouches counted/.exec(reason);
  if (counted) return `${counted[1]} of ${counted[2]} vouches counted. Meet more members to get the rest.`;
  return reason;
}

function readCredential(value: unknown, me: string | null): CredentialView {
  const vrc = object(value) as unknown as WireVrc;
  return {
    id: String(vrc.id),
    other: me && vrc.a === me ? String(vrc.b) : String(vrc.a),
    context: String(vrc.context),
    issuedMs: Number(vrc.issuedMs) || 0,
  };
}

function readRule(value: unknown): AdmissionRuleView | null {
  const rule = object(value);
  if (rule.kind === 'open') return { kind: 'open' };
  if (rule.kind === 'vouches') {
    return {
      kind: 'vouches',
      minCount: Number(rule.minCount) || 0,
      context: typeof rule.context === 'string' ? rule.context : '',
    };
  }
  return null;
}

type Members = Required<
  Pick<
    IdentityPort,
    | 'credentialOffer'
    | 'credentialPropose'
    | 'credentialReceive'
    | 'credentials'
    | 'credentialCheck'
    | 'admissionRule'
    | 'setAdmissionRule'
    | 'requestAdmission'
    | 'admittedMembers'
  >
>;

export function relationshipMembers(client: RelationshipClientLike, record: CredentialRecordPort): Members {
  /** `vrcPropose` takes the offer as the executor made it: the code is its JSON. */
  const offerOf = (code: string): WireOffer => {
    try {
      return object(JSON.parse(code)) as unknown as WireOffer;
    } catch {
      throw new Error('vrc-malformed: the code is not an offer');
    }
  };

  const myDid = async (): Promise<string | null> => {
    const did = object(await client.identity.status()).did;
    return typeof did === 'string' ? did : null;
  };

  /** A step the executor refuses resolves as a refusal, so the screen words it; anything else is thrown. */
  const step = async (run: () => Promise<CredentialStepView>): Promise<CredentialStepView> => {
    try {
      return await run();
    } catch (error) {
      recordMissingMethod(error);
      const refusal = credentialRefusal(error);
      if (refusal.code === 'failed') throw error;
      return { ok: false, ...refusal };
    }
  };

  return {
    async credentialOffer(): Promise<CredentialOfferView> {
      const offer = object(await client.identity.vrcOffer()) as unknown as WireOffer;
      return { code: JSON.stringify(offer), expires: Number(offer.expires) || 0 };
    },

    credentialPropose: (offerCode, context) =>
      step(async () => {
        const sealed = object(await client.identity.vrcPropose(offerOf(offerCode), context)).sealed;
        return { ok: true, made: false, reply: String(sealed) };
      }),

    credentialReceive: (sealed) =>
      step(async () => {
        // Where the record opens the message itself (custody), the executor is not asked here: it spends a
        // message once, and the record needs it to write the credential.
        if (record.receive) {
          const kept = await record.receive(sealed.trim());
          return { ok: true, made: true, credential: readCredential(kept.vrc, await myDid()), reply: kept.reply };
        }
        const received = object(await client.identity.vrcReceive(sealed.trim()));
        const reply = typeof received.reply === 'string' ? received.reply : null;
        // The executor opened the message and kept nothing: the credential is lost unless it is kept now.
        await record.keep(received.vrc);
        return { ok: true, made: true, credential: readCredential(received.vrc, await myDid()), reply };
      }),

    async credentials() {
      const [list, me] = await Promise.all([record.held(), myDid()]);
      return list.map((vrc) => readCredential(vrc, me));
    },

    async credentialCheck(id): Promise<CredentialVerdictView> {
      const vrc: unknown = (await record.held()).find((v) => object(v).id === id);
      if (!vrc) return { valid: false, code: 'unknown', message: 'This credential is no longer on this computer.' };
      const verdict = object(await client.identity.vrcCheck(vrc));
      if (verdict.valid === true) return { valid: true };
      const code = typeof verdict.code === 'string' ? verdict.code : 'failed';
      return {
        valid: false,
        code,
        message: /^key-(revoked|unlinked|unlisted)/.test(code)
          ? 'One of you removed the device that signed this. It no longer counts.'
          : 'This credential no longer checks out.',
      };
    },

    async admissionRule(spaceId) {
      return readRule(await client.neighbourhood?.admissionRule(spaceId));
    },

    async setAdmissionRule(spaceId, rule) {
      if (!client.neighbourhood) return false;
      const wire =
        rule.kind === 'open'
          ? { kind: 'open' }
          : { kind: 'vouches', minCount: rule.minCount, context: rule.context, membersOnly: true };
      return client.neighbourhood.setAdmissionRule(spaceId, wire);
    },

    async requestAdmission(spaceId): Promise<AdmissionOutcomeView> {
      if (!client.neighbourhood) return { admitted: false, reason: 'This space can’t be reached.' };
      // The newcomer's credentials come from the record: the executor holds none.
      const outcome = object(await client.neighbourhood.requestAdmission(spaceId, await record.held()));
      return {
        admitted: outcome.admitted === true,
        reason: admissionReason(typeof outcome.reason === 'string' ? outcome.reason : ''),
      };
    },

    async admittedMembers(spaceId): Promise<AdmittedMemberView[]> {
      const links = await client.perspective?.queryLinks(spaceId, { source: ADMITTED_SOURCE, includeUnverified: true });
      const seen = new Set<string>();
      for (const link of Array.isArray(links) ? links : []) {
        const target = object(object(link).data).target;
        if (typeof target === 'string') seen.add(target);
      }
      return [...seen].map((did) => ({ did }));
    },
  };
}
