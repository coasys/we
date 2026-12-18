/**
 * Who and what the node lets in, over `RuntimeAdminPort`: the agents it trusts, the apps it has
 * authorized, and the languages it has installed. Part of `RuntimeStore` — see `../RuntimeStore.ts`.
 *
 * Each list is read when the settings open and read again after each change to it, so what is shown
 * is what the node holds rather than what the app expects it to.
 */
import type { AuthorizedApp, InstalledLanguage, RuntimeAdminPort } from '@we/backend-shared';
import type { ReactivityPort } from '@we/reactivity';

import { distinctSignal } from '../../distinctSignal';
import type { RuntimeStore } from '../RuntimeStore';
import type { RuntimeCalls } from './calls';

/** The runtime store's members this part provides. */
export type RuntimeAccess = Pick<
  RuntimeStore,
  | 'canManageTrust'
  | 'canManageApps'
  | 'canManageLanguages'
  | 'languages'
  | 'trustedAgents'
  | 'authorizedApps'
  | 'loadLanguages'
  | 'installLanguage'
  | 'removeLanguage'
  | 'loadTrustedAgents'
  | 'trustAgent'
  | 'untrustAgent'
  | 'loadAuthorizedApps'
  | 'revokeApp'
  | 'removeApp'
>;

export interface RuntimeAccessDeps {
  reactivity: ReactivityPort;
  calls: Pick<RuntimeCalls, 'run'>;
  /** The running backend's admin port, when it has one. */
  runtime: () => RuntimeAdminPort | undefined;
}

export function createRuntimeAccess(deps: RuntimeAccessDeps): RuntimeAccess {
  const { reactivity, runtime } = deps;
  const { memo } = reactivity;
  const { run } = deps.calls;
  // Every write skips a value the signal already holds, so a reader wakes only for a change.
  const signal = <T>(initial: T) => distinctSignal(reactivity, initial);

  const [languages, setLanguages] = signal<InstalledLanguage[]>([]);
  const [trustedAgents, setTrustedAgents] = signal<string[]>([]);
  const [authorizedApps, setAuthorizedApps] = signal<AuthorizedApp[]>([]);

  const canManageTrust = memo(() => !!runtime()?.trustedAgents);
  const canManageApps = memo(() => !!runtime()?.authorizedApps);
  const canManageLanguages = memo(() => !!runtime()?.languages);

  async function loadLanguages(): Promise<void> {
    const installed = await run('loadLanguages', () => runtime()?.languages?.());
    if (installed.ok && installed.value) setLanguages(installed.value);
  }

  async function installLanguage(address: string): Promise<void> {
    const trimmed = address.trim();
    if (!trimmed) return;
    if ((await run('installLanguage', () => runtime()?.installLanguage?.(trimmed))).ok) await loadLanguages();
  }

  async function removeLanguage(address: string): Promise<void> {
    if ((await run('removeLanguage', () => runtime()?.removeLanguage?.(address))).ok) await loadLanguages();
  }

  async function loadTrustedAgents(): Promise<void> {
    const agents = await run('loadTrustedAgents', () => runtime()?.trustedAgents?.());
    if (agents.ok && agents.value) setTrustedAgents(agents.value);
  }

  async function trustAgent(id: string): Promise<void> {
    const trimmed = id.trim();
    if (!trimmed) return;
    if ((await run('trustAgent', () => runtime()?.trustAgent?.(trimmed))).ok) await loadTrustedAgents();
  }

  async function untrustAgent(id: string): Promise<void> {
    if ((await run('untrustAgent', () => runtime()?.untrustAgent?.(id))).ok) await loadTrustedAgents();
  }

  async function loadAuthorizedApps(): Promise<void> {
    const apps = await run('loadAuthorizedApps', () => runtime()?.authorizedApps?.());
    if (apps.ok && apps.value) setAuthorizedApps(apps.value);
  }

  async function revokeApp(id: string): Promise<void> {
    if ((await run('revokeApp', () => runtime()?.revokeApp?.(id))).ok) await loadAuthorizedApps();
  }

  async function removeApp(id: string): Promise<void> {
    if ((await run('removeApp', () => runtime()?.removeApp?.(id))).ok) await loadAuthorizedApps();
  }

  return {
    canManageTrust,
    canManageApps,
    canManageLanguages,
    languages,
    trustedAgents,
    authorizedApps,
    loadLanguages,
    installLanguage,
    removeLanguage,
    loadTrustedAgents,
    trustAgent,
    untrustAgent,
    loadAuthorizedApps,
    revokeApp,
    removeApp,
  };
}
