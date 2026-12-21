/**
 * WE's profile page: yours, and anyone else's you open. Its cover (yours, or a glow seeded from the
 * person's id), their picture standing on its lower edge, their name and handle, what they say about
 * themselves and where they are, the spaces they are in that you can see, and beside it, who sees
 * what and how to reach them.
 *
 * WE's own. An app that draws a member's page (the kit's `profilePage`) keeps it as it is; this reads
 * the same profile and writes the pictures through the same action (`identity.setOwnProfileImage`).
 *
 * ## Yours, and editing it
 *
 * Bound by `$agent` to the person the address names (`navigation.params.did`), else to you. Your
 * name, handle, bio and place are edited in one place, the form in Settings → Account: Edit profile
 * opens the settings panel there with the form open. Your cover and picture change where they are.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import type { Content } from '@we/template-kit';

import { panelCard, words } from '../spaces/panelParts.ts';

/** The profile shown, as `$agent` binds it. */
const P = 'person';
const p = (field: string) => `${P}.${field}`;
/** It is yours. */
const MINE = `${p('did')} == me.did || indexOf(identity.ownDids, ${p('did')}) >= 0`;

/** The spaces you are in: theirs too, where it is somebody else's, is not something a profile says. */
const SPACES = "filter(shell.spaces, { kind: ['shared'] })";

/** A space's tile, in its own colour. */
const spaceTile = (size: string): SchemaNode => ({
  type: 'we-avatar',
  props: {
    image: { $: 'space.avatar' },
    initials: { $: 'space.name' },
    hash: { $: 'space.id' },
    hue: { $: 'space.hue' },
    size,
    shape: 'tile',
    fill: 'vivid',
    flexShrink: '0',
  },
});

/** A side card's small heading: "WHO SEES THIS", "REACH ME". */
const sideHead = (label: Content): SchemaNode => words([label], { variant: 'overline', color: 'text-muted' });

/** A line of the side's "Reach me": its glyph, its words, and where it is a button, a press. */
function reachRow(icon: string, label: Content, onClick: SchemaProp, tone?: string, divided = true): SchemaNode {
  return {
    type: 'we-button',
    props: {
      variant: 'bare',
      gap: 'related',
      ax: 'start',
      ay: 'center',
      width: '100%',
      py: 'item',
      borderTop: divided ? '1px solid border' : '0',
      color: tone ?? 'text',
      onClick,
    },
    children: [
      { type: 'we-icon', props: { name: icon, size: 'xs' } },
      words([label], { fontSize: '200', flex: '1', color: tone ?? 'text' }),
    ],
  };
}

// ─── The cover and the header ────────────────────────────────────────────────

const COVER_BG = { $: `${p('coverImage')} ? ${p('coverImage')} : seededCover(${p('did')})` };

/** The cover: yours to change, the camera under the pointer; anyone else's to look at. */
const cover: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: MINE },
    then: {
      type: 'EditableImage',
      props: {
        src: { $: p('coverImage') },
        alt: 'Cover image',
        fit: 'cover',
        width: '100%',
        height: '220px',
        aspect: 4 / 1,
        affordance: 'camera',
        uploadLabel: 'Change cover',
        editLabel: 'Change cover',
        bgImage: COVER_BG,
        bgFit: 'cover',
        onImageChange: { $invoke: 'identity.setOwnProfileImage', args: ['coverImage', { $: 'arg' }] },
        onImageRemove: { $invoke: 'identity.setOwnProfileImage', args: ['coverImage', null] },
      },
    },
    else: { type: 'Column', props: { width: '100%', height: '220px', bgImage: COVER_BG, bgFit: 'cover' } },
  },
};

/** Their picture, or their initials on their colour: the same disc whoever's it is. */
const disc: SchemaNode = {
  type: 'we-avatar',
  props: {
    size: '3000',
    image: { $: p('avatar') },
    initials: { $: p('name') },
    hash: { $: p('did') },
    ringWidth: '4px',
    ringColor: 'page',
  },
};

/**
 * Their picture. Yours shows the camera under the pointer, and until you add a photo, your initials stand in
 * the control where its empty placeholder would.
 */
const picture: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: MINE },
    then: {
      type: 'EditableImage',
      props: {
        src: { $: p('avatar') },
        alt: 'Profile picture',
        fit: 'cover',
        width: '120px',
        height: '120px',
        flexShrink: '0',
        r: 'avatar',
        bg: 'transparent',
        affordance: 'camera',
        ring: '0 0 0 4px var(--we-role-page)',
        uploadLabel: 'Add photo',
        editLabel: 'Change photo',
        onImageChange: { $invoke: 'identity.setOwnProfileImage', args: ['avatar', { $: 'arg' }] },
        onImageRemove: { $invoke: 'identity.setOwnProfileImage', args: ['avatar', null] },
      },
      children: [disc],
    },
    else: disc,
  },
};

/** Its address in WE, for Copy link. */
const LINK = `'we://profile/' + ${p('did')}`;

const copyLink: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'outline',
    gap: '150',
    onClick: { $invoke: 'weApp.chrome.copy', args: [{ $: LINK }, 'Link copied'] },
  },
  children: [{ type: 'we-icon', props: { name: 'link', size: 'xs' } }, 'Copy link'],
};

/** What the header's end offers: yours, Copy link and Edit profile (the form in Settings → Account); theirs, Message. */
const headerActions: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', ay: 'center', flexShrink: '0', wrap: true, ml: 'auto' },
  children: [
    copyLink,
    {
      type: '$if',
      props: {
        condition: { $: MINE },
        then: {
          type: 'we-button',
          props: {
            variant: 'solid',
            gap: '150',
            onClick: { $invoke: 'shell.openAppSettings', args: ['/account?edit=profile'] },
          },
          children: [{ type: 'we-icon', props: { name: 'pencil-simple', size: 'xs' } }, 'Edit profile'],
        },
        else: {
          type: 'we-button',
          props: {
            variant: 'solid',
            gap: '150',
            onClick: [
              { $invoke: 'weApp.messages.startDirect', args: [{ $: p('did') }] },
              { $invoke: 'shell.openView', args: ['messages'] },
            ],
          },
          children: [{ type: 'we-icon', props: { name: 'chat-circle', size: 'xs' } }, 'Message'],
        },
      },
    },
  ],
};

/** Their name and handle. */
const nameBlock: SchemaNode = {
  type: 'Column',
  props: { gap: '0', flex: '1', minWidth: '0' },
  children: [
    words([{ $: p('name') }], { fontSize: '600', fontWeight: 'medium', truncate: true }),
    words([{ $: `${p('handle')} ? '@' + ${p('handle')} : ''` }], { fontSize: '200', color: 'text-muted' }),
  ],
};

const header: SchemaNode = {
  type: 'Row',
  props: { gap: 'group', ay: 'end', wrap: true, width: '100%', minWidth: '0' },
  // Only the picture stands over the cover's lower edge; the name sits below it.
  children: [{ type: 'Column', props: { flexShrink: '0', mt: '-950' }, children: [picture] }, nameBlock, headerActions],
};

// ─── The main column ─────────────────────────────────────────────────────────

/** Where they are, as a line under the bio. */
const PLACE = `${p('location.city')} ? ${p('location.city')} + (${p('location.country')} ? ', ' + ${p('location.country')} : '') : (${p('location.country')} ?? '')`;

const about: SchemaNode = {
  type: 'Column',
  props: { gap: 'related', width: '100%' },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: p('bio') },
        then: words([{ $: p('bio') }], { fontSize: '300', lineHeight: '1.55' }),
        else: {
          type: '$if',
          props: {
            condition: { $: MINE },
            then: words(['Nothing about you yet. Edit profile to say something.'], { color: 'text-muted' }),
          },
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: `${p('location.city')} || ${p('location.country')}` },
        then: {
          type: 'Row',
          props: { gap: 'tight', ay: 'center', color: 'text-muted' },
          children: [
            { type: 'we-icon', props: { name: 'map-pin', size: 'xs' } },
            words([{ $: PLACE }], { fontSize: '100', color: 'text-muted' }),
          ],
        },
      },
    },
  ],
};

/** A space as a card: its cover, its tile standing on the cover's edge, its name and your part in it. */
const spaceCard: SchemaNode = {
  type: 'Column',
  props: {
    role: 'button',
    tabindex: 0,
    cursor: 'pointer',
    onClick: { $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.id' }] },
    r: 'surface',
    overflow: 'hidden',
    border: '1px solid border',
    bg: 'surface',
    hoverProps: { borderColor: 'border-hover' },
    transition: 'border-color 150',
    minWidth: '0',
  },
  children: [
    {
      type: 'Column',
      props: {
        height: '56px',
        bgImage: { $: 'space.coverImage ? space.coverImage : seededCover(space.id, space.hue)' },
        bgFit: 'cover',
      },
    },
    {
      type: 'Column',
      props: { gap: 'related', p: '300', mt: '-500', minWidth: '0' },
      children: [
        spaceTile('700'),
        {
          type: 'Column',
          props: { gap: '0', minWidth: '0' },
          children: [
            words([{ $: 'space.name' }], { fontSize: '200', fontWeight: 'medium', truncate: true }),
            {
              type: '$if',
              props: {
                condition: { $: `(${MINE}) && space.canAdminister` },
                then: words(['Admin'], { fontSize: '100', color: 'accent-text' }),
              },
            },
          ],
        },
      ],
    },
  ],
};

/** The spaces on the page: yours; on someone else's, nothing a profile can know is shared yet. */
const spacesSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `(${MINE}) && count(${SPACES}) > 0` },
    then: {
      type: 'Column',
      props: { gap: 'related', width: '100%' },
      children: [
        words(['Spaces'], { variant: 'overline', color: 'text-muted', tag: 'h2' }),
        {
          type: 'Grid',
          props: { minChildWidth: '140px', gap: 'related', width: '100%' },
          children: [{ type: '$each', props: { items: { $: SPACES }, as: 'space' }, children: [spaceCard] }],
        },
      ],
    },
  },
};

// ─── The side ────────────────────────────────────────────────────────────────

const whoSees: SchemaNode = panelCard({
  children: [
    sideHead('Who sees this'),
    words(
      [
        'Your name, picture and bio show to people in your spaces and on your messages. Where you are shows only where a space asks for it.',
      ],
      { fontSize: '100', color: 'text-muted', lineHeight: '1.5' },
    ),
  ],
});

const MENTION = `${p('handle')} ? 'Mention as @' + ${p('handle')} : ''`;

const reachMe: SchemaNode = panelCard({
  children: [
    sideHead({ $: `(${MINE}) ? 'Reach me' : 'Reach ' + (${p('firstName')} ? ${p('firstName')} : ${p('name')})` }),
    {
      type: 'Column',
      props: { gap: '0', width: '100%' },
      children: [
        reachRow(
          'chat-circle',
          'Message',
          [
            { $invoke: 'weApp.messages.startDirect', args: [{ $: p('did') }] },
            { $invoke: 'shell.openView', args: ['messages'] },
          ],
          undefined,
          false,
        ),
        {
          type: '$if',
          props: {
            condition: { $: p('handle') },
            then: reachRow(
              'at',
              { $: MENTION },
              {
                $invoke: 'weApp.chrome.copy',
                args: [{ $: `'@' + ${p('handle')}` }, 'Handle copied'],
              },
            ),
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: `!(${MINE})` },
            then: reachRow(
              'prohibit',
              'Block',
              { $invoke: 'weApp.messages.block', args: [{ $: p('did') }] },
              'danger-text',
            ),
          },
        },
      ],
    },
  ],
});

const side: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', flex: '1 1 16rem', minWidth: '0', maxWidth: '20rem' },
  children: [{ type: '$if', props: { condition: { $: MINE }, then: whoSees } }, reachMe],
};

// ─── The page ────────────────────────────────────────────────────────────────

export const weProfileBody: SchemaNode = {
  type: 'Column',
  props: { width: '100%', minHeight: '100%', bg: 'page', ax: 'center', overflowY: 'auto' },

  children: [
    { type: 'Column', props: { position: 'relative', width: '100%' }, children: [cover] },
    {
      type: 'Column',
      // Positioned, so the picture standing over the cover's lower edge is drawn above it.
      props: {
        position: 'relative',
        gap: 'group',
        width: '100%',
        maxWidth: '62rem',
        px: 'gutter',
        pt: 'item',
        pb: '700',
      },
      children: [
        header,
        {
          type: 'Row',
          props: { gap: 'group', wrap: true, ay: 'start', width: '100%' },
          children: [
            {
              type: 'Column',
              props: { gap: 'group', flex: '2 1 24rem', minWidth: '0' },
              children: [about, spacesSection],
            },
            side,
          ],
        },
      ],
    },
  ],
};
