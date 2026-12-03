/**
 * The prompts the host raises itself, in host chrome a template cannot restyle: which screen to share
 * when the OS draws no picker, whether to join a space a template asked to join, the
 * confirmation every destructive action a template names asks for, and whether to leave work a
 * template's guard says would be lost. Part of `ShellStore` — see `../ShellStore.ts`.
 *
 * What each dialog shows is held by the host's prompts (`../prompts.ts`), with every other safety
 * prompt's; this part decides when they are raised and what answering does.
 */
import { type ReactivityPort } from '@we/reactivity';

import { describeDestructive } from '../../destructiveWording';
import { type HostPrompts } from '../prompts';
import { type ShellStore, type ShellStoreDeps } from '../ShellStore';
import { sharedIdOf } from '../space/joining';

export function createShellPrompts(deps: {
  reactivity: ReactivityPort;
  platform: Pick<ShellStoreDeps['platform'], 'screenSources'>;
  prompts: Pick<HostPrompts, 'cell'>;
}) {
  const { onCleanup } = deps.reactivity;
  /*
    Which screen to share, when the OS will not ask.

    Host chrome for the same reason the consent and install prompts are: the *host* is asking, and it
    is asking on behalf of a `getDisplayMedia` that a page is already awaiting — so the dialog cannot
    belong to whichever surface happened to press the button, and it must exist even where that
    surface has since been unmounted.

    Absent on web and on any desktop whose OS draws its own picker: the platform only offers this
    capability where it is needed, and Electron only *asks* on the branch the system picker did not
    take. So an empty list here is the ordinary state, and the prompt is simply never raised.
  */
  const [pendingScreenSources, setPendingScreenSources] = deps.prompts.cell('core:screenSource');
  const screens = deps.platform.screenSources;
  if (screens) {
    const stop = screens.onRequest((sources) => setPendingScreenSources(sources));
    onCleanup(stop);
  }

  /**
   * Answer the outstanding request, and clear the prompt.
   *
   * An empty id is a cancellation, which is an answer — the page's `getDisplayMedia` rejects with
   * the same `NotAllowedError` it would get from closing a browser's own picker, and the call
   * module already reads that as 'cancelled' rather than as a fault.
   */
  function chooseScreenSource(sourceId: string): void {
    setPendingScreenSources([]);
    screens?.choose(sourceId);
  }
  const [pendingDestructive, setPendingDestructive] = deps.prompts.cell('core:destructivePrompt');
  /** Resolves the promise `requestDestructive` handed back. Null when no question is outstanding. */
  let answerDestructive: ((ok: boolean) => void) | null = null;

  function requestDestructive(path: string, args: unknown[]): Promise<boolean> {
    // A second question while one is open answers "no" to the first rather than losing it. Two
    // dialogs cannot both be on screen, and an unanswered promise would hang the first action's
    // `onFinally` forever.
    answerDestructive?.(false);
    const answer = new Promise<boolean>((resolve) => {
      answerDestructive = resolve;
    });
    setPendingDestructive({ path, ...describeDestructive(path, args) });
    return answer;
  }

  function settleDestructive(ok: boolean): void {
    const answer = answerDestructive;
    answerDestructive = null;
    setPendingDestructive(null);
    answer?.(ok);
  }

  /*
    Whether to join the space a stranger's template asked for. The same shape as the destructive
    prompt: one question at a time, a second answering the first "no", and the template's call held
    open until the person answers.
  */
  const [pendingJoin, setPendingJoin] = deps.prompts.cell('core:joinPrompt');
  let answerJoin: ((ok: boolean) => void) | null = null;

  function requestJoin(link: string): Promise<boolean> {
    answerJoin?.(false);
    const answer = new Promise<boolean>((resolve) => {
      answerJoin = resolve;
    });
    setPendingJoin({ space: sharedIdOf(link), link });
    return answer;
  }

  function settleJoin(ok: boolean): void {
    const answer = answerJoin;
    answerJoin = null;
    setPendingJoin(null);
    answer?.(ok);
  }

  /*
    Whether to leave a page a template's guard says holds unsaved work. The same shape again: one
    question at a time, a second answering the first "no" — the navigation it held is simply dropped —
    and the router's navigation held until the person answers.
  */
  const [pendingLeave, setPendingLeave] = deps.prompts.cell('core:leavePrompt');
  let answerLeave: ((ok: boolean) => void) | null = null;

  function requestLeave(message: string): Promise<boolean> {
    answerLeave?.(false);
    const answer = new Promise<boolean>((resolve) => {
      answerLeave = resolve;
    });
    setPendingLeave({ message });
    return answer;
  }

  function settleLeave(ok: boolean): void {
    const answer = answerLeave;
    answerLeave = null;
    setPendingLeave(null);
    answer?.(ok);
  }

  const members: Pick<
    ShellStore,
    | 'pendingJoin'
    | 'confirmJoin'
    | 'cancelJoin'
    | 'requestJoin'
    | 'pendingScreenSources'
    | 'chooseScreenSource'
    | 'pendingDestructive'
    | 'confirmDestructive'
    | 'cancelDestructive'
    | 'requestDestructive'
    | 'pendingLeave'
    | 'confirmLeave'
    | 'cancelLeave'
    | 'requestLeave'
  > = {
    pendingJoin,
    confirmJoin: () => settleJoin(true),
    cancelJoin: () => settleJoin(false),
    requestJoin,
    pendingScreenSources,
    chooseScreenSource,
    pendingDestructive,
    confirmDestructive: () => settleDestructive(true),
    cancelDestructive: () => settleDestructive(false),
    requestDestructive,
    pendingLeave,
    confirmLeave: () => settleLeave(true),
    cancelLeave: () => settleLeave(false),
    requestLeave,
  };
  return { members };
}

export type ShellPrompts = ReturnType<typeof createShellPrompts>;
