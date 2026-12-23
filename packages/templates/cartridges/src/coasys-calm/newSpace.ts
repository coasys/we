import type { SchemaNode } from '@we/schema-shared';
import { discardGuard } from '@we/template-kit';

import { col, muted, row, text } from './parts.ts';

/**
 * The sheet "+ new or join" opens: two cards side by side, one to start a space and one to join a
 * space somebody invited you to. It is the cartridge's `createSpace` part — the host mounts it where
 * it mounts its own create form, gated on `weApp.chrome.createSpaceOpen` — so it opens from the
 * holarchy, the space's bar and anywhere else the host asks to make a space.
 *
 * Starting uses WE's own create (`weApp.spaces.createSpace`), with the kind of group as the social
 * DNA the space begins with (one of the registry's, or none for a blank space). When the person is in
 * a space, the new one is put inside it only if they turn "Inside" on (`weApp.spaces.putSpaceInside`):
 * it starts off, because the sheet makes a hidden space and being inside shows the space's name,
 * picture and description to everyone in the parent, and lets them join it. A footnote says so while
 * it is on.
 * Joining uses `navigation.joinSpace`, which asks the person before it joins. Scanning a code is the
 * one thing it does not do: no host can read one yet.
 */

const close = { $invoke: 'weApp.chrome.setCreateSpaceOpen', args: [false] };

const IN_SPACE = "navigation.segments[0] == 'space'";
/** The row id of the space on screen, or '' where there is none. */
const HERE = `(${IN_SPACE} ? shell.holarchy.current : '')`;
/** The social DNA the chosen kind starts the space with: the app's own until one is chosen, none for 'blank'. */
const DNA = "(local.kind == 'blank' ? [] : (local.kind ? [local.kind] : weApp.spaces.defaultSocialDna))";

const eyebrow = (label: string): SchemaNode =>
  text(label, { variant: 'footnote', fontWeight: 'bold', color: 'accent-text', textTransform: 'uppercase' });

const startCard: SchemaNode = col(
  { gap: 'peers', flex: '1', minWidth: '280px', p: '400', border: '1px solid border', r: 'lg', bg: 'surface' },
  eyebrow('Start a space'),
  text('Make a place for your group', { variant: 'heading-md' }),
  {
    type: 'we-input',
    props: {
      width: '100%',
      placeholder: 'Name',
      value: { $: 'local.name' },
      onInput: { $setLocal: 'name', value: { $: 'event.detail' } },
    },
  },
  {
    type: 'we-input',
    props: {
      width: '100%',
      placeholder: 'What is it for?',
      value: { $: 'local.description' },
      onInput: { $setLocal: 'description', value: { $: 'event.detail' } },
    },
  },
  eyebrow('Kind of group'),
  {
    type: 'Row',
    props: { gap: 'related', wrap: true },
    children: [
      {
        type: '$each',
        props: { items: { $: 'weApp.spaces.socialDna' }, as: 'dna' },
        children: [
          {
            type: 'we-button',
            props: {
              variant: 'outline',
              size: 'sm',
              pressed: { $: `indexOf(${DNA}, dna.id) >= 0` },
              onClick: { $setLocal: 'kind', value: { $: 'dna.id' } },
            },
            children: [{ $: 'dna.name' }],
          },
        ],
      },
      {
        type: 'we-button',
        props: {
          variant: 'outline',
          size: 'sm',
          pressed: { $: "local.kind == 'blank'" },
          onClick: { $setLocal: 'kind', value: 'blank' },
        },
        children: ['Blank'],
      },
    ],
  },
  {
    type: '$if',
    props: {
      condition: { $: `${HERE} != ''` },
      then: col(
        { gap: 'related' },
        row({ gap: 'related' }, muted('Inside'), {
          type: 'we-button',
          props: {
            variant: 'soft',
            size: 'sm',
            pressed: { $: 'local.inside' },
            label: 'Start it inside this space',
            onClick: { $setLocal: 'inside', value: { $: '!local.inside' } },
          },
          children: [{ $: 'spaceSettings.currentSpace.name' }],
        }),
        {
          type: '$if',
          props: {
            condition: { $: 'local.inside' },
            then: muted(
              {
                // Double-quoted inside the expression, so the apostrophe needs no escape.
                $: `'Everyone in ' + spaceSettings.currentSpace.name + " will see this space's name, picture and description, and can join it."`,
              },
              { variant: 'footnote' },
            ),
          },
        },
      ),
    },
  },
  {
    type: 'Row',
    props: { ax: 'end' },
    children: [
      {
        type: 'we-button',
        props: {
          text: 'Start space',
          loading: { $: 'local.submitting' },
          disabled: { $: '!local.name || local.submitting' },
          onClick: [
            { $setLocal: 'submitting', value: true },
            {
              $invoke: 'weApp.spaces.createSpace',
              args: [
                { $: 'local.name' },
                { $: 'local.description' },
                'shared',
                'hidden',
                null,
                null,
                null,
                { $: 'weApp.spaces.defaultSharing' },
                '',
                { $: DNA },
              ],
              onSuccess: [
                {
                  $if: {
                    condition: { $: `local.inside && ${HERE} != ''` },
                    then: { $invoke: 'weApp.spaces.putSpaceInside', args: [{ $: 'result' }, { $: HERE }] },
                  },
                },
                close,
                { $invoke: 'navigation.navigateToSpace', args: [{ $: 'result' }] },
              ],
              onFinally: [{ $setLocal: 'submitting', value: false }],
            },
          ],
        },
      },
    ],
  },
);

const joinCard: SchemaNode = col(
  { gap: 'peers', flex: '1', minWidth: '280px', p: '400', border: '1px solid border', r: 'lg', bg: 'surface' },
  eyebrow('Join a space'),
  text('Someone invited you?', { variant: 'heading-md' }),
  {
    type: 'we-input',
    props: {
      width: '100%',
      placeholder: 'Paste the link here',
      value: { $: 'local.link' },
      onInput: { $setLocal: 'link', value: { $: 'event.detail' } },
    },
  },
  {
    type: '$if',
    props: {
      condition: { $: 'weApp.spaces.joinError' },
      then: {
        type: 'we-alert',
        props: { variant: 'soft', tone: 'danger' },
        children: [{ $: 'weApp.spaces.joinError.message' }],
      },
    },
  },
  muted('Scanning a code is not available in this app yet; paste the link the code holds.', { variant: 'footnote' }),
  {
    type: 'Row',
    props: { ax: 'end' },
    children: [
      {
        type: 'we-button',
        props: {
          text: 'Join space',
          loading: { $: 'weApp.spaces.joiningSpace' },
          disabled: { $: '!local.link || weApp.spaces.joiningSpace' },
          // The host asks the person before it joins, and goes to the space once they have agreed.
          onClick: [{ $invoke: 'navigation.joinSpace', args: [{ $: 'local.link' }], onSuccess: [close] }],
        },
      },
    ],
  },
);

/*
  Escape and a click on the backdrop close the sheet, and the sheet is unmounted with what was typed in it, as WE's
  own create-space form is (`CreateSpaceDialog.schema.ts`): so they ask first, but only when there is something to
  lose. A link the host filled in is not the person's work, so only one they changed counts. The buttons that finish
  the job close with `close`, unasked.
*/
const guard = discardGuard({
  dirty: {
    $: "local.name || local.description || (local.link && local.link != (weApp.chrome.joinSpaceLink ?? ''))",
  },
  close,
  title: 'Discard this?',
  body: 'What you have typed here will be lost. Nothing has been created or joined yet.',
  discardLabel: 'Discard',
});

/** The two-card sheet, as the cartridge's `createSpace`. */
export const newSpaceSheet: SchemaNode = {
  type: 'we-modal',
  // The holarchy stays behind the sheet, faded: the modal's backdrop is a light wash of the page, not a dark scrim.
  props: {
    size: 'lg',
    close: guard.close,
    // The sheet is its two cards, floating on the faded holarchy: no frame of its own, and a light wash behind.
    styles: {
      '--we-theme-modal__backdrop-fill': 'color-mix(in srgb, var(--we-role-page) 35%, transparent)',
      '--we-modal-sized-fill': 'transparent',
    },
  },
  $localState: {
    name: { type: 'string', initial: '' },
    description: { type: 'string', initial: '' },
    kind: { type: 'string', initial: '' },
    inside: { type: 'boolean', initial: false },
    submitting: { type: 'boolean', initial: false },
    link: { type: 'string', initial: { $: 'weApp.chrome.joinSpaceLink' } },
    ...guard.localState,
  },
  children: [
    { type: 'we-text', props: { variant: 'heading-md' }, slot: 'header', children: ['New space'] },
    { type: 'Row', props: { gap: 'group', wrap: true, ay: 'stretch' }, children: [startCard, joinCard] },
    guard.node,
  ],
};
