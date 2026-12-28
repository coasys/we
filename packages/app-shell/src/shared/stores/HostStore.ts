/**
 * HostStore — a host as a place the person's identity lives, in its two roles.
 *
 * **As a tenant**: the person's own session on a host (Coasys cloud, or one they name): what they use
 * there (`usage`), leaving it keeping their data or deleting it, saving everything to a file, and
 * loading such a file. The session is opened by the backend on the first call and signed with the
 * person's own identity; its token stays in the backend's memory and never reaches this store or any
 * storage. A host that holds the tenant answers every other call `not-admitted`: the store then shows
 * the held state, which allows reading, exporting, usage and leaving only.
 *
 * **As the operator**: the host this computer runs: who may join (Sign-ups), the invites sent, and the
 * people on it.
 *
 * Chrome tier only (`devices` in `templateSurface.ts`).
 */
import {
  type BackendPorts,
  type HostPolicyView,
  type HostSignup,
  isNotAdmitted,
  type TenantHostPort,
  type TenantUsageView,
} from '@we/backend-shared';
import { saveFile } from '@we/design-utils';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import { buildInviteLink } from '../connect/inviteLink';
import {
  CHOICE_NEEDED,
  hostFailure,
  importNotice,
  type InviteRow,
  inviteRows,
  isHeld,
  type PersonRow,
  personRows,
  SIGNUP_OPTIONS,
  type UsageLines,
  usageLines,
} from '../hostRows';
import type { PlatformPort } from '../platform/port';
import type { IdentityStore } from './IdentityStore';

/** How long an invite lasts when the operator does not choose, and the days they may choose. */
const INVITE_DAYS = 7;
const INVITE_DAYS_MIN = 1;
const INVITE_DAYS_MAX = 30;

/** The days the operator typed, as a whole number in range; `null` when it is none. */
function inviteDays(chosen: number | string | undefined): number | null {
  if (chosen === undefined || (typeof chosen === 'string' && !chosen.trim())) return INVITE_DAYS;
  const days = typeof chosen === 'number' ? chosen : Number(chosen);
  return Number.isInteger(days) && days >= INVITE_DAYS_MIN && days <= INVITE_DAYS_MAX ? days : null;
}

/** What the host's address check says, of which the invite link needs the verified public address. A private-network address makes a link too: it works for people on that network. */
export interface HostReachability {
  publicUrl: string;
  verified: boolean;
  /** Why people can't sign in at the verified address yet; empty when nothing known stops them. A link is made only then. */
  signInNote: string;
}

/** What this store reads of the session: the backend's host port. */
export interface HostSession {
  backendPorts: Accessor<Pick<BackendPorts, 'hosts'> | null>;
  /** Told when a sign-out starts: the tenant session ends then, and what was pending reaches no host. */
  onSignOutStart: (listener: () => void) => () => void;
}

export interface HostStore {
  // ─── As a tenant ──────────────────────────────────────────────────────────────
  /** The person's host can be looked at from here: this computer can sign in to one as them. */
  canViewHost: Accessor<boolean>;
  /** The host is Coasys cloud, so its welcome text is shown. */
  isCoasysCloud: Accessor<boolean>;
  usage: Accessor<UsageLines | null>;
  /** The host holds this tenant: only reading, exporting, usage and leaving work. */
  held: Accessor<boolean>;
  /** Why the last call to the host failed, or empty. */
  error: Accessor<string>;
  /** What the last export, import or leave did, or empty. */
  notice: Accessor<string>;
  busy: Accessor<boolean>;
  /** Looks at the host at `address`, or at Coasys cloud when it is empty. */
  openHost: (address?: string) => Promise<void>;
  /**
   * Leaves the host. `exportFirst` saves everything to a file first and leaves only once it is saved.
   * `keepData` false destroys the data on the host at once.
   */
  leave: (keepData: boolean, exportFirst: boolean) => Promise<boolean>;
  /** Saves everything the host keeps for the person to a gzip file. */
  exportData: () => Promise<boolean>;
  /** Loads a file made by `exportData` into new private spaces. */
  importData: () => Promise<boolean>;

  // ─── As the operator ──────────────────────────────────────────────────────────
  /** This computer runs a host that takes people: Sign-ups and People can be offered. */
  canOperate: Accessor<boolean>;
  policy: Accessor<HostPolicyView | null>;
  /** The operator has never chosen who may join. */
  choiceNeeded: Accessor<boolean>;
  choiceNeededText: string;
  signupOptions: { value: HostSignup; label: string }[];
  invites: Accessor<InviteRow[]>;
  people: Accessor<PersonRow[]>;
  /** The secret of the invite just made, shown until dismissed (`dismissInvite`). */
  newInvite: Accessor<string>;
  /**
   * The whole link to send for the invite just made: `https://<identity site>/invite#host=<address>&secret=<code>`.
   * Empty when the host has no verified public https address, or the network names no identity site;
   * the code alone is then what there is.
   */
  newInviteLink: Accessor<string>;
  /** The days an invite may last, and what a made invite lasts when none is chosen. */
  inviteDaysRange: { min: number; max: number; initial: number };
  operatorError: Accessor<string>;
  operatorBusy: Accessor<boolean>;
  setSignup: (signup: HostSignup) => Promise<void>;
  /** `days` is a whole number from 1 to 30; empty or left out means a week. */
  createInvite: (note: string, days?: number | string) => Promise<void>;
  /** Puts the link of the invite just made on the clipboard. Answers whether it got there. */
  copyInviteLink: () => Promise<boolean>;
  revokeInvite: (id: string) => Promise<void>;
  removePerson: (id: string) => Promise<void>;
  /** Reads who may join, the invites and the people again, after a read failed. */
  refreshOperator: () => Promise<void>;
  /** Forgets the invite code and link once they have been copied. */
  dismissInvite: () => void;
}

const hostName = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

export function createHostStore({
  reactivity,
  platform,
  sessionStore: session,
  identityStore: identity,
  runtimeStore: runtime,
}: {
  reactivity: ReactivityPort;
  platform: Pick<PlatformPort, 'now' | 'document' | 'copyText'>;
  sessionStore: HostSession;
  identityStore: Pick<IdentityStore, 'custody' | 'did'>;
  /** The host's own address check: an invite link names the address that last verified. */
  runtimeStore: { hostingReachability: Accessor<HostReachability> };
}): HostStore {
  const { signal, memo, effect, untrack, onCleanup, batch } = reactivity;
  const port = () => session.backendPorts()?.hosts ?? null;
  /** The serving executor's operator half: none where this computer does not operate it. */
  const operatorPort = () => port()?.operator ?? null;
  type Operator = NonNullable<ReturnType<typeof operatorPort>>;

  const [address, setAddress] = signal('');
  const [usage, setUsage] = signal<TenantUsageView | null>(null);
  const [held, setHeld] = signal(false);
  const [error, setError] = signal('');
  const [notice, setNotice] = signal('');
  const [busy, setBusy] = signal(false);

  const [policy, setPolicy] = signal<HostPolicyView | null>(null);
  const [operatorUp, setOperatorUp] = signal(false);
  const [invites, setInvites] = signal<InviteRow[]>([]);
  const [people, setPeople] = signal<PersonRow[]>([]);
  const [newInvite, setNewInvite] = signal('');
  const [newInviteLink, setNewInviteLink] = signal('');
  const [operatorError, setOperatorError] = signal('');
  const [operatorBusy, setOperatorBusy] = signal(false);

  const coasysUrl = () => identity.custody()?.cloudUrl ?? '';
  const hostUrl = memo(() => address() || coasysUrl());

  // One tenant session at a time: the host being looked at. A different host, or a different backend,
  // ends the session of the one before.
  let open: { port: ReturnType<typeof port>; url: string; tenant: TenantHostPort } | null = null;
  // Once the store is disposed, a call that settles late (a save dialog) must not open a session again.
  let disposed = false;
  // Bumped whenever the session ends (sign-out, a different backend, disposal). An action notes it before
  // its first wait and goes no further once it has changed: its continuation must not reach a host.
  let epoch = 0;
  function tenant(): TenantHostPort | null {
    if (disposed) return null;
    const hosts = port();
    const url = hostUrl();
    if (!hosts || !url) return null;
    if (open && open.port === hosts && open.url === url) return open.tenant;
    open?.tenant.close();
    open = { port: hosts, url, tenant: hosts.tenant(url) };
    return open.tenant;
  }
  function closeHost(): void {
    epoch++;
    open?.tenant.close();
    open = null;
  }

  // Signing out ends the session at its start, so nothing pending can use it before it is shown as ended.
  // A later sign-in opens hosts afresh: only what was pending then is dropped.
  const stopListening = session.onSignOutStart(closeHost);
  onCleanup(() => {
    stopListening();
    disposed = true;
    closeHost();
  });

  function reset(): void {
    closeHost();
    setAddress('');
    setUsage(null);
    setHeld(false);
    setError('');
    setNotice('');
    setPolicy(null);
    setOperatorUp(false);
    setInvites([]);
    setPeople([]);
    setNewInvite('');
    setNewInviteLink('');
    setOperatorError('');
  }
  // Reading what this computer's own host says costs nothing and signs nothing, so it is read as soon
  // as there is a backend. A tenant's session is opened only when the person asks (`openHost`).
  effect(() => {
    const hosts = port();
    untrack(() => {
      reset();
      if (hosts) void loadOperator();
    });
  });

  /** Runs a call on the host, saying why it failed in words and treating a refusal as the held state. */
  async function onHost<T>(run: (t: TenantHostPort) => Promise<T>, since = epoch): Promise<T | undefined> {
    if (since !== epoch) return undefined;
    const t = tenant();
    if (!t) return undefined;
    setBusy(true);
    setError('');
    try {
      return await run(t);
    } catch (e) {
      if (isNotAdmitted(e)) setHeld(true);
      else {
        const host = hostName(hostUrl());
        setError(hostFailure(e, host, `Can't reach ${host}. Try again.`));
      }
      console.warn('HostStore: the host did not answer', e);
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function refreshUsage(since = epoch): Promise<void> {
    const read = await onHost((t) => t.usage(), since);
    if (!read) return;
    setUsage(read);
    setHeld(isHeld(read));
  }

  async function openHost(typed?: string): Promise<void> {
    setAddress(typed?.trim() ?? '');
    setNotice('');
    setUsage(null);
    setHeld(false);
    await refreshUsage();
  }

  /**
   * Saves the export to a file. `saved` is the only answer that says the file is written; `downloaded`
   * means the browser took it and only the person can see it arrive; `false` means nothing was saved.
   */
  async function saveExport(): Promise<'saved' | 'downloaded' | false> {
    const t = tenant();
    if (!t) return false;
    const since = epoch;
    const name = `${hostName(hostUrl())}-export.json.gz`;
    setBusy(true);
    setError('');
    try {
      // The file is made after the save dialog opens: a browser lets a dialog open only from a click.
      const outcome = await saveFile({
        name,
        type: 'application/gzip',
        content: async () => {
          // The dialog may stay open past the store: a closed session must not log in again to fill it.
          if (disposed || since !== epoch)
            throw new Error('HostStore: the session ended while the save dialog was open');
          // The SDK fills a buffer of its own for the file: the Blob takes it as it is, with no copy here.
          const file = (await t.exportFile()) as Uint8Array<ArrayBuffer>;
          return new Blob([file], { type: 'application/gzip' });
        },
      });
      return outcome === 'saved' || outcome === 'downloaded' ? outcome : false;
    } catch (e) {
      if (isNotAdmitted(e)) setHeld(true);
      else {
        const host = hostName(hostUrl());
        setError(hostFailure(e, host, `Can't export from ${host}. Try again.`));
      }
      console.warn('HostStore: export failed', e);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function exportData(): Promise<boolean> {
    setNotice('');
    const outcome = await saveExport();
    if (outcome) setNotice(outcome === 'saved' ? 'Export saved' : 'Export downloaded');
    return !!outcome;
  }

  async function importData(): Promise<boolean> {
    setNotice('');
    // The host shown when Import was pressed is the one the file is for: the picker and the read take
    // time, and the person may look at another host meanwhile. The file then goes nowhere, since the
    // screen no longer says where it would land.
    const hosts = port();
    const destination = hostUrl();
    const since = epoch;
    let bytes: Uint8Array | null;
    try {
      bytes = await platform.document.pickFileBytes('.gz,application/gzip');
    } catch (e) {
      console.warn('HostStore: could not read the chosen file', e);
      setError("Can't read that file. Try another one.");
      return false;
    }
    if (!bytes) return false;
    if (disposed || since !== epoch || port() !== hosts || hostUrl() !== destination) return false;
    const result = await onHost((t) => t.importFile(bytes), since);
    if (!result) return false;
    setNotice(importNotice(result));
    await refreshUsage(since);
    return true;
  }

  async function leave(keepData: boolean, exportFirst: boolean): Promise<boolean> {
    setNotice('');
    const since = epoch;
    if (exportFirst) {
      const outcome = await saveExport();
      if (!outcome) return false;
      // A download is not proof of a saved file, and deleting is final: only keeping the data goes on.
      if (outcome === 'downloaded' && !keepData) {
        setNotice('Your browser downloaded the file. Check it saved, then leave without exporting.');
        return false;
      }
    }
    const url = hostUrl();
    const left = await onHost((t) => t.leave(keepData), since);
    if (!left) return false;
    setUsage(null);
    setHeld(false);
    setNotice(
      keepData
        ? `You left ${hostName(url)}. Your data stays there.`
        : `You left ${hostName(url)}. Your data is deleted.`,
    );
    return true;
  }

  // ─── Operator ───────────────────────────────────────────────────────────────

  /**
   * Runs a change on the host. With `refresh`, the lists are read again after it: a failed read says the
   * change is done and only the lists are stale, so a retry (`refreshOperator`) never repeats the change.
   */
  async function operate(
    run: (op: Operator) => Promise<void>,
    refresh = false,
    failed = 'Something went wrong. Try again.',
  ): Promise<void> {
    const op = operatorPort();
    if (!op) return;
    setOperatorBusy(true);
    setOperatorError('');
    try {
      await run(op);
    } catch (e) {
      console.warn('HostStore: the host call failed', e);
      setOperatorError(failed);
      // A call whose answer was lost may still have changed the host: show what it holds now, or say
      // the list is old.
      if (refresh) {
        await readOperator(op).catch((read) => {
          console.warn('HostStore: could not read this host', read);
          setOperatorError(`${failed} The list may be out of date.`);
        });
      }
      setOperatorBusy(false);
      return;
    }
    try {
      if (refresh) await readOperator(op);
    } catch (e) {
      console.warn('HostStore: could not read this host', e);
      setOperatorError("Done, but the list didn't update. Try again.");
    } finally {
      setOperatorBusy(false);
    }
  }

  const readOperator = async (op: Operator) => {
    const [nextPolicy, nextInvites, nextPeople] = await Promise.all([op.policy(), op.listInvites(), op.tenants()]);
    setPolicy(nextPolicy);
    setInvites(inviteRows(nextInvites, platform.now() / 1000));
    setPeople(personRows(nextPeople));
  };

  /** Reads the policy, invites and people again: the retry after a read failed. */
  async function refreshOperator(): Promise<void> {
    const op = operatorPort();
    if (!op) return;
    setOperatorBusy(true);
    setOperatorError('');
    try {
      await readOperator(op);
    } catch (e) {
      console.warn('HostStore: could not read this host', e);
      setOperatorError("Can't read this host. Try again.");
    } finally {
      setOperatorBusy(false);
    }
  }

  async function loadOperator(): Promise<void> {
    const op = operatorPort();
    if (!op) {
      setOperatorUp(false);
      return;
    }
    setOperatorBusy(true);
    try {
      // An executor that takes one person only has nothing to set: its answer is "not multi-user".
      const info = await op.info();
      setOperatorUp(info.multiUser);
      if (!info.multiUser) return;
    } catch (e) {
      console.warn('HostStore: could not read this host', e);
      setOperatorUp(false);
      return;
    } finally {
      setOperatorBusy(false);
    }
    // The host is multi-user: a failed read keeps the controls and says so, with a retry.
    await refreshOperator();
  }

  return {
    canViewHost: () => !!port() && !!identity.did(),
    isCoasysCloud: () => !address() && !!coasysUrl(),
    usage: memo(() => {
      const u = usage();
      return u ? usageLines(u, hostName(hostUrl())) : null;
    }),
    held,
    error,
    notice,
    busy,
    openHost,
    leave,
    exportData,
    importData,

    canOperate: operatorUp,
    policy,
    choiceNeeded: () => !!policy()?.choiceNeeded,
    choiceNeededText: CHOICE_NEEDED,
    signupOptions: SIGNUP_OPTIONS,
    invites,
    people,
    newInvite,
    newInviteLink,
    inviteDaysRange: { min: INVITE_DAYS_MIN, max: INVITE_DAYS_MAX, initial: INVITE_DAYS },
    operatorError,
    operatorBusy,
    setSignup: (signup) =>
      operate(async (op) => {
        setPolicy(await op.setPolicy({ signup, maxTenants: null, displayName: null }));
        // The lists are read again too: after a failed first read, clearing the error alone would
        // leave them empty with nothing saying so.
      }, true),
    createInvite: async (note, chosen) => {
      const days = inviteDays(chosen);
      if (days === null) {
        setOperatorError(`Choose a whole number of days, from ${INVITE_DAYS_MIN} to ${INVITE_DAYS_MAX}.`);
        return;
      }
      await operate(
        async (op) => {
          const created = await op.createInvite(days, note.trim() || undefined);
          // The link needs the address that verified, sign-in working there, and the identity site; a
          // read that fails leaves the code. A link to an address that refuses sign-in would use up the
          // invite and then fail, so the card shows the code and sends the operator to Hosting.
          // Both are set together, so the card never shows the code first and then swaps it for the link.
          const reach = untrack(runtime.hostingReachability);
          const siteOrigin =
            reach.verified && !reach.signInNote
              ? await op.identitySite().catch((e) => {
                  console.warn('HostStore: could not read the identity site', e);
                  return '';
                })
              : '';
          const link = buildInviteLink({ siteOrigin, hostUrl: reach.publicUrl, secret: created.secret });
          batch(() => {
            setNewInvite(created.secret);
            setNewInviteLink(link);
          });
        },
        true,
        // The host may have made the invite and lost only the answer, and with it the one-time code.
        "We couldn't confirm the invite. If a new one is in the list, revoke it, then create another.",
      );
    },
    copyInviteLink: async () => {
      const link = newInviteLink();
      return link ? platform.copyText(link) : false;
    },
    revokeInvite: (id) => operate((op) => op.revokeInvite(id).then(() => {}), true),
    removePerson: (id) => operate((op) => op.removeTenant(id).then(() => {}), true),
    refreshOperator,
    dismissInvite: () => {
      setNewInvite('');
      setNewInviteLink('');
    },
  };
}
