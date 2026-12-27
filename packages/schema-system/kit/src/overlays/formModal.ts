import type { LocalStateField, QueryStateField, SchemaNode, SchemaProp } from '@we/schema-shared';
import { expr } from '@we/schema-shared';

import type { Content } from '../types.ts';
import { discardGuard } from './discardGuard.ts';

export interface FormModalOptions {
  /** What decides whether it is showing — `{ $: 'local.composerOpen' }` or a store flag. */
  open: SchemaProp;
  /** How it is dismissed. The backdrop, the close button and Cancel all run it. */
  close: SchemaProp;
  title: Content;
  /** A muted line on the title's baseline, after it: where the thing will be made, say (`in October pilot`). */
  subtitle?: Content;
  /** `sm` for one or two fields, `md` (the default) for a form, `lg` for a workspace. */
  size?: 'sm' | 'md' | 'lg';
  /** A measure between the sizes, as CSS: a form laid out in rows of three cards wants its own. */
  maxWidth?: string;
  /**
   * The fields, in order — usually `field()` calls.
   *
   * They land in the modal's default slot, which is the only one that scrolls: a form that outgrows
   * the viewport scrolls its fields while its title and its Save button stay where they were. Six
   * of the forms this replaced scrolled the whole sheet instead, so on a laptop the Save button was
   * below the fold of a dialog that had no visible way to submit.
   */
  children: SchemaNode[];
  /**
   * State the form owns, declared on the modal itself.
   *
   * On the modal rather than on the page that opens it, because the modal is mounted only while
   * open — so the draft resets when it closes, for free. Every form that declared its drafts higher
   * up had to clear them by hand in `onSuccess`, and the ones that forgot re-opened holding what
   * was typed last time.
   */
  localState?: Record<string, LocalStateField>;
  /** Subscriptions the form needs — options for a picker, usually. Same reasoning as `localState`. */
  queries?: Record<string, QueryStateField>;
  submitLabel?: Content;
  /**
   * The action to run. Closing on success is added for you. A list runs in order and closes after its
   * last entry, so a form that changes a local and then decides whether it is done ends in an `$if`
   * whose `then` is where it closes.
   */
  submit: Record<string, unknown> | Record<string, unknown>[];
  /**
   * The precondition — what must be filled in before submitting means anything, as an expression
   * over the draft (`{ $: '!local.name' }`).
   *
   * Combined with the in-flight flag for you, so a caller writes what the *form* requires and never
   * has to remember to `$or` the spinner into it. Leave it out for a form with no precondition.
   *
   * Note this is the "no validation, just a precondition" shape, which is the right one whenever
   * nothing about the value is locally judgeable. A form with real `validate` rules wants the
   * touch-on-submit shape instead, and should stay hand-written — see the house form guidance.
   */
  disabled?: SchemaProp;
  cancelLabel?: Content;
  /**
   * Whether the footer has a Cancel. On by default. Off for a form whose submit saves nothing (it
   * opens an editor, say), where the close and the backdrop are already the way out and a second
   * button only competes with the one that matters.
   */
  cancel?: boolean;
  /**
   * A faint line at the footer's start, beside the buttons: what pressing the submit will do, such
   * as "Opens in the editor; nothing is saved until you press Save." Drawn after an eye.
   */
  note?: Content;
  /** A boolean `$local` to spin the submit button while the action runs. See `confirmModal`. */
  busyLocal?: string;
  /** An in-flight flag somebody else owns — `{ $: 'spaceStore.creatingSpace' }`. */
  busy?: SchemaProp;
  /**
   * Ask before a backdrop click or Escape throws the draft away — an expression that is true when
   * there is something worth keeping (`{ $: 'local.name || local.description' }`).
   *
   * Worth it on any form holding more than a word or two. Leave it off for a single-field one,
   * where the guard costs more attention than the field is worth. See `discardGuard`.
   */
  discardWhen?: SchemaProp;
}

/**
 * A titled form in a modal, saving through an action of the caller's choosing.
 *
 * ## Why this exists
 *
 * Ten of these were written out by hand, and they agreed about nothing they should have agreed
 * about. The title was `heading-md` four times, `heading-sm` twice, `subheading` once and a bare
 * `fontWeight: 'semibold'` three times. The button row was `gap: '200'`, `gap: '300'`, and
 * `gap: '300'` with a stray `mt: '200'`. Two of the ten used the header and footer slots — the
 * feature that keeps the Save button on screen — and eight did not. Six set no width at all, which
 * meant the sheet was as wide as its longest placeholder.
 *
 * None of that is a decision anybody made; it is ten people writing the same twenty lines. What
 * differs between the ten is the field list and the action, which is what this takes.
 *
 * ## What it does not cover
 *
 * A form with `validate` rules and a `$touch: '$all'` submit guard. That shape is deliberately
 * different — the button stays clickable and the errors appear on the click that was refused — and
 * folding both into one fragment would mean an option that silently rewires the submit button.
 * `CreateSpaceModal` is the one of those and stays hand-written.
 */
export function formModal(opts: FormModalOptions): SchemaNode {
  const busy = opts.busy ?? (opts.busyLocal ? { $: `local.${opts.busyLocal}` } : undefined);

  /*
    Close when the action succeeds — down each branch where the submit chooses between actions.

    `onSuccess` belongs to the handler that settles, and a `$if` is not one: it picks a branch and
    runs that, so a sibling `onSuccess` is read by nothing. Spreading onto the token therefore
    produced `{ $if: …, onSuccess: [close] }`, which typechecked, validated and silently never
    closed the modal — this fragment's whole promise, lost for every conditional submit. The one
    caller that had one closed anyway, because its author had written the same close into both
    branches by hand, which is the sort of accident that keeps a fault invisible.
  */
  /*
    Attach the close to whatever actually SETTLES, wherever that turns out to be.

    `onSuccess` waits for a promise, so it belongs on an `$invoke` and nowhere else. A `$if` picks
    a branch and runs it, so an `onSuccess` beside one is read by nothing: spreading onto the token
    gave `{ $if: …, onSuccess: [close] }`, which typechecked, validated and silently never closed
    the modal — this fragment's whole promise, lost for every conditional submit. The one caller
    that had one closed anyway, because its author had written the same close into both branches by
    hand, which is the sort of accident that keeps a fault invisible.

    A list runs in order, so appending the close there would fire it on dispatch rather than on
    success — losing the spinner, which is the thing the house guidance warns about. It goes on the
    last entry instead, recursively, and only falls back to appending where nothing in the branch
    can carry it.
  */
  const closing = (handler: unknown): unknown => {
    if (Array.isArray(handler)) {
      if (handler.length === 0) return [opts.close];
      const last = closing(handler[handler.length - 1]);
      return [...(handler as unknown[]).slice(0, -1), ...(Array.isArray(last) ? (last as unknown[]) : [last])];
    }
    if (!handler || typeof handler !== 'object') return [handler, opts.close];

    const token = handler as Record<string, unknown>;
    const branches = token.$if as { then?: unknown; else?: unknown } | undefined;
    if (branches) {
      return {
        ...token,
        $if: {
          ...branches,
          ...(branches.then !== undefined ? { then: closing(branches.then) } : {}),
          ...(branches.else !== undefined ? { else: closing(branches.else) } : {}),
        },
      };
    }
    // Only an action settles; anything else is run and done, so the close follows it.
    if (!('$invoke' in token)) return [token, opts.close];
    return { ...token, onSuccess: [opts.close, ...((token.onSuccess as unknown[]) ?? [])] };
  };

  const submitAction = closing(opts.submit) as Record<string, unknown> | Record<string, unknown>[];

  /*
    The spinner is cleared where the submit settles, by the same walk as the close: in `onFinally` of
    an action, after anything else, and down both branches of an `$if` — a branch it does not write
    included, since the press ends there too. An `onFinally` beside an `$if` is read by nothing, and
    left the button spinning, and disabled, for good.
  */
  const settled = (handler: unknown, after: unknown): unknown => {
    if (Array.isArray(handler)) {
      if (handler.length === 0) return [after];
      const last = settled(handler[handler.length - 1], after);
      return [...(handler as unknown[]).slice(0, -1), ...(Array.isArray(last) ? (last as unknown[]) : [last])];
    }
    if (!handler || typeof handler !== 'object') return [handler, after];
    const token = handler as Record<string, unknown>;
    const branches = token.$if as { then?: unknown; else?: unknown } | undefined;
    if (branches) {
      return {
        ...token,
        $if: { ...branches, then: settled(branches.then ?? [], after), else: settled(branches.else ?? [], after) },
      };
    }
    if (!('$invoke' in token)) return [token, after];
    const before = Array.isArray(token.onFinally) ? (token.onFinally as unknown[]) : [];
    return { ...token, onFinally: [...before, after] };
  };

  const busySubmit = opts.busyLocal ? settled(submitAction, { $setLocal: opts.busyLocal, value: false }) : null;
  const onClick = opts.busyLocal
    ? [
        { $setLocal: opts.busyLocal, value: true },
        ...(Array.isArray(busySubmit) ? (busySubmit as unknown[]) : [busySubmit]),
      ]
    : submitAction;

  /*
    The precondition and the spinner, combined here rather than at the call site.

    Written by hand this came out as `!local.name || local.creating`
    in one place and as a bare precondition in five others — which leaves the submit button live
    during its own save, so a second click starts a second one.
  */
  const disabled =
    opts.disabled !== undefined && busy !== undefined ? expr`${opts.disabled} || ${busy}` : (opts.disabled ?? busy);

  // The guard replaces `close`, adds a flag to the modal's own state, and mounts a confirmation
  // among its children — see `discardGuard` for why all three positions are needed.
  const guard = opts.discardWhen !== undefined ? discardGuard({ dirty: opts.discardWhen, close: opts.close }) : null;
  const localState = { ...opts.localState, ...guard?.localState };

  return {
    // Mounted only while open, rather than hidden — which is what resets the draft between uses.
    type: '$if',
    props: {
      condition: opts.open,
      then: {
        type: 'we-modal',
        props: {
          size: opts.size ?? 'md',
          ...(opts.maxWidth !== undefined && { maxWidth: opts.maxWidth }),
          close: guard?.close ?? opts.close,
        },
        ...(Object.keys(localState).length > 0 && { $localState: localState }),
        ...(opts.queries && { $queries: opts.queries }),
        children: [
          opts.subtitle === undefined
            ? { type: 'we-text', slot: 'header', props: { variant: 'heading-md' }, children: [opts.title] }
            : {
                type: 'Row',
                slot: 'header',
                // As tall as the close button at its end, with the words at its foot.
                props: { ay: 'end', minWidth: '0', minHeight: 'var(--we-size-850)' },
                children: [
                  {
                    type: 'Row',
                    props: {
                      /* pinned: no family: the title and where it acts, a word apart */ gap: '250',
                      ay: 'baseline',
                      wrap: true,
                      minWidth: '0',
                    },
                    children: [
                      // At the sheet heading's size, as the Add a view sheet draws its own title and where.
                      { type: 'we-text', props: { variant: 'heading', fontSize: '500' }, children: [opts.title] },
                      { type: 'we-text', props: { fontSize: '150', color: 'text-muted' }, children: [opts.subtitle] },
                    ],
                  },
                ],
              },
          ...opts.children,
          ...(guard ? [guard.node] : []),
          {
            type: 'Row',
            slot: 'footer',
            props: {
              ax: 'end',
              ay: 'center',
              gap: '300',
              // A footer that says what the submit does is ruled off from the form, so the line reads as the button's.
              ...(opts.note !== undefined && { pt: '350', borderTop: '1px solid border' }),
            },
            children: [
              ...(opts.note === undefined
                ? []
                : [
                    {
                      type: 'Row',
                      props: { gap: 'tight', ay: 'center', flex: '1', minWidth: '0', color: 'text-faint' },
                      children: [
                        { type: 'we-icon', props: { name: 'eye', size: '350' } },
                        { type: 'we-text', props: { variant: 'footnote', color: 'text-faint' }, children: [opts.note] },
                      ],
                    },
                  ]),
              ...(opts.cancel === false
                ? []
                : [
                    {
                      type: 'we-button',
                      // Guarded like the backdrop when there is a guard — one way out of the modal, not
                      // two that disagree about whether the draft matters.
                      props: { variant: 'soft', onClick: guard?.close ?? opts.close },
                      children: [opts.cancelLabel ?? 'Cancel'],
                    },
                  ]),
              {
                type: 'we-button',
                props: {
                  variant: 'solid',
                  ...(busy !== undefined && { loading: busy }),
                  ...(disabled !== undefined && { disabled }),
                  onClick,
                },
                children: [opts.submitLabel ?? 'Save'],
              },
            ],
          },
        ],
      },
    },
  };
}
