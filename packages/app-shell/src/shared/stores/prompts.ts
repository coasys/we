/**
 * The one owner of every safety prompt's state: what each of the host's own questions is waiting on,
 * by the id of the slot that draws it.
 *
 * The prompts themselves are raised by different stores — a delete or a leave by the shell, an app's consent
 * request by the runtime store, an install by the template and bundle stores, an account's removal
 * by the account store — and each keeps its members (`runtimeStore.pendingConsent`,
 * `templateStore.pendingInstall`, …). What they show is held here, once, so the question of what the
 * host is asking has one answer and a new safety prompt is one more entry: an id in
 * `PROTECTED_SLOTS` and its state below, which a test holds to the same list.
 *
 * Built first in `composeStores` and handed to each store that raises one. It holds state only; when
 * a prompt is raised and what answering it does stay with the store that raises it.
 */
import type { ConsentRequest } from '@we/backend-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import type { CreditGateView } from '../connect/hostedAccount';
import { distinctSignal } from '../distinctSignal';
import type { ScreenSource } from '../platform/types';
import type { HeldBundleInstall } from './BundleStore';
import type { HeldInstall } from './libraryFlow';
import type { PendingDestructive, PendingJoin, PendingLeave } from './ShellStore';
import type { PendingInstall } from './TemplateStore';

/** What each safety prompt is drawn from, by its slot's id. Empty, null or `[]` when it is not up. */
export interface HostPromptStates {
  /** The capability and trust requests the backend raised, oldest first; the dialog shows the head. */
  'core:consentPrompt': ConsentRequest[];
  /** A code an approval returned, to be read out to the app that asked. */
  'core:consentSecret': string;
  /** The account whose removal is being confirmed, by id. */
  'core:removeAccount': string | null;
  /** The screens and windows on offer, where the operating system draws no picker of its own. */
  'core:screenSource': ScreenSource[];
  /** A marketplace template judged and waiting on a person's answer. */
  'core:installPrompt': HeldInstall<PendingInstall> | null;
  /** An app read from a file, judged and waiting on a person's answer. */
  'core:bundlePrompt': HeldBundleInstall | null;
  /** The question in front of a destructive action a template named. */
  'core:destructivePrompt': PendingDestructive | null;
  /** The question in front of a space a template asked to join. */
  'core:joinPrompt': PendingJoin | null;
  /** The question in front of a navigation away from work a template's guard says would be lost. */
  'core:leavePrompt': PendingLeave | null;
  /** What the "Add credits to start" screen shows while a paid host needs credits before the app can start. */
  'core:creditsGate': CreditGateView | null;
}

export type HostPromptId = keyof HostPromptStates;

/** What each prompt holds when nothing is being asked. Every id needs one, which keeps the list whole. */
const NOTHING_ASKED: { [K in HostPromptId]: HostPromptStates[K] } = {
  'core:consentPrompt': [],
  'core:consentSecret': '',
  'core:removeAccount': null,
  'core:screenSource': [],
  'core:installPrompt': null,
  'core:bundlePrompt': null,
  'core:destructivePrompt': null,
  'core:joinPrompt': null,
  'core:leavePrompt': null,
  'core:creditsGate': null,
};

/** The ids of the prompts this owner holds, in the order above. */
export const HOST_PROMPT_IDS = Object.keys(NOTHING_ASKED) as HostPromptId[];

/** One prompt's state: read it, and set it. */
export type PromptCell<T> = readonly [Accessor<T>, (value: T) => void];

export interface HostPrompts {
  /** The state of the prompt the slot `id` draws. The same cell for every caller. */
  cell: <K extends HostPromptId>(id: K) => PromptCell<HostPromptStates[K]>;
}

export function createHostPrompts(reactivity: ReactivityPort): HostPrompts {
  const cells = new Map<HostPromptId, PromptCell<unknown>>();
  // Every write skips a value the cell already holds, so a dialog wakes only for a change.
  for (const id of HOST_PROMPT_IDS) cells.set(id, distinctSignal<unknown>(reactivity, NOTHING_ASKED[id]));
  return {
    cell: <K extends HostPromptId>(id: K) => cells.get(id) as PromptCell<HostPromptStates[K]>,
  };
}
