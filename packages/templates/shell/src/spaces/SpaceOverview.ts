/**
 * The space panel's overview: the space itself, as one area of the panel, the first tile on its hub.
 *
 * The space's cover and picture, its name and what it says about itself (changed in place by
 * whoever runs it), how sync is going, the invite with its guest link, who is in it at a glance and
 * what it runs on, what the person hears from it, where it shows up, and at the foot, leaving. There
 * is no separate About page: what one held is here.
 *
 * The summary's lines open the areas they summarise, and the sync line opens Advanced.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { type Content, MEMBERS, spaceImageChange, spaceImageRemove } from '@we/template-kit';

import { onSpace } from './onSpace.ts';
import { cardRow, fold, panelCard, tileIcon, words } from './panelParts.ts';
import { spaceNotificationsJustForYou } from './SpaceNotifications.ts';
import { isListed, locationEditor } from './SpaceSettings.ts';

/** What the overview needs from the hub around it: how to open an area, and what each line says. */
export interface OverviewOptions {
  /** The press that opens the area `key`. */
  goTo: (key: string) => SchemaProp;
  /** Each area's line under its name, as an expression: `live` from the hub's areas. */
  live: Record<string, string>;
  /** Leaving or deleting the space, and saving it as a file: the fold at the foot. */
  leave: SchemaNode;
}

const ADMIN = 'space.canAdminister';
const SHARED = "space.kind == 'shared'";
const SYNC = 'weApp.spaces.spaceSync[space.id]';
const INVITE = 'weApp.spaces.spaceInvites[space.id]';
const VIEWS_ON = 'filter(weApp.spaces.spaceFeatures[space.id].views, { enabled: true })';
const SYNC_TONE = `(${SYNC}.light == 'synced' ? 'success' : (${SYNC}.light == 'failed' ? 'danger' : 'warning'))`;

/** A quiet pill under the description: how the space is shared, listed, where it is. */
function fact(icon: SchemaProp, label: Content): SchemaNode {
  return {
    type: 'Row',
    props: {
      gap: '0.3125rem',
      ay: 'center',
      px: '0.5625rem',
      py: '3px',
      r: 'pill',
      bg: 'item-hover',
      color: 'text-muted',
    },
    children: [
      { type: 'we-icon', props: { name: icon, size: '325' } },
      words([label], { fontSize: '100', whiteSpace: 'nowrap' }),
    ],
  };
}

/** The space's picture, or its letters on its colour: the tile the rail draws, larger. */
const spaceTile: SchemaNode = {
  type: 'we-avatar',
  props: {
    image: { $: 'space.avatar' },
    initials: { $: 'space.name' },
    hash: { $: 'space.id' },
    // The colour the space chose, else the one its id gives it.
    hue: { $: 'space.hue' },
    size: 'xl',
    shape: 'tile',
    fill: 'vivid',
  },
};

/** A space with no cover wears one drawn from its id, in its tile's hue. See `seededCover`. */
const NO_COVER = 'seededCover(spaceSettings.currentSpace.id, spaceSettings.currentSpace.hue)';

/**
 * The space's colour, for whoever runs it: a disc in it beside the picture, opening WE's colour
 * picker. Only the hue of what is picked is kept; it colours the tile and the cover wherever no
 * picture has been uploaded, so the sidebar's tile follows too.
 */
const colourButton: SchemaNode = {
  type: 'we-color-picker',
  props: {
    name: 'Colour',
    value: { $: "'oklch(0.62 0.16 ' + (space.hue ?? seededHue(space.id)) + ')'" },
    styles: { '--we-color-picker-swatch': '24px', '--we-color-picker-radius': '50%' },
    flexShrink: '0',
    onChange: onSpace('setSpaceHue', 'hue: hueOf(event.detail)'),
  },
};

/**
 * The cover, and the picture standing on its lower edge. Whoever runs the space changes either by
 * pressing it: each dims to a camera under the pointer. Everyone else sees them.
 */
const pictures: SchemaNode[] = [
  {
    type: '$if',
    props: {
      condition: { $: ADMIN },
      then: {
        type: 'EditableImage',
        props: {
          src: { $: 'spaceSettings.currentSpace.coverImage' },
          alt: 'Cover picture',
          fit: 'cover',
          width: '100%',
          height: '96px',
          aspect: 4,
          r: '0',
          bgImage: { $: NO_COVER },
          affordance: 'camera',
          editLabel: 'Change picture',
          uploadLabel: 'Add a cover',
          onImageChange: spaceImageChange('coverImage'),
          onImageRemove: spaceImageRemove('coverImage'),
          cropTitle: 'Cover',
          saveLabel: 'Save cover',
        },
      },
      else: {
        type: 'Column',
        props: {
          height: '96px',
          bgImage: {
            $: `spaceSettings.currentSpace.coverImage ? spaceSettings.currentSpace.coverImage : ${NO_COVER}`,
          },
          bgFit: 'cover',
        },
      },
    },
  },
  {
    type: 'Row',
    // The colour button stands at the foot of the picture, clear of the cover above it.
    props: { px: 'gutter', mt: '-500', position: 'relative', gap: 'related', ay: 'end' },
    children: [
      {
        type: '$if',
        props: {
          condition: { $: ADMIN },
          then: {
            type: 'EditableImage',
            props: {
              src: { $: 'space.avatar' },
              alt: 'Space picture',
              fit: 'cover',
              width: '4rem',
              height: '4rem',
              r: '650',
              bg: 'transparent',
              ring: '0 0 0 4px var(--we-role-surface)',
              // The camera under the pointer: "Add a picture" does not fit inside 64px. See `affordance`.
              affordance: 'camera',
              editLabel: 'Change the space picture',
              uploadLabel: 'Add a space picture',
              onImageChange: spaceImageChange('avatar'),
              onImageRemove: spaceImageRemove('avatar'),
              // The crop step frames it in the tile's own shape, and shows it where it is drawn.
              cropTitle: 'Space picture',
              cropFrameRadius: 0.28,
              cropPreviews: [
                { width: 64, height: 64, label: 'Space panel' },
                { width: 40, height: 40, label: 'Sidebar' },
                { width: 24, height: 24, label: 'In a list' },
              ],
            },
            // Its letters on its colour until it has a picture.
            children: [spaceTile],
          },
          else: {
            type: 'Column',
            props: { r: '650', ring: '0 0 0 4px var(--we-role-surface)' },
            children: [spaceTile],
          },
        },
      },
      { type: '$if', props: { condition: { $: ADMIN }, then: colourButton } },
    ],
  },
];

/** The name and the pencil that opens it for changing, for whoever runs the space. */
const nameLine: SchemaNode = {
  type: 'Row',
  props: { gap: 'tight', ay: 'center', minWidth: '0' },
  children: [
    words([{ $: 'space.name' }], { fontSize: '500', fontWeight: 'medium', tag: 'h2', truncate: true }),
    {
      type: '$if',
      props: {
        condition: { $: `${ADMIN} && !local.editingAbout` },
        then: {
          type: 'we-tooltip',
          props: { content: 'Change the name and description' },
          children: [
            {
              type: 'we-button',
              props: {
                variant: 'ghost',
                size: 'sm',
                square: true,
                label: 'Change the name and description',
                color: 'text-muted',
                onClick: [
                  { $setLocal: 'editName', value: { $: 'space.name' } },
                  { $setLocal: 'editDescription', value: { $: "space.description ?? ''" } },
                  { $setLocal: 'editingAbout', value: true },
                ],
              },
              children: [{ type: 'we-icon', props: { name: 'pencil-simple' } }],
            },
          ],
        },
      },
    },
  ],
};

/** The name and description as fields, saved together. */
const aboutEditor: SchemaNode = {
  type: 'Column',
  props: { gap: 'related', width: '100%' },
  children: [
    {
      type: 'we-input',
      props: {
        label: 'Name',
        width: '100%',
        value: { $: 'local.editName' },
        placeholder: 'What it is called',
        autofocus: true,
        onInput: { $setLocal: 'editName', value: { $: 'event.detail' } },
      },
    },
    {
      type: 'we-textarea',
      props: {
        label: 'Description',
        width: '100%',
        rows: 3,
        value: { $: 'local.editDescription' },
        placeholder: 'What it is for',
        onInput: { $setLocal: 'editDescription', value: { $: 'event.detail' } },
      },
    },
    {
      type: 'Row',
      props: { gap: 'related', ax: 'end' },
      children: [
        {
          type: 'we-button',
          props: { variant: 'ghost', size: 'sm', onClick: { $setLocal: 'editingAbout', value: false } },
          children: ['Cancel'],
        },
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            size: 'sm',
            disabled: { $: "trim(local.editName) == ''" },
            onClick: [
              onSpace('updateSpaceMeta', 'name: trim(local.editName), description: local.editDescription'),
              { $setLocal: 'editingAbout', value: false },
            ],
          },
          children: ['Save'],
        },
      ],
    },
  ],
};

/** The space itself: its pictures, its name, what it says, and the facts about it. */
export const hero: SchemaNode = {
  type: 'Column',
  props: { bg: 'surface', border: '1px solid border', r: '600', overflow: 'hidden', width: '100%' },
  $localState: {
    editingAbout: { type: 'boolean', initial: false },
    editName: { type: 'string', initial: '' },
    editDescription: { type: 'string', initial: '' },
  },
  children: [
    ...pictures,
    {
      type: 'Column',
      props: { gap: '0', px: 'gutter', pt: '250', pb: '400' },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: 'local.editingAbout' },
            then: aboutEditor,
            else: {
              type: 'Column',
              props: { gap: '0' },
              children: [
                nameLine,
                {
                  type: '$if',
                  props: {
                    condition: { $: 'space.description' },
                    then: words([{ $: 'space.description' }], {
                      fontSize: '100',
                      color: 'text-muted',
                      lineHeight: '1.5',
                      mt: '100',
                    }),
                  },
                },
              ],
            },
          },
        },
        {
          type: 'Row',
          props: { gap: '150', wrap: true, mt: '250' },
          children: [
            fact({ $: `${SHARED} ? 'users-three' : 'lock-simple'` }, { $: `${SHARED} ? 'Shared' : 'Just you'` }),
            {
              type: '$if',
              props: {
                condition: { $: SHARED },
                then: fact(
                  { $: `${isListed.$} ? 'globe-hemisphere-west' : 'eye-slash'` },
                  { $: `${isListed.$} ? 'Listed' : 'Not listed'` },
                ),
              },
            },
            {
              type: '$if',
              props: {
                condition: { $: 'space.location' },
                then: fact('map-pin', {
                  $: "space.location.city ? (space.location.country ? space.location.city + ', ' + space.location.country : space.location.city) : 'On the map'",
                }),
              },
            },
          ],
        },
      ],
    },
  ],
};

/** How sync is going, in its colour, and the way into Advanced, where the rest of it is. */
const statusLine = (goTo: OverviewOptions['goTo']): SchemaNode => ({
  type: 'Row',
  props: {
    role: 'button',
    tabindex: 0,
    cursor: 'pointer',
    gap: '250',
    ay: 'center',
    px: '350',
    py: '250',
    r: '500',
    bg: { $: `${SYNC} ? ${SYNC_TONE} + '-soft' : 'item-hover'` },
    color: { $: `${SYNC} ? ${SYNC_TONE} + '-text' : 'text-muted'` },
    onClick: goTo('advanced'),
  },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: SYNC },
        then: {
          type: 'Column',
          props: {
            width: '8px',
            height: '8px',
            r: 'pill',
            flexShrink: '0',
            bg: { $: SYNC_TONE },
            ring: { $: `'0 0 0 3px color-mix(in oklch, var(--we-role-' + ${SYNC_TONE} + ') 20%, transparent)'` },
          },
        },
        else: { type: 'we-icon', props: { name: 'wrench', size: 'xs' } },
      },
    },
    words([{ $: `${SYNC} ? ${SYNC}.label : 'Advanced: the log and identifiers'` }], {
      fontSize: '100',
      flex: '1',
      truncate: true,
      color: 'inherit',
    }),
    { type: 'we-icon', props: { name: 'caret-right', size: 'xs' } },
  ],
});

/** The link that gets somebody in, one Copy away, and the guest link under it. Shared spaces only. */
const inviteCard: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${INVITE}.shareLink` },
    then: panelCard({
      title: 'Invite people',
      sub: 'Anyone with the link can open the space and ask to join.',
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center', width: '100%' },
          children: [
            // A field that only shows the link: its size, corners and centring are the theme's.
            {
              type: 'we-input',
              props: {
                readonly: true,
                label: 'Invite link',
                value: { $: `${INVITE}.shareLink` },
                fontFamily: 'mono',
                fontSize: '100',
                color: 'text-muted',
                flex: '1 1 auto',
                minWidth: '0',
              },
            },
            {
              type: 'we-button',
              props: {
                variant: 'solid',
                gap: '150',
                onClick: { $invoke: 'weApp.spaces.copyShareLink', args: [{ $: 'space.id' }] },
              },
              children: [{ type: 'we-icon', props: { name: 'copy', size: 'xs' } }, 'Copy link'],
            },
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: `${INVITE}.guestLink` },
            then: {
              type: 'we-button',
              props: {
                variant: 'bare',
                gap: '150',
                ax: 'start',
                mt: '200',
                color: 'accent-text',
                fontSize: '100',
                onClick: { $invoke: 'weApp.spaces.copyGuestLink', args: [{ $: 'space.id' }] },
              },
              children: [
                { type: 'we-icon', props: { name: 'link', size: 'xs' } },
                'Or copy a guest link — no account needed',
              ],
            },
          },
        },
      ],
    }),
    // Not shared yet: a new shared space is usable before its share finishes, and may fail to share.
    else: {
      type: '$if',
      props: {
        condition: { $: `${INVITE}.sharing` },
        then: panelCard({
          title: 'Invite people',
          sub: {
            $: `${INVITE}.sharing == 'failed' ? 'Could not share this space: ' + ${INVITE}.shareError : 'Sharing this space. Its link appears here when it is ready.'`,
          },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: `${INVITE}.sharing == 'failed'` },
                then: {
                  type: 'we-button',
                  props: {
                    variant: 'soft',
                    size: 'sm',
                    ax: 'center',
                    onClick: { $invoke: 'weApp.spaces.shareSpace', args: [{ $: 'space.id' }] },
                  },
                  children: ['Try again'],
                },
              },
            },
          ],
        }),
      },
    },
  },
};

/** One line of the summary: what leads it, what it is, what is in it, and the way in. */
function summaryRow(lead: SchemaNode, title: Content, line: Content, onClick: SchemaProp): SchemaNode {
  return cardRow(
    [
      lead,
      {
        type: 'Column',
        props: { gap: 'lines', flex: '1', minWidth: '0' },
        children: [
          words([title], { fontSize: '200', fontWeight: 'medium', truncate: true }),
          words([line], { fontSize: '100', color: 'text-muted', lines: 2 }),
        ],
      },
      { type: 'we-icon', props: { name: 'caret-right', size: 'xs', color: 'text-faint' } },
    ],
    {
      role: 'button',
      tabindex: 0,
      cursor: 'pointer',
      p: '250',
      r: '450',
      hoverProps: { bg: 'item-hover' },
      onClick,
    },
    false,
  );
}

/** Who is in it, at a glance: their faces, overlapping. */
const faces: SchemaNode = {
  type: 'AvatarStack',
  props: {
    avatars: { $: `${MEMBERS}.map(m, { image: m.avatar, hash: m.did })` },
    max: 5,
    size: 'sm',
    overlap: 8,
  },
};

/** A line for each part of the space, each opening its area. */
const summary = (opts: OverviewOptions): SchemaNode =>
  panelCard({
    tight: true,
    children: [
      summaryRow(
        faces,
        { $: "count(identity.memberDids) + (count(identity.memberDids) == 1 ? ' member' : ' members')" },
        { $: "count(presence.online) + ' here now'" },
        opts.goTo('people'),
      ),
      summaryRow(
        tileIcon('dna', 'teal'),
        { $: opts.live.how },
        {
          $: "count(recordTypes.spaceDefined) ? join(recordTypes.spaceDefined.map(t, t.name), ', ') : 'Record types, flows and words'",
        },
        opts.goTo('how'),
      ),
      summaryRow(
        tileIcon('squares-four', 'purple'),
        { $: opts.live.views },
        { $: `count(${VIEWS_ON}) ? join(${VIEWS_ON}.map(v, v.name), ', ') : 'What the space shows and runs'` },
        opts.goTo('views'),
      ),
      summaryRow(
        tileIcon('palette', 'orange'),
        { $: opts.live.look },
        'Template and theme everyone sees',
        opts.goTo('look'),
      ),
    ],
  });

/** Whether the space is on the globe, and where it is: for whoever runs a shared space. */
const whereItShowsUp: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${ADMIN} && ${SHARED}` },
    then: {
      type: 'Column',
      props: { width: '100%' },
      // As Settings → Spaces & data keeps them: one place, written with `merge`, saved on leaving a field.
      $localState: {
        location: { type: 'object', initial: { $: 'space.location' } },
        locationDirty: { type: 'boolean', initial: false },
        editLocation: { type: 'boolean', initial: false },
      },
      children: [
        panelCard({
          title: 'Where it shows up',
          children: [
            cardRow(
              [
                {
                  type: 'Column',
                  props: { gap: 'lines', flex: '1', minWidth: '0' },
                  children: [
                    words(['Listed on the globe'], { fontSize: '200', fontWeight: 'medium' }),
                    words(['People can find this space on the discovery globe.'], {
                      fontSize: '100',
                      color: 'text-muted',
                    }),
                  ],
                },
                {
                  type: 'we-switch',
                  props: {
                    label: 'Listed on the globe',
                    checked: isListed,
                    onChange: onSpace('updateSpaceMeta', `discovery: ${isListed.$} ? 'hidden' : 'listed'`),
                  },
                },
              ],
              { px: '0', py: '250' },
              false,
            ),
            cardRow(
              [
                {
                  type: 'Column',
                  props: { gap: 'lines', flex: '1', minWidth: '0' },
                  children: [
                    words(['Location'], { fontSize: '200', fontWeight: 'medium' }),
                    words(
                      [
                        {
                          $: "space.location ? (space.location.city ? space.location.city + (space.location.country ? ', ' + space.location.country : '') : 'On the map') : 'Not set'",
                        },
                      ],
                      { fontSize: '100', color: 'text-muted' },
                    ),
                  ],
                },
                {
                  type: 'we-button',
                  props: { variant: 'ghost', size: 'sm', onClick: { $toggleLocal: 'editLocation' } },
                  children: [{ $: "local.editLocation ? 'Done' : 'Change'" }],
                },
              ],
              { px: '0', py: '250' },
            ),
            locationEditor,
          ],
        }),
      ],
    },
  },
};

/** The overview, for the hub to draw where no area is open. */
export function spaceOverview(opts: OverviewOptions): SchemaNode {
  return {
    type: 'Column',
    props: { gap: 'peers', width: '100%' },
    $localState: { leaving: { type: 'boolean', initial: false } },
    children: [
      hero,
      statusLine(opts.goTo),
      inviteCard,
      summary(opts),
      spaceNotificationsJustForYou,
      whereItShowsUp,
      {
        type: 'Column',
        props: {
          border: '1px solid border',
          r: '500',
          /* pinned: no family: fold box inset, not a surface */ px: '300',
          py: '150',
          width: '100%',
        },
        children: [
          fold(
            'leaving',
            { $: `${SHARED} ? 'Leave this space, or take a copy' : 'Delete this space, or take a copy'` },
            [opts.leave],
          ),
        ],
      },
    ],
  };
}
