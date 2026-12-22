import type { CapabilityInput } from '@coasys/ad4m';

/**
 * What the page takes from an app's request, by message or by query. It holds nothing that a person reads as a fact:
 * the app's name comes from this build's list (`registry.ts`), and `host` is only a suggestion of a listed app's
 * message, never of a query. The app's own name, description and icon are left out here.
 */
export interface SiteRequest {
  app: { appId: string };
  origin: string;
  capabilities: CapabilityInput[];
  state: string;
  codeChallenge: string;
  host?: string;
}

/** Why a request got no: the only words about it that an app gets. The person reads the reason on the page. */
export type DeniedCode =
  | 'no-capabilities'
  | 'no-signer'
  | 'no-identity'
  /** Another page covers this window. */
  | 'covered'
  /** The host does not know the person, and this browser cannot add it. */
  | 'host-unknown'
  /** The key here was changed somewhere else. */
  | 'old-key'
  /** A renewal for a host that nobody approved for this app here. */
  | 'not-approved'
  | 'failed';

/** A refusal with words for the person and a code for the app. */
export class Refused extends Error {
  constructor(
    readonly code: DeniedCode,
    message: string,
  ) {
    super(message);
    this.name = 'Refused';
  }
}
