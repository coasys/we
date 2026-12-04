/**
 * What every part of the template store is built from: the ports, the toasts, who is signed in and
 * the datasets templates are read from and written to.
 *
 * The template store is several jobs over one surface — the templates this agent holds and how they
 * are listed, the template on screen, the app it is in, which template a space is shown with, how a
 * template saved elsewhere reaches this one, and the writes. Each is a factory of its own in this
 * directory, composed into the one `templateStore` templates read; this is what they share.
 */
import type { ReactivityPort } from '@we/reactivity';

import { distinctSignal } from '../../distinctSignal';
import type { PlatformPort } from '../../platform/port';
import type { SafeModePlatform } from '../../safeMode';
import type { Toasts } from '../../toasts';
import type { DatasetStore } from '../DatasetStore';
import type { SessionStore } from '../SessionStore';

/** What the template store reads and asks of the datasets. */
export type TemplateDatasets = Pick<
  DatasetStore,
  | 'agentSettings'
  | 'updateAgentSettings'
  | 'refreshAgentSettings'
  | 'rootDataset'
  | 'currentDataset'
  | 'datasets'
  | 'marketplaceDataset'
>;

/**
 * The window, whose name and icon follow the app's; the address, storage and clock safe mode is
 * decided and recorded with; the device's memory of the app; and the store's own clock and ids.
 */
export type TemplatePlatform = SafeModePlatform & Pick<PlatformPort, 'document' | 'images' | 'elapsed' | 'randomId'>;

export interface TemplateContext {
  reactivity: ReactivityPort;
  platform: TemplatePlatform;
  toasts: Toasts;
  sessionStore: Pick<SessionStore, 'me' | 'ownDids' | 'devTools'>;
  datasetStore: TemplateDatasets;
}

/** A signal that skips a write equal to what it holds, as every signal here did under Solid. */
export const signalOn =
  (reactivity: ReactivityPort) =>
  <T>(initial: T) =>
    distinctSignal<T>(reactivity, initial);
