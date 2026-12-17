import type { SchemaNode } from '@we/schema-shared';
import { confirmModal } from '@we/template-kit';

/**
 * LeavePrompt — the host's own question before a navigation away from unsaved work.
 *
 * A template marks the work it would lose with a node's `leaveGuard`: a form's draft lives in that
 * node's `$localState`, and locals die with the node, so a route change takes the half-typed form
 * with it. While a guard says there is something to lose, the router holds the navigation and raises
 * this. The host's, in chrome the template cannot restyle, word or answer, for the destructive
 * prompt's reason: a template that could draw or answer the question could also quietly make it go
 * away, and the person is the one whose typing is at stake.
 *
 * The guard may say what is at stake (`leaveGuard.message`); without it the prompt says it itself.
 * Staying is the safe answer, so it is the one every way of dismissing the dialog lands on.
 */
export const leavePrompt: SchemaNode = confirmModal({
  open: { $: 'weApp.chrome.pendingLeave' },
  // Dismissing is staying. The backdrop, Escape, the close button and Stay all land here, and the
  // held navigation is dropped rather than left hanging.
  close: { $invoke: 'weApp.chrome.cancelLeave' },
  title: 'Leave this page?',
  body: {
    $: "weApp.chrome.pendingLeave.message ? weApp.chrome.pendingLeave.message : 'What you have typed here will be lost.'",
  },
  cancelLabel: 'Stay',
  confirmLabel: 'Leave',
  confirm: { $invoke: 'weApp.chrome.confirmLeave' },
});
