import type { SchemaNode } from '@we/schema-shared';
import { confirmModal } from '@we/template-kit';

/**
 * JoinPrompt — the host's own question before a space a template asked to join.
 *
 * A template may ask to join a space (`navigation.joinSpace`); the person decides. Joining tells the
 * space's members who they are, and a space template, or an installed app, is a stranger's work: one
 * that could join on somebody's behalf could add them to a stranger's space without a word. So the
 * tier boundary holds the call and raises this, in chrome the template cannot restyle, word or answer
 * — the same arrangement as the destructive prompt. Nothing changes until the person agrees, and a
 * refusal answers the template as a blocked action does.
 *
 * WE's own join dialog and the marketplace join on the press of WE's own button, through the chrome
 * bag, and are never asked twice.
 */
export const joinPrompt: SchemaNode = confirmModal({
  open: { $: 'weApp.chrome.pendingJoin' },
  // Dismissing is declining, as for the destructive prompt.
  close: { $invoke: 'weApp.chrome.cancelJoin' },
  title: 'Join this space?',
  body: {
    $: '`Joining ${weApp.chrome.pendingJoin.space} shares who you are — your name, your picture and what you post — with the people in it.`',
  },
  // The link as the template gave it, so a reader can tell what was asked for.
  detail: { $: 'weApp.chrome.pendingJoin.link' },
  confirmLabel: 'Join',
  confirm: { $invoke: 'weApp.chrome.confirmJoin' },
  cancelLabel: 'Not now',
});
