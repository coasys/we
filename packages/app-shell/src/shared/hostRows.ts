/**
 * What the host screens say, worded once: a tenant's usage, the people on a host the person runs, and
 * the invites they sent. The views read these rows rather than the host's raw answers, so a state the
 * host adds later is shown as "Unknown" instead of as nothing.
 *
 * Times from the host are Unix seconds, as every other time the executor serves.
 */
import {
  type HostImportView,
  type HostInviteView,
  type HostSignup,
  type HostTenantView,
  readHostRefusal,
  type TenantUsageView,
} from '@we/backend-shared';

export interface UsageLines {
  /** The name the host gives itself. */
  host: string;
  /** The host's address as this computer dialled it, which the host's own name cannot change. */
  address: string;
  /** "Free during the closed beta", or what the host charges. */
  spend: string;
  storage: string;
  aiRuns: string;
  /** What spaces and private perspectives the host keeps for this person. */
  spaces: { name: string; shared: string }[];
  privateSpaces: string;
}

export interface PersonRow {
  id: string;
  label: string;
  state: string;
  /** "Remove" is offered: a person who left and kept their data on this host leaves it there until removed. */
  canRemove: boolean;
  since: string;
}

export interface InviteRow {
  id: string;
  note: string;
  status: string;
  expires: string;
  canRevoke: boolean;
}

const UNITS = ['bytes', 'KB', 'MB', 'GB', 'TB'];

/** 1536 as "1.5 KB". */
export function formatBytes(bytes: number): string {
  let value = Math.max(0, bytes);
  let unit = 0;
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit++;
  }
  const shown = unit === 0 || value >= 100 ? Math.round(value).toString() : value.toFixed(1).replace(/\.0$/, '');
  return `${shown} ${UNITS[unit]}`;
}

/** The day a Unix time falls on, in the reader's locale. */
export function formatDay(seconds: number): string {
  return new Date(seconds * 1000).toLocaleDateString();
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Why a call on the host at `host` failed, in words: the refusal the host gave, or `otherwise` when it
 * gave none (it did not answer, or its refusal has no words here).
 */
export function hostFailure(error: unknown, host: string, otherwise: string): string {
  const refusal = readHostRefusal(error);
  switch (refusal?.code) {
    case 'too-large':
      return refusal.limitBytes
        ? `This is over ${host}'s limit of ${formatBytes(refusal.limitBytes)}.`
        : `This is over ${host}'s size limit.`;
    case 'busy':
      return `Another export or import is running on ${host}. Try again when it ends.`;
    case 'rate-limited':
      return refusal.retryAfterSecs
        ? `${host} is busy. Try again in ${plural(refusal.retryAfterSecs, 'second', 'seconds')}.`
        : `${host} is busy. Try again in a minute.`;
    case 'invalid':
      return `${host} can't read that file. Choose a file exported from Coasys.`;
    case 'keep-data-unavailable':
      return `${host} can't keep your data for this account. Export it, then leave and delete it.`;
    default:
      return otherwise;
  }
}

/**
 * What an import did. It writes into new private spaces and joins nothing: a space that was shared
 * comes in as a private copy, and the person joins it again to share it.
 */
export function importNotice({ linksWritten, linksInvalid, neighbourhoodUrls }: HostImportView): string {
  const imported = `Imported ${plural(linksWritten, 'item', 'items')}`;
  const more: string[] = [];
  if (linksInvalid > 0) more.push(`${linksInvalid} did not pass the signature check.`);
  if (neighbourhoodUrls.length > 0) {
    more.push(
      `${plural(neighbourhoodUrls.length, 'shared space', 'shared spaces')} came in as private copies. Ask for a new invite to join again.`,
    );
  }
  return more.length ? `${imported}. ${more.join(' ')}` : imported;
}

/** `address` is the host as dialled: the name in the usage is what the host says it is called. */
export function usageLines(usage: TenantUsageView, address: string): UsageLines {
  const { spend } = usage;
  return {
    host: usage.host.name,
    address,
    spend: spend.freeAccess
      ? 'Free during the closed beta'
      : spend.credits !== null
        ? `${plural(spend.credits, 'credit', 'credits')} left`
        : `${spend.chargedSoFar} charged so far`,
    storage: `${formatBytes(usage.storage.usedBytes)} stored`,
    aiRuns: `${plural(usage.aiRuns.count, 'AI run', 'AI runs')} today`,
    spaces: usage.spaces.map((space) => ({
      name: space.name ?? 'Untitled space',
      shared: space.sharedWithOtherTenants ? 'Shared with other people on this host' : 'Not shared on this host',
    })),
    privateSpaces: plural(usage.privatePerspectives, 'private space', 'private spaces'),
  };
}

/** The host holds this tenant: it may read, export, see usage and leave, and nothing else. */
export const isHeld = (usage: TenantUsageView | null): boolean => usage?.state === 'held';

const TENANT_STATES: Record<string, string> = {
  pending: 'Joining',
  active: 'Active',
  held: 'On hold',
  // A leave that has not finished yet: the host finishes it on its own.
  leaving_keep: 'Leaving',
  leaving_delete: 'Leaving',
  detached: 'Left',
  deleted: 'Deleted',
};

export function personRows(tenants: HostTenantView[]): PersonRow[] {
  return tenants.map((tenant) => ({
    id: tenant.tenantId,
    // The host names a tenant by its identity only; the last characters tell two apart.
    label: `Person ${tenant.didScid.slice(-6)}`,
    state: TENANT_STATES[tenant.state] ?? 'Unknown',
    canRemove: tenant.state === 'detached',
    since: formatDay(tenant.activatedAt ?? tenant.createdAt),
  }));
}

export function inviteRows(invites: HostInviteView[], nowSeconds: number): InviteRow[] {
  return invites.map((invite) => {
    const status = invite.revoked
      ? 'Revoked'
      : invite.usedBy
        ? 'Used'
        : invite.expiresAt <= nowSeconds
          ? 'Expired'
          : 'Open';
    return {
      id: invite.id,
      note: invite.note ?? 'No note',
      status,
      expires: formatDay(invite.expiresAt),
      canRevoke: status === 'Open',
    };
  });
}

export const SIGNUP_OPTIONS: { value: HostSignup; label: string }[] = [
  { value: 'no_one', label: 'No one' },
  { value: 'by_invite', label: 'People with an invite' },
  { value: 'anyone', label: 'Anyone' },
];

/** Shown while the person who runs the host has never chosen who may join (`HostPolicyView.choiceNeeded`). */
export const CHOICE_NEEDED = 'Choose who may join this device.';
