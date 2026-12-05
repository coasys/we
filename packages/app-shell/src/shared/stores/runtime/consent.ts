/**
 * Capability and trust requests, raised by the backend while the app runs, and the answers to them.
 * Part of `RuntimeStore` — see `../RuntimeStore.ts`.
 *
 * Unlike the settings these are *not* optional to handle. An embedded app (Flux in a `we-iframe`)
 * asking for credentials on a bundled-backend host has nobody listening: the launcher window that
 * would have prompted does not exist. The request waits until the app times out, and the user sees a
 * blank iframe with no indication that anything asked them a question.
 *
 * What the dialog shows — the requests waiting, and a code an approval returned — is held by the
 * host's prompts (`../prompts.ts`) with every other safety prompt's. This part listens for requests
 * and answers them.
 */
import type { RuntimeAdminPort } from '@we/backend-shared';
import type { ReactivityPort } from '@we/reactivity';

import type { HostPrompts } from '../prompts';
import type { RuntimeStore } from '../RuntimeStore';
import type { RuntimeAccess } from './access';
import type { RuntimeCalls } from './calls';

/** The runtime store's members this part provides. */
export type RuntimeConsent = Pick<
  RuntimeStore,
  'pendingConsent' | 'consentSecret' | 'approveConsent' | 'denyConsent' | 'dismissConsentSecret'
>;

export interface RuntimeConsentDeps {
  reactivity: ReactivityPort;
  calls: Pick<RuntimeCalls, 'run'>;
  /** The running backend's admin port, when it has one. */
  runtime: () => RuntimeAdminPort | undefined;
  /** Where the requests and the secret are held for the dialog. */
  prompts: Pick<HostPrompts, 'cell'>;
  /** Read again after a capability approval, which adds an app to the list. */
  access: Pick<RuntimeAccess, 'loadAuthorizedApps'>;
}

export function createRuntimeConsent(deps: RuntimeConsentDeps): RuntimeConsent {
  const { reactivity, runtime, access } = deps;
  const { memo, effect, untrack, onCleanup } = reactivity;
  const { run } = deps.calls;

  // A queue, not a single slot: two apps can ask at once, and dropping the second would leave it
  // hanging exactly the way having no listener at all does. The template renders the head.
  const [consentQueue, setConsentQueue] = deps.prompts.cell('core:consentPrompt');
  const [consentSecret, setConsentSecret] = deps.prompts.cell('core:consentSecret');
  const pendingConsent = memo(() => consentQueue()[0] ?? null);

  // Subscribes as soon as the port exists — deliberately not gated on boot completing. A capability
  // request can arrive while the user is still on the boot screen (an embedded app mounted by the
  // previous session's route restores before onboarding finishes), and the queue holds it.
  effect(() => {
    const port = runtime();
    if (!port?.onConsentRequest) return;

    const unsubscribe = port.onConsentRequest((request) => {
      setConsentQueue([...untrack(consentQueue), request]);
    });
    onCleanup(unsubscribe);
  });

  function dropHead() {
    setConsentQueue(untrack(consentQueue).slice(1));
  }

  async function approveConsent(): Promise<void> {
    const request = pendingConsent();
    const port = runtime();
    if (!request || !port?.approve) return;

    const approval = await run('approveConsent', () => port.approve?.(request));
    const secret = approval.ok ? approval.value : undefined;
    dropHead();
    // Capability approvals return a code the user reads out to the asking app. Trust approvals
    // return nothing, and must not leave a stale code on screen from a previous approval.
    setConsentSecret(typeof secret === 'string' ? secret : '');
    if (request.kind === 'capability') void access.loadAuthorizedApps();
  }

  async function denyConsent(): Promise<void> {
    const request = pendingConsent();
    const port = runtime();
    if (!request) return;
    // Drop it either way: a backend with no `deny` still means the user declined, and leaving the
    // prompt up because the backend has no way to say "no" would trap them on the modal.
    if (port?.deny) await run('denyConsent', () => port.deny?.(request));
    dropHead();
  }

  return {
    pendingConsent,
    consentSecret,
    approveConsent,
    denyConsent,
    dismissConsentSecret: () => setConsentSecret(''),
  };
}
