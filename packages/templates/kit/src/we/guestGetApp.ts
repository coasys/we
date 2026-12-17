/**
 * The pointer a guest on the web is given to the desktop or phone app.
 *
 * A guest identity is an account on one host, made by the link they followed, and the browser holds
 * no key of its own. An identity that lasts, and is the same on all of a person's devices, lives only
 * in the app. The guest identity cannot be moved into it, so the words here never say that the
 * guest's posts move: they say what the app gives.
 *
 * The address comes from the deployment's seed (`appDownloadUrl`), read as `weApp.session.appDownloadUrl`.
 * Without one the sentence still says to get the app, and no link is drawn.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

/**
 * The one sentence, in both sign-out questions and the quiet line in Settings. With a link below it, it
 * says what the app gives and the link says what to do; without one, the sentence says both.
 */
export const GUEST_GET_APP_SENTENCE: SchemaProp = {
  $: "weApp.session.appDownloadUrl ? 'An identity of your own, on all your devices, comes with the app.' : `To have an identity of your own on all your devices, get the ${appearance.brand.name} app.`",
};

/** The link's text. */
export const GUEST_GET_APP_LABEL: SchemaProp = { $: '`Get the ${appearance.brand.name} app`' };

/** The link, opening the download address in a new tab; nothing when the seed names none. */
export const guestGetAppLink: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.session.appDownloadUrl' },
    then: {
      type: 'we-link',
      props: { href: { $: 'weApp.session.appDownloadUrl' }, target: '_blank', rel: 'noopener noreferrer' },
      children: [GUEST_GET_APP_LABEL],
    },
  },
};

/** What the guest's sign-out questions add: the sentence, then the link when there is one. */
export const guestGetAppNote: SchemaNode = {
  type: 'Column',
  props: { gap: '200' },
  children: [{ type: 'we-text', props: { color: 'text-muted' }, children: [GUEST_GET_APP_SENTENCE] }, guestGetAppLink],
};
