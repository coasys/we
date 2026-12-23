/**
 * Making a space, in the WE app: the space as it will look (its cover, its picture on the cover's
 * edge, its colour and its name), what it is for, whether it is shared and, if it is, how it syncs;
 * what it starts as and what else it begins with; and a footer saying what that comes to. Where it is
 * and whether it is on the globe wait behind one summary line, so most people never open it.
 *
 * ## Starts as, and Also add
 *
 * One choice of what the space starts as, drawn as cards: the app's own start where it has one,
 * Hollyhock, then whatever was picked from the library, and nothing at all. Each card shows the
 * template as the library does: an example's pictures on its stage, a Commons listing's first
 * screenshot, else its icon. Then the kits that add words, flows and rules to whatever the space looks
 * like (`weApp.spaces.socialDna`, `startsAs: false`), one row each with a switch, saying which come
 * with the start chosen.
 *
 * ## The pane beside the form
 *
 * Shut until asked for: a start card's See what's inside, or Browse the library, opens a pane beside
 * the form (and widens the dialog for it), which its close button shuts again. It says what is included: the start's
 * template and theme, then for the start and each kit switched on, its record types, its flows with
 * their steps, and its views (each entry's `contents`). Its search field is the library's: typing, or
 * Browse the library for more, turns the pane to the library, searched by name: the examples, the
 * designs already here (the registry's entries that start a space), the Commons' apps where one is
 * joined, and the kits. Picking a template adds a card for it beside the others and chooses it;
 * picking a kit switches it on, as Also add does. Back to what's included turns the pane back.
 *
 * ## Installing at Create
 *
 * Picking installs nothing. Create hands the choice to `weApp.bundles.createSpaceFrom`, which brings
 * an example or a listing in through the install prompt first and makes the space once it is in. One
 * turned down is refused with a sentence, shown in the footer, and the dialog keeps everything
 * typed in it.
 *
 * ## Whose dialog this is
 *
 * WE's. An app can bring its own (`Bundle.createSpace`); the Coasys app keeps the form it has always
 * had, placed as the host part `host.createSpace.form`.
 *
 * Named `.schema.ts` so `pnpm --filter @we/schema-shared validate` checks it.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { type Content, discardGuard, field, iconDisc } from '@we/template-kit';

import { templateStage } from './marketplace/examples/cards.ts';
import { browserFrame, shot } from './marketplace/examples/pieces.ts';
import { RECORD_TYPE_WORD, RECORD_TYPES_WORD, RECORDS_WORD } from './spaces/howName.ts';
import { tileIcon } from './spaces/panelParts.ts';

const ENTRIES = 'weApp.spaces.socialDna';
const ALSO = `filter(${ENTRIES}, { startsAs: false })`;
const EXAMPLES = 'weApp.bundles.examples';
const DETAILS = 'weApp.bundles.exampleDetails';

/** Who an entry is by, in a word: the deployment's, or this person's own. */
const ORIGIN = (dna: string) => `(${dna}.origin == 'installed' ? 'yours' : 'by ' + appearance.brand.name)`;

/*
  A start card, whatever it came from, is one shape: `key` names it among the cards (`kind:id`);
  `kind`, `id`, `name` and `bundleId` are what Create hands the store; `example` names the example whose
  pictures draw it, `src` a picture of its own; `origin` says where it is from.
*/
const exampleItem = (e: string) =>
  `{ key: 'example:' + ${e}.id, kind: 'example', id: ${e}.id, bundleId: ${e}.id, example: ${e}.id, name: ${e}.name, description: ${e}.description, icon: ${e}.icon, includes: '', src: '', origin: 'Example', counts: { views: count(${e}.contents.views), recordTypes: count(${e}.contents.recordTypes), flows: count(concat(find(${DETAILS}, { id: ${e}.id }).bundle.workflows)) } }`;
const dnaItem = (d: string) =>
  `{ key: 'dna:' + ${d}.id, kind: 'dna', id: ${d}.id, bundleId: '', example: find(${EXAMPLES}, { id: ${d}.id }) ? ${d}.id : '', name: ${d}.name, description: ${d}.description, icon: ${d}.icon, includes: ${d}.includes, src: ${d}.picture ?? '', origin: ${ORIGIN(d)}, counts: ${d}.counts }`;
const listingItem = (a: string) =>
  `{ key: 'listing:' + ${a}.id, kind: 'listing', id: ${a}.id, bundleId: ${a}.bundleId, example: '', name: ${a}.name, description: ${a}.description, icon: ${a}.icon ? ${a}.icon : 'package', includes: '', src: first(${a}.screenshots).src ?? '', origin: 'From the Commons', counts: { views: 0, recordTypes: 0, flows: 0 } }`;

/** The example every new space is offered first. */
const OFFERED = 'hollyhock';

/** The app's own entry, when it gives a space its look: what a space made inside the app starts as. */
const APP_START = `find(${ENTRIES}, { fromApp: true, startsAs: true })`;
/** What it starts as: a card's key, or '' for nothing. */
const START = 'local.startsAs';
/** The card it starts as, as a list of one, or none. */
const STARTS = `local.added.filter(c, c.key == ${START})`;
/** What else it begins with: ids. */
const ALSO_CHOSEN = `(local.alsoTouched ? local.alsoAdd : weApp.spaces.defaultSocialDna.filter(d, !find(${ENTRIES}, { id: d }).startsAs))`;
/** What the space is made with, its start first: cards and entries alike carry a name, an icon and counts. */
const CHOSEN_ENTRIES = `concat(${STARTS}, ${ALSO_CHOSEN}.map(c, find(${ENTRIES}, { id: c })))`;

/** The sharing option chosen, or the store's default until somebody chooses. */
const SHARING_VALUE = '(local.sharing ? local.sharing : weApp.spaces.defaultSharing)';
const SHARING = `find(weApp.spaces.sharingOptions, { value: ${SHARING_VALUE} })`;
const SHARED = "local.access == 'shared'";
/** The server a server option syncs through: the one chosen, or its first. */
const SERVER_VALUE = `(local.server ? local.server : first(${SHARING}.servers).value)`;

/** Whether Browse the library was pressed: the pane beside the form shows the library. */
const BROWSING = 'local.browsing';

/**
 * What an entry brings as one line — "4 views · 5 record types · 2 flows" — or, for one that brings
 * none of those (a deployment's own starter), what its starter writes.
 */
function countsLine(dna: string): string {
  // The words are expressions, so record types read as the app calls them ("shape types").
  const part = (key: string, one: string, many: string) =>
    `(${dna}.counts.${key} ? ${dna}.counts.${key} + ' ' + (${dna}.counts.${key} == 1 ? ${one} : ${many}) : '')`;
  const counted = `join([${part('views', "'view'", "'views'")}, ${part('recordTypes', RECORD_TYPE_WORD, `lower(${RECORD_TYPES_WORD})`)}, ${part('flows', "'flow'", "'flows'")}].filter(s, s), ' · ')`;
  return `(${counted} ? ${counted} : ${dna}.includes)`;
}

function text(children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode {
  return { type: 'we-text', props, children };
}

/** A step's heading, with its hint on the same line. */
function stepHeading(label: string, hint?: string): SchemaNode {
  return {
    type: 'Row',
    props: { gap: '250', ay: 'baseline', wrap: true },
    children: [
      text([label], { tag: 'h3', fontSize: '250', fontWeight: 'medium' }),
      ...(hint ? [text([hint], { fontSize: '100', color: 'text-muted' })] : []),
    ],
  };
}

/** A heading inside the More options panel, with its hint beside it. */
function panelHeading(label: string, hint?: string): SchemaNode {
  return {
    type: 'Row',
    props: { gap: 'related', ay: 'baseline', mb: '150', wrap: true },
    children: [
      text([label], { tag: 'h4', fontSize: '150', fontWeight: 'medium' }),
      ...(hint ? [text([hint], { fontSize: '100', color: 'text-muted' })] : []),
    ],
  };
}

/** A setting's words, with the switch or select that sets it at the right. */
function settingRow(title: string, sub: string, control: SchemaNode): SchemaNode {
  return {
    type: 'Row',
    props: { gap: 'peers', ay: 'center', py: '250' },
    children: [
      {
        type: 'Column',
        props: { gap: 'lines', flex: '1', minWidth: '0' },
        children: [text([title], { fontWeight: 'medium' }), text([sub], { fontSize: '100', color: 'text-muted' })],
      },
      control,
    ],
  };
}

/**
 * One of a few side-by-side choices, as a card: its glyph, its name and a line under it. Chosen, it
 * is tinted and edged in the accent. `chosen` is an expression.
 */
function optionCard(opts: {
  chosen: string;
  icon: SchemaProp;
  title: Content;
  sub: Content;
  onClick: SchemaProp;
}): SchemaNode {
  return {
    type: 'Row',
    props: {
      role: 'radio',
      tabindex: 0,
      'aria-checked': { $: opts.chosen },
      flex: '1',
      minWidth: '0',
      gap: '250',
      ay: 'start',
      px: 'item',
      py: '250',
      r: '500',
      cursor: 'pointer',
      border: { $: `(${opts.chosen}) ? '1px solid accent' : '1px solid border'` },
      bg: { $: `(${opts.chosen}) ? 'selected' : 'transparent'` },
      hoverProps: { bg: { $: `(${opts.chosen}) ? 'selected' : 'item-hover'` } },
      onClick: opts.onClick,
    },
    children: [
      { type: 'we-icon', props: { name: opts.icon, size: 'xs', mt: '1px' } },
      {
        type: 'Column',
        props: { gap: 'lines', flex: '1', minWidth: '0' },
        children: [
          text([opts.title], { fontWeight: 'medium' }),
          text([opts.sub], { fontSize: '100', color: 'text-muted' }),
        ],
      },
    ],
  };
}

/** A round tick at the end of a row that can be added: filled while it is. `on` is an expression. */
function tick(on: string): SchemaNode {
  return {
    type: 'we-icon',
    props: {
      name: { $: `(${on}) ? 'check-circle' : 'circle'` },
      size: '550',
      flexShrink: '0',
      color: { $: `(${on}) ? 'accent-text' : 'text-faint'` },
    },
  };
}

/** Forgets a server choice, for when the control it was made in goes away. */
const forgetServer = [
  { $setLocal: 'server', value: '' },
  { $setLocal: 'customServer', value: '' },
];

// ── The basics ───────────────────────────────────────────────────────────────────────────────

/*
  The top is the space as the space panel will draw it: its cover across the top, its picture
  standing on the cover's lower edge, its name beside the picture. Both wear the space's colour from
  the moment the dialog opens (a hue picked at random, `weApp.chrome.createSpaceHue`), which is what
  the space looks like with no pictures of its own; the letters fill in as the name is typed. The
  colour button between the picture and the name changes the hue, and the hue is saved on the space.
  An uploaded picture or cover replaces that part.

  The glows on the cover are placed by the space's id, which it does not have yet, so they sit in one
  place here and move once it is made; the hue they wear is the one picked.
*/

/** The cover a space with no cover of its own wears, in the hue picked. */
const SEEDED_COVER = "seededCover('new space', local.hue)";
/** The colour button's value: what was picked, or the random hue it opened with. */
const COLOUR = "(local.colour ? local.colour : 'oklch(0.62 0.16 ' + local.hue + ')')";

const coverPicture: SchemaNode = {
  type: 'EditableImage',
  props: {
    src: { $: 'local.coverImage' },
    alt: 'Cover picture',
    fit: 'cover',
    width: '100%',
    height: '132px',
    aspect: 4,
    r: '550',
    bgImage: { $: `local.coverImage ? '' : ${SEEDED_COVER}` },
    // As on the space panel and the profile page: a veil and a camera under the pointer, nothing at rest.
    affordance: 'camera',
    uploadLabel: 'Add a cover',
    editLabel: 'Change the cover',
    cropTitle: 'Cover',
    onImageChange: { $setLocal: 'coverImage', value: { $: 'event' } },
    onImageRemove: { $setLocal: 'coverImage', value: null },
  },
};

const spacePicture: SchemaNode = {
  type: 'EditableImage',
  props: {
    src: { $: 'local.avatar' },
    alt: 'Space picture',
    fit: 'cover',
    width: '96px',
    height: '96px',
    flexShrink: '0',
    r: '700',
    bg: 'transparent',
    ring: '0 0 0 4px var(--we-role-page)',
    affordance: 'camera',
    uploadLabel: 'Add a space picture',
    editLabel: 'Change the space picture',
    cropTitle: 'Space picture',
    cropFrameRadius: 0.28,
    onImageChange: { $setLocal: 'avatar', value: { $: 'event' } },
    onImageRemove: { $setLocal: 'avatar', value: null },
  },
  // Its letters on its colour until there is a picture; before there is a name, the colour alone (the camera is the hover's).
  children: [
    {
      type: 'we-avatar',
      props: {
        initials: { $: 'local.name' },
        hue: { $: 'local.hue' },
        size: '96px',
        shape: 'tile',
        fill: 'vivid',
      },
    },
  ],
};

/** The space's colour: a disc in it, opening WE's colour picker. Only the hue of what is picked is kept. */
const colourButton: SchemaNode = {
  type: 'Row',
  props: { height: '40px', ay: 'center', flexShrink: '0' },
  children: [
    {
      type: 'we-color-picker',
      props: {
        name: 'Colour',
        value: { $: COLOUR },
        styles: { '--we-color-picker-swatch': '28px', '--we-color-picker-radius': '50%' },
        onChange: [
          { $setLocal: 'colour', value: { $: 'event.detail' } },
          { $setLocal: 'hue', value: { $: 'hueOf(event.detail) ?? local.hue' } },
        ],
      },
    },
  ],
};

const basics: SchemaNode = {
  type: 'Column',
  props: { gap: 'related', width: '100%' },
  children: [
    {
      type: 'Column',
      props: { gap: '0', width: '100%' },
      children: [
        coverPicture,
        {
          type: 'Row',
          // Positioned, so the picture standing over the cover's lower edge is drawn above it.
          props: { position: 'relative', gap: 'related', ay: 'end', pl: 'item', mt: '-800', minWidth: '0' },
          children: [
            spacePicture,
            colourButton,
            {
              type: 'Column',
              props: { flex: '1', minWidth: '0' },
              children: [
                field({
                  name: 'name',
                  placeholder: 'What is it called?',
                  validated: true,
                  props: { label: 'What is it called?', height: '40px', fontSize: '300' },
                }),
              ],
            },
          ],
        },
      ],
    },
    field({
      name: 'description',
      placeholder: 'What is it for? (optional)',
      props: { label: 'What is it for?', height: '40px' },
    }),
  ],
};

/** Shared or just me: who the space is for, said first. */
const access: SchemaNode = {
  type: 'Row',
  props: { role: 'radiogroup', 'aria-label': 'Who it is for', gap: 'related' },
  children: [
    optionCard({
      chosen: SHARED,
      icon: 'users-three',
      title: 'Shared',
      sub: 'Invite people with a link',
      onClick: { $setLocal: 'access', value: 'shared' },
    }),
    optionCard({
      chosen: `!(${SHARED})`,
      icon: 'lock-simple',
      title: 'Just me',
      sub: 'Private; share later if you like',
      onClick: [
        { $setLocal: 'access', value: 'personal' },
        { $setLocal: 'discovery', value: 'hidden' },
        ...forgetServer,
      ],
    }),
  ],
};

// ── More options ─────────────────────────────────────────────────────────────────────────────

/** What "More options" holds, in a line, so it never has to be opened to know. */
const MORE_SUMMARY = `(local.location ? (local.location.city ? local.location.city : 'Pinned on the map') : 'No location') + ' · ' + (${SHARED} && local.discovery == 'listed' ? 'On the globe' : 'Not on the globe')`;

/**
 * The line that stands for More options: what it holds, and the button that opens it. Open, the line
 * stays as the panel's head and the button turns into Fewer options, which shuts it.
 */
const moreHead: SchemaNode = {
  type: 'Row',
  props: { gap: '250', ay: 'center', px: 'item', py: '250' },
  children: [
    { type: 'we-icon', props: { name: 'sliders-horizontal', size: 'xs', color: 'text-muted' } },
    text([{ $: MORE_SUMMARY }], { fontSize: '100', color: 'text-muted', flex: '1', minWidth: '0', truncate: true }),
    {
      type: 'we-button',
      props: {
        variant: 'outline',
        size: 'sm',
        gap: '150',
        'aria-expanded': { $: 'local.moreOpen' },
        onClick: { $setLocal: 'moreOpen', value: { $: '!local.moreOpen' } },
      },
      children: [
        { $: "local.moreOpen ? 'Fewer options' : 'More options'" },
        { type: 'we-icon', props: { name: { $: "local.moreOpen ? 'caret-up' : 'caret-down'" }, size: 'xs' } },
      ],
    },
  ],
};

const location: SchemaNode = {
  type: 'Column',
  props: { gap: '0' },
  children: [
    panelHeading('Location', 'Optional — pins the space on the globe if it’s listed'),
    {
      type: 'we-location-picker',
      props: {
        inline: true,
        height: '120px',
        width: '100%',
        latitude: { $: 'local.location.latitude' },
        longitude: { $: 'local.location.longitude' },
        placeholder: 'Where the space is: press the map to pin it',
        onChange: { $setLocal: 'location', value: { $: 'event.detail' } },
      },
    },
    {
      type: 'Row',
      props: { gap: 'related', mt: '200' },
      children: [
        {
          type: 'we-input',
          props: {
            flex: '1',
            label: 'City',
            height: '40px',
            value: { $: 'local.location.city' },
            placeholder: 'City',
            onInput: { $setLocal: 'location', merge: { city: { $: 'event.detail' } } },
          },
        },
        {
          type: 'we-input',
          props: {
            flex: '1',
            label: 'Country',
            height: '40px',
            value: { $: 'local.location.country' },
            placeholder: 'Country',
            onInput: { $setLocal: 'location', merge: { country: { $: 'event.detail' } } },
          },
        },
      ],
    },
  ],
};

const globe: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: SHARED },
    then: {
      type: 'Column',
      props: { gap: '0' },
      children: [
        settingRow('List on the globe', 'People can find it and ask to join.', {
          type: 'we-switch',
          props: {
            checked: { $: "local.discovery == 'listed'" },
            label: 'List on the globe',
            disabled: { $: '!weApp.spaces.globalDataset' },
            onChange: { $setLocal: 'discovery', value: { $: "event.detail ? 'listed' : 'hidden'" } },
          },
        }),
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.spaces.globalSpaceConfigured && !weApp.spaces.globalDataset' },
            then: text([{ $: '`Join the ${appearance.brand.name} discovery space to list your space globally.`' }], {
              fontSize: '100',
              color: 'text-muted',
            }),
          },
        },
      ],
    },
  },
};

const syncChoice: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${SHARED} && count(weApp.spaces.sharingOptions) > 0` },
    // Right under Shared, as the second half of the same question; a space just for you has nothing to sync.
    then: {
      type: 'Column',
      props: { gap: '0', p: '350', r: '550', bg: 'surface', border: '1px solid border' },
      children: [
        panelHeading('How it syncs', 'Options come from your node'),
        {
          type: 'Grid',
          props: {
            role: 'radiogroup',
            'aria-label': 'How it syncs',
            columns: { $: 'surface.width >= 480 ? 2 : 1' },
            gap: 'related',
          },
          children: [
            {
              type: '$each',
              props: { items: { $: 'weApp.spaces.sharingOptions' }, as: 'option' },
              children: [
                optionCard({
                  chosen: `option.value == ${SHARING_VALUE}`,
                  icon: { $: "option.icon ? option.icon : 'cloud-check'" },
                  title: { $: 'option.label' },
                  sub: { $: 'option.description' },
                  onClick: [{ $setLocal: 'sharing', value: { $: 'option.value' } }, ...forgetServer],
                }),
              ],
            },
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: `count(${SHARING}.servers) > 0` },
            then: {
              type: 'Column',
              props: { gap: 'related' },
              children: [
                settingRow('Server', 'Every member syncs through it.', {
                  type: 'we-select',
                  props: {
                    label: 'Server',
                    size: 'sm',
                    value: { $: SERVER_VALUE },
                    options: { $: `${SHARING}.servers` },
                    onChange: { $setLocal: 'server', value: { $: 'event.detail' } },
                  },
                }),
                {
                  type: '$if',
                  props: {
                    condition: { $: "local.server == 'custom'" },
                    then: {
                      type: 'we-form-field',
                      key: 'customServer',
                      props: {
                        label: 'Server address',
                        error: {
                          $: "touched('customServer') && !local.customServer ? 'Enter the server’s address' : error('customServer')",
                        },
                      },
                      children: [
                        {
                          type: 'we-input',
                          props: {
                            type: 'url',
                            placeholder: 'https://link.example.org',
                            value: { $: 'local.customServer' },
                            onInput: { $setLocal: 'customServer', value: { $: 'event.detail' } },
                          },
                        },
                      ],
                    },
                  },
                },
              ],
            },
          },
        },
        {
          type: 'Row',
          props: { gap: '150', ay: 'center', mt: '150', color: 'orange-text' },
          children: [
            { type: 'we-icon', props: { name: 'info', size: 'xs' } },
            text(['Chosen once: how a space syncs can’t be changed after it’s made.'], {
              fontSize: '100',
              color: 'orange-text',
            }),
          ],
        },
      ],
    },
  },
};

/** More options: where the space is and whether it is on the globe, behind the line that sums them up. */
const moreOptions: SchemaNode = {
  type: 'Column',
  props: { gap: '0', r: '550', bg: 'surface', border: '1px solid border' },
  children: [
    moreHead,
    {
      type: '$if',
      props: {
        condition: { $: 'local.moreOpen' },
        then: {
          type: 'Column',
          props: { gap: '350', p: '350', borderTop: '1px solid border' },
          children: [location, globe],
        },
      },
    },
  ],
};

// ── Starts as ────────────────────────────────────────────────────────────────────────────────

/** Chooses card `c` to start as, adding it beside the others first when it is not among them. */
const pick = (c: string): SchemaProp => [
  {
    $setLocal: 'added',
    value: { $: `indexOf(local.added.map(a, a.key), ${c}.key) >= 0 ? local.added : concat(local.added, [${c}])` },
  },
  { $setLocal: 'startsAs', value: { $: `${c}.key` } },
  { $setLocal: 'createError', value: '' },
];

/** The picture of a page card `c` has: its own, or its example's first at a desktop's width; else ''. */
const pictureOf = (c: string) =>
  `(${c}.src ? ${c}.src : find(find(${DETAILS}, { id: ${c}.example }).screens, { device: 'desktop' }).src ?? '')`;

/** A card with no picture to show: its icon, on the ground a picture would have. */
const iconGround = (c: string): SchemaNode => ({
  type: 'Column',
  props: {
    aspectRatio: '16 / 10',
    width: '100%',
    ax: 'center',
    ay: 'center',
    bg: 'surface-sunken',
    borderBottom: '1px solid border',
  },
  children: [tileIcon({ $: `${c}.icon` })],
});

/**
 * A start card's cover, drawn as the library draws a template: an example on its stage, in its own
 * pictures; anything else in a picture of its own in a browser window; else its icon.
 */
function startCover(c: string): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: `${c}.example != '' && count(${DETAILS}.filter(e, e.id == ${c}.example)) > 0` },
      then: {
        type: '$single',
        props: { item: { $: `find(${DETAILS}, { id: ${c}.example })` }, as: 'shown' },
        children: [templateStage('shown', { aspect: '16 / 10' })],
      },
      else: {
        type: '$if',
        props: {
          condition: { $: `${c}.src` },
          then: {
            type: 'Column',
            props: {
              aspectRatio: '16 / 10',
              width: '100%',
              overflow: 'hidden',
              bg: 'surface-sunken',
              borderBottom: '1px solid border',
              /* pinned: no family: a picture's inset on a card's cover, as the library's stage */ px: '400',
              /* pinned: no family: a picture's inset on a card's cover, as the library's stage */ pt: '400',
            },
            children: [browserFrame(shot(`${c}.src`, '16 / 10'))],
          },
          else: iconGround(c),
        },
      },
    },
  };
}

/**
 * Opens the pane on what is in a start. Inside the card, so pressing it picks the card too (the card's
 * own press runs as well): the pane then says what that start brings.
 */
const seeInside: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'bare',
    gap: '150',
    ax: 'start',
    ay: 'center',
    color: 'accent-text',
    fontSize: '100',
    alignSelf: 'start',
    mt: '150',
    onClick: [
      { $setLocal: 'paneOpen', value: true },
      { $setLocal: 'browsing', value: false },
      { $setLocal: 'librarySearch', value: '' },
    ],
  },
  children: [{ type: 'we-icon', props: { name: 'eye', size: 'xs' } }, 'See what’s inside'],
};

/** One "starts as" choice as a card: its cover, name, line and what it brings. */
function startCard(options: {
  key: string;
  name: string;
  description: string;
  counts: string;
  cover: SchemaNode;
  /** Whether it has a "See what's inside": not the card for nothing at all. */
  inside?: boolean;
}): SchemaNode {
  const chosen = `${START} == ${options.key}`;
  return {
    type: 'Column',
    props: {
      role: 'radio',
      tabindex: 0,
      'aria-checked': { $: chosen },
      'aria-label': { $: options.name },
      position: 'relative',
      gap: '0',
      r: '550',
      minWidth: '0',
      overflow: 'hidden',
      cursor: 'pointer',
      bg: 'surface',
      border: { $: `${chosen} ? '1px solid accent' : '1px solid border'` },
      ring: { $: `${chosen} ? '0 0 0 1px var(--we-role-accent)' : ''` },
      hoverProps: { borderColor: { $: `${chosen} ? 'accent' : 'border-hover'` } },
      onClick: [
        { $setLocal: 'startsAs', value: { $: options.key } },
        { $setLocal: 'createError', value: '' },
      ],
    },
    children: [
      options.cover,
      {
        type: 'Column',
        props: {
          gap: 'lines',
          pt: '250',
          /* pinned: no family: card text inset, uneven with its top and bottom */ px: '300',
          /* pinned: no family: card text inset, uneven with its top */ pb: '300',
        },
        children: [
          text([{ $: options.name }], { fontWeight: 'medium', truncate: true }),
          text([{ $: options.description }], { fontSize: '100', color: 'text-muted', lines: 2 }),
          text([{ $: options.counts }], { fontSize: '100', color: 'text-faint', mt: '150', truncate: true }),
          ...(options.inside === false ? [] : [seeInside]),
        ],
      },
      {
        type: '$if',
        props: {
          condition: { $: chosen },
          then: {
            type: 'Column',
            props: { position: 'absolute', top: '8px', right: '8px' },
            children: [iconDisc({ icon: 'check', size: '22px', bg: 'accent', color: 'on-accent', iconSize: '350' })],
          },
        },
      },
    ],
  };
}

/** Whether `c` still has to be installed, said after what it brings. */
const toInstall = (c: string) =>
  `(${c}.kind != 'dna' && !find(weApp.bundles.installed, { id: ${c}.bundleId }) ? ' · installed when you create' : '')`;

const browseButton: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'bare',
    gap: '150',
    ax: 'start',
    ay: 'center',
    color: 'accent-text',
    fontSize: '150',
    alignSelf: 'start',
    onClick: [
      { $setLocal: 'browsing', value: true },
      { $setLocal: 'paneOpen', value: true },
    ],
  },
  children: [{ type: 'we-icon', props: { name: 'book-open', size: 'xs' } }, 'Browse the library for more'],
};

const startsAs: SchemaNode = {
  type: 'Column',
  props: { gap: '250' },
  children: [
    stepHeading('Starts as', 'Pick one — you can change it later in the space panel.'),
    {
      type: 'Grid',
      props: {
        role: 'radiogroup',
        'aria-label': 'Starts as',
        columns: { $: 'surface.width >= 560 ? 3 : surface.width >= 360 ? 2 : 1' },
        gap: '250',
      },
      children: [
        {
          type: '$each',
          props: { items: { $: 'local.added' }, as: 'card' },
          children: [
            startCard({
              key: 'card.key',
              name: 'card.name',
              description: 'card.description',
              counts: `${countsLine('card')} + ${toInstall('card')}`,
              cover: startCover('card'),
            }),
          ],
        },
        startCard({
          key: "''",
          name: "'Nothing to begin with'",
          description: `'No template, ' + lower(${RECORDS_WORD}) + ' or rules: add views, ' + lower(${RECORD_TYPES_WORD}) + ' and flows as you need them.'`,
          counts: "'Nothing yet'",
          inside: false,
          cover: {
            type: 'Column',
            props: {
              aspectRatio: '16 / 10',
              width: '100%',
              flexShrink: '0',
              ax: 'center',
              ay: 'center',
              color: 'text-faint',
              bgImage: 'repeating-linear-gradient(45deg, surface, surface 8px, page 8px, page 16px)',
            },
            children: [{ type: 'we-icon', props: { name: 'plus', size: 'sm' } }],
          },
        }),
      ],
    },
  ],
};

// ── Also add ─────────────────────────────────────────────────────────────────────────────────

const IN_ALSO = `indexOf(${ALSO_CHOSEN}, dna.id) >= 0`;

/** Ticks `dna` on or off among what else the space begins with. */
const TOGGLE_ALSO: SchemaProp = [
  {
    $setLocal: 'alsoAdd',
    value: { $: `${IN_ALSO} ? without(${ALSO_CHOSEN}, dna.id) : concat(${ALSO_CHOSEN}, [dna.id])` },
  },
  { $setLocal: 'alsoTouched', value: true },
];

/** The kits the start chosen comes with, by id (its entry's `comesWith`); none for a start of no entry. */
const COMES_WITH = `(find(${ENTRIES}, { id: first(${STARTS}).id }).comesWith ?? [])`;
/** Why a kit is offered: it comes with the start chosen, or where it is from. */
const ALSO_NOTE = `(count(${STARTS}) > 0 && first(${STARTS}).kind == 'dna' && indexOf(${COMES_WITH}, dna.id) >= 0 ? 'comes with ' + first(${STARTS}).name : ${ORIGIN('dna')})`;

/** One kit "Also add" offers, as a row of their box: its glyph, its name, why it is here, and a switch. */
const alsoRow: SchemaNode = {
  type: 'Row',
  props: {
    gap: '250',
    ay: 'center',
    height: 'var(--we-size-1050)',
    px: 'item',
    // A rule between rows, none above the first.
    borderTop: { $: `dna.id != first(${ALSO}).id ? '1px solid border' : 'none'` },
  },
  children: [
    { type: 'we-icon', props: { name: { $: 'dna.icon' }, size: '425', color: 'text-faint', flexShrink: '0' } },
    {
      type: 'we-text',
      props: { flex: '1', minWidth: '0', truncate: true },
      children: [
        { type: 'we-text', props: { inline: true, fontWeight: 'semibold' }, children: [{ $: 'dna.name' }] },
        {
          type: 'we-text',
          props: { inline: true, fontSize: '100', color: 'text-faint' },
          children: [{ $: `' · ' + ${ALSO_NOTE}` }],
        },
      ],
    },
    {
      type: 'we-switch',
      props: { label: { $: "'Add ' + dna.name" }, checked: { $: IN_ALSO }, onChange: TOGGLE_ALSO },
    },
  ],
};

const alsoAdd: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${ALSO}) > 0` },
    then: {
      type: 'Column',
      props: { gap: '250' },
      children: [
        stepHeading('Also add', 'Optional.'),
        {
          type: 'Column',
          props: { gap: '0', r: '500', bg: 'surface', border: '1px solid border', overflow: 'hidden' },
          children: [
            {
              type: '$each',
              props: { items: { $: ALSO }, as: 'dna' },
              children: [alsoRow],
            },
          ],
        },
      ],
    },
  },
};

// ── The library, beside the form ─────────────────────────────────────────────────────────────

/** Whether `x` has what is typed in the library's search, in its name or what it is. */
const searched = (x: string) => `contains(${x}.name + ' ' + ${x}.description, local.librarySearch)`;

/** The examples, as start cards. */
const FOUND_EXAMPLES = `${EXAMPLES}.filter(e, ${searched('e')}).map(e, ${exampleItem('e')})`;
/** The designs here already that start a space, as start cards; an example installed is listed as the example. */
const FOUND_DESIGNS = `filter(${ENTRIES}, { startsAs: true }).filter(d, !find(${EXAMPLES}, { id: d.id }) && ${searched('d')}).map(d, ${dnaItem('d')})`;
/** The kits the library offers. */
const FOUND = `${ALSO}.filter(dna, contains(dna.name + ' ' + dna.description + ' ' + dna.includes, local.librarySearch))`;

/** A shelf's heading in the library. */
const shelfHeading = (label: string): SchemaNode =>
  text([label], { fontSize: '100', fontWeight: 'medium', color: 'text-muted', mt: '150' });

/** A template's picture, small, or its icon where it has none. */
function thumbnail(c: string): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: pictureOf(c) },
      then: {
        type: 'Column',
        props: { width: '5.5rem', flexShrink: '0', r: 'item', overflow: 'hidden', border: '1px solid border' },
        children: [shot(pictureOf(c), '16 / 10')],
      },
      else: tileIcon({ $: `${c}.icon` }),
    },
  };
}

/** A template in the library: its picture, name, where it is from and what it is. Picking it adds its card. */
function libraryTemplate(c: string): SchemaNode {
  const chosen = `${START} == ${c}.key`;
  return {
    type: 'Row',
    props: {
      role: 'button',
      tabindex: 0,
      'aria-pressed': { $: chosen },
      'aria-label': { $: `${c}.name` },
      gap: 'peers',
      ay: 'start',
      p: '300',
      r: '500',
      cursor: 'pointer',
      bg: { $: `${chosen} ? 'selected' : 'surface'` },
      border: { $: `${chosen} ? '1px solid accent' : '1px solid border'` },
      onClick: pick(c),
    },
    children: [
      thumbnail(c),
      {
        type: 'Column',
        props: { gap: 'lines', flex: '1', minWidth: '0' },
        children: [
          text([{ $: `${c}.name` }], { fontWeight: 'medium', truncate: true }),
          text([{ $: `${c}.origin` }], { fontSize: '100', color: 'text-muted' }),
          text([{ $: `${c}.description` }], { fontSize: '100', color: 'text-muted', lines: 2 }),
        ],
      },
      tick(chosen),
    ],
  };
}

/** One kit in the library: its tile, name, who it is by, what it adds, and a tick. */
const libraryCard: SchemaNode = {
  type: 'Row',
  props: {
    role: 'checkbox',
    tabindex: 0,
    'aria-checked': { $: IN_ALSO },
    'aria-label': { $: 'dna.name' },
    gap: 'peers',
    ay: 'start',
    p: '300',
    r: '500',
    cursor: 'pointer',
    bg: { $: `${IN_ALSO} ? 'selected' : 'surface'` },
    border: { $: `${IN_ALSO} ? '1px solid accent' : '1px solid border'` },
    onClick: TOGGLE_ALSO,
  },
  children: [
    tileIcon({ $: 'dna.icon' }, { $: 'dna.hue' }),
    {
      type: 'Column',
      props: { gap: 'lines', flex: '1', minWidth: '0' },
      children: [
        text([{ $: 'dna.name' }], { fontWeight: 'medium' }),
        text([{ $: ORIGIN('dna') }], { fontSize: '100', color: 'text-muted' }),
        {
          type: '$if',
          props: {
            condition: { $: 'dna.includes' },
            then: text([{ $: "'Adds: ' + dna.includes" }], { fontSize: '100', mt: '150' }),
          },
        },
      ],
    },
    tick(IN_ALSO),
  ],
};

/** A shelf of the library: its heading and its rows, or nothing while none match. */
function shelf(label: string, items: string, as: string, row: SchemaNode): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: `count(${items}) > 0` },
      then: {
        type: 'Column',
        props: { gap: 'related' },
        children: [shelfHeading(label), { type: '$each', props: { items: { $: items }, as }, children: [row] }],
      },
    },
  };
}

/** The Commons' apps that bring a space template, where one is joined. Read only while the library is open. */
const commonsShelf: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.spaces.marketplaceJoined' },
    then: {
      type: 'Column',
      props: { gap: 'related' },
      children: [
        shelfHeading('From the Commons'),
        {
          type: '$each',
          props: {
            items: {
              $query: {
                entity: 'BundleListing',
                dataset: 'weApp.spaces.marketplaceDataset',
                where: { kind: { not: ['recordType', 'workflow', 'policy', 'pack'] } },
                include: { screenshots: true },
              },
            },
            as: 'app',
          },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: searched('app') },
                then: {
                  type: '$single',
                  props: { item: { $: listingItem('app') }, as: 'listed' },
                  children: [libraryTemplate('listed')],
                },
              },
            },
          ],
        },
      ],
    },
  },
};

// ── The pane beside the form ─────────────────────────────────────────────────────────────────

/*
  Beside the form, once opened: what the space will have, and the library. "What's included" reads
  what the start and each kit ticked under Also add bring (their `contents`), so the choice can be
  made on what is in it rather than on a name. Typing in the search, or Browse the library, turns the
  pane to the library; Back to what's included turns it back and keeps what was picked.
*/

/** What a start card brings: an entry's own list, or an example's, read from what the example holds. */
const CARD_CONTENTS = (c: string) =>
  `(${c}.kind == 'dna' ? find(${ENTRIES}, { id: ${c}.id }).contents : (${c}.kind == 'example' ? { look: { template: ${c}.name, theme: join(find(${EXAMPLES}, { id: ${c}.id }).contents.themes, ', ') }, recordTypes: find(${EXAMPLES}, { id: ${c}.id }).contents.recordTypes.map(n, { name: n, label: n, icon: 'cube', description: '', hue: '' }), flows: (find(${DETAILS}, { id: ${c}.id }).bundle.workflows ?? []).map(w, { name: w.name, label: w.name, steps: w.states.map(st, { label: st.name, tone: 'mid' }) }), views: find(${EXAMPLES}, { id: ${c}.id }).contents.views.map(v, { id: v, name: v }) } : { recordTypes: [], flows: [], views: [] }))`;

/** What the space will have, a group each: the start first, then the kits ticked under Also add. */
const INCLUDED = `concat(${STARTS}.map(c, { id: c.key, name: c.name, icon: c.icon, contents: ${CARD_CONTENTS('c')} }), ${ALSO_CHOSEN}.map(id, find(${ENTRIES}, { id: id })).filter(d, d).map(d, { id: d.id, name: d.name, icon: d.icon, contents: d.contents }))`;

/** A group's numbers, in the app's words: "4 shapes · 2 flows". */
const GROUP_COUNTS = `join([count(group.contents.recordTypes) > 0 ? count(group.contents.recordTypes) + ' ' + lower(count(group.contents.recordTypes) == 1 ? ${RECORD_TYPE_WORD} : ${RECORD_TYPES_WORD}) : '', count(group.contents.flows) > 0 ? count(group.contents.flows) + plural(count(group.contents.flows), ' flow', ' flows') : ''].filter(x, x), ' · ')`;

/** A step as a small pill, toned by where it sits on the way through. */
const stepPill: SchemaNode = {
  type: 'Row',
  props: {
    gap: 'tight',
    ay: 'center',
    height: 'var(--we-size-550)',
    px: '200',
    r: 'full',
    // As a flow's steps are drawn elsewhere: under way, a touch of the accent in the raised fill.
    bg: {
      $: "step.tone == 'done' ? 'success-soft' : (step.tone == 'mid' ? 'color-mix(in oklab, var(--we-role-accent) 16%, var(--we-role-surface-raised))' : 'surface-raised')",
    },
    color: { $: "step.tone == 'done' ? 'success-text' : 'text'" },
    flexShrink: '0',
  },
  children: [
    {
      type: 'Column',
      props: {
        width: 'var(--we-size-150)',
        height: 'var(--we-size-150)',
        r: 'full',
        bg: { $: "step.tone == 'done' ? 'success' : (step.tone == 'mid' ? 'accent' : 'text-faint')" },
      },
    },
    text([{ $: 'step.label' }], { fontSize: '50', fontWeight: 'semibold', whiteSpace: 'nowrap' }),
  ],
};

/** A record type a group brings: its glyph in its colour, its name and what it is for. */
const includedType: SchemaNode = {
  type: 'Row',
  props: { gap: '250', ay: 'center', minHeight: 'var(--we-size-800)', minWidth: '0' },
  children: [
    tileIcon({ $: 'type.icon' }, { $: 'type.hue' }, 'sm'),
    text([{ $: 'type.label' }], { fontWeight: 'semibold', fontSize: '150', flexShrink: '0' }),
    text([{ $: 'type.description' }], {
      fontSize: '100',
      color: 'text-faint',
      flex: '1',
      minWidth: '0',
      truncate: true,
    }),
  ],
};

/** A flow a group brings: its name and its steps, in order. */
const includedFlow: SchemaNode = {
  type: 'Row',
  props: { gap: '250', ay: 'center', minHeight: 'var(--we-size-800)', minWidth: '0', pl: '100', py: '100' },
  children: [
    { type: 'we-icon', props: { name: 'flow-arrow', size: '375', color: 'text-faint', flexShrink: '0' } },
    text([{ $: 'flow.label' }], {
      fontWeight: 'semibold',
      fontSize: '150',
      flexShrink: '0',
      maxWidth: '9rem',
      truncate: true,
    }),
    {
      type: 'Row',
      props: { gap: 'tight', wrap: true, minWidth: '0' },
      children: [{ type: '$each', props: { items: { $: 'flow.steps' }, as: 'step' }, children: [stepPill] }],
    },
  ],
};

/**
 * A small heading over one kind of thing a group brings: its template, its record types, its flows,
 * its views. Smaller and fainter than the group's own heading, which stays the line that leads.
 */
const subhead = (label: string | { $: string }): SchemaNode =>
  text([label], {
    fontSize: '50',
    fontWeight: 'semibold',
    color: 'text-faint',
    /* pinned: no family: a subhead's room off the rows above, uneven with its foot */ pt: '200',
    pb: '50',
  });

/** A subhead and its rows, shown only when there are rows. */
const subsection = (items: string, label: string | { $: string }, rows: SchemaNode): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `count(${items}) > 0` },
    then: { type: 'Column', props: { gap: '0' }, children: [subhead(label), rows] },
  },
});

/** The views a group brings, as chips. */
const includedViews: SchemaNode = subsection('group.contents.views', 'Views', {
  type: 'Row',
  props: { gap: 'related', ay: 'center', minHeight: 'var(--we-size-850)', pl: '100', wrap: true },
  children: [
    { type: 'we-icon', props: { name: 'squares-four', size: '375', color: 'text-faint', flexShrink: '0' } },
    {
      type: '$each',
      props: { items: { $: 'group.contents.views' }, as: 'view' },
      children: [
        {
          type: 'Row',
          props: {
            gap: '150',
            ay: 'center',
            height: 'var(--we-size-700)',
            px: '250',
            /* pinned: no family: a chip's corner, not a row's or a field's */ r: '300',
            bg: 'surface',
            border: '1px solid border',
          },
          children: [text([{ $: 'view.name' }], { fontSize: '100', fontWeight: 'semibold', whiteSpace: 'nowrap' })],
        },
      ],
    },
  ],
});

/** The look a start gives the space: its template, and its theme. */
const includedLook: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'group.contents.look' },
    then: {
      type: 'Column',
      props: { gap: '0', mb: '200' },
      children: [
        subhead('Template'),
        {
          type: 'Row',
          props: {
            gap: '250',
            ay: 'center',
            /* pinned: no family: card text inset, uneven with its top and bottom */ px: '300',
            py: '250',
            r: '500',
            bg: 'surface',
            border: '1px solid border',
          },
          children: [
            tileIcon({ $: 'group.icon' }, '', 'md'),
            {
              type: 'Column',
              props: { gap: 'lines', flex: '1', minWidth: '0' },
              children: [
                {
                  type: 'we-text',
                  props: { fontSize: '150' },
                  children: [
                    {
                      type: 'we-text',
                      props: { inline: true, fontWeight: 'semibold' },
                      children: [{ $: 'group.contents.look.template' }],
                    },
                    { type: 'we-text', props: { inline: true, color: 'text-faint' }, children: [' template'] },
                  ],
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: 'group.contents.look.theme' },
                    then: text([{ $: "group.contents.look.theme + ' theme'" }], {
                      fontSize: '100',
                      color: 'text-faint',
                      truncate: true,
                    }),
                  },
                },
              ],
            },
          ],
        },
      ],
    },
  },
};

/** One group of what is included: the start or a kit, with everything it brings. */
const includedGroup: SchemaNode = {
  type: 'Column',
  props: { gap: '0' },
  children: [
    includedLook,
    {
      type: '$if',
      props: {
        condition: {
          $: 'count(group.contents.recordTypes) + count(group.contents.flows) + count(group.contents.views) > 0',
        },
        then: {
          type: 'Column',
          // Each kit its own card, so two ticked read as two things rather than one long list.
          props: {
            gap: '0',
            r: '500',
            bg: 'surface',
            border: '1px solid border',
            pt: '250',
            /* pinned: no family: card text inset, uneven with its top and bottom */ px: '300',
            /* pinned: no family: card text inset, uneven with its top */ pb: '200',
          },
          children: [
            {
              type: 'Row',
              props: { gap: 'related', ay: 'center', pb: '150' },
              children: [
                { type: 'we-icon', props: { name: { $: 'group.icon' }, size: '400', color: 'text-faint' } },
                text([{ $: 'group.contents.kit ?? group.name' }], {
                  fontWeight: 'semibold',
                  fontSize: '150',
                  flex: '1',
                  minWidth: '0',
                  truncate: true,
                }),
                text([{ $: GROUP_COUNTS }], { fontSize: '100', color: 'text-faint', flexShrink: '0' }),
              ],
            },
            subsection(
              'group.contents.recordTypes',
              { $: RECORD_TYPES_WORD },
              {
                type: '$each',
                props: { items: { $: 'group.contents.recordTypes' }, as: 'type' },
                children: [includedType],
              },
            ),
            subsection('group.contents.flows', 'Flows', {
              type: '$each',
              props: { items: { $: 'group.contents.flows' }, as: 'flow' },
              children: [includedFlow],
            }),
            includedViews,
          ],
        },
      },
    },
  ],
};

/** The pane's small heading, with a word at its end. */
const paneHeading = (label: string, end: string, closable = false): SchemaNode => ({
  type: 'Row',
  props: { gap: 'related', ay: closable ? 'center' : 'baseline', mt: '100' },
  children: [
    text([label], { variant: 'overline', flex: '1' }),
    text([{ $: end }], { fontSize: '100', color: 'text-muted', flexShrink: '0' }),
    ...(closable ? [closePane] : []),
  ],
});

/** Shuts the pane: the form alone again, at its own width. */
const closePane: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'ghost',
    size: 'xs',
    square: true,
    label: 'Close what’s included',
    color: 'text-muted',
    onClick: { $setLocal: 'paneOpen', value: false },
  },
  children: [{ type: 'we-icon', props: { name: 'x' } }],
};

const whatsIncluded: SchemaNode = {
  type: 'Column',
  props: { gap: 'group' },
  children: [
    paneHeading('What’s included', `count(${STARTS}) > 0 ? 'in ' + first(${STARTS}).name : ''`, true),
    {
      type: '$if',
      props: {
        condition: { $: `count(${INCLUDED}) == 0` },
        then: text(['Nothing yet: an empty space, ready for whatever you add, or for the assistant to build.'], {
          fontSize: '100',
          color: 'text-muted',
        }),
      },
    },
    { type: '$each', props: { items: { $: INCLUDED }, as: 'group' }, children: [includedGroup] },
  ],
};

/** Whether the pane shows the library: something typed in its search, or Browse the library pressed. */
const IN_LIBRARY = `(${BROWSING} || local.librarySearch)`;

/** Leaves the library for what is included, keeping what was picked. */
const backToIncluded: SchemaProp = [
  { $setLocal: 'browsing', value: false },
  { $setLocal: 'librarySearch', value: '' },
];

const libraryResults: SchemaNode = {
  type: 'Column',
  props: { gap: 'related' },
  children: [
    paneHeading('From the library', "local.librarySearch ? 'for “' + local.librarySearch + '”' : ''"),
    shelf('Examples', FOUND_EXAMPLES, 'found', libraryTemplate('found')),
    shelf('Installed', FOUND_DESIGNS, 'found', libraryTemplate('found')),
    commonsShelf,
    shelf('Kits', FOUND, 'dna', libraryCard),
    {
      type: '$if',
      props: {
        condition: { $: `count(${FOUND_EXAMPLES}) + count(${FOUND_DESIGNS}) + count(${FOUND}) == 0` },
        then: text(['Nothing in the library matches that.'], { fontSize: '100', color: 'text-muted' }),
      },
    },
    {
      type: 'we-button',
      props: { variant: 'ghost', size: 'sm', gap: '150', alignSelf: 'start', onClick: backToIncluded },
      children: [{ type: 'we-icon', props: { name: 'caret-left', size: 'xs' } }, 'Back to what’s included'],
    },
  ],
};

const pane: SchemaNode = {
  type: 'Column',
  props: {
    role: 'complementary',
    'aria-label': 'What the space will have, and the library',
    width: '27rem',
    flexShrink: '0',
    minHeight: '0',
    gap: '350',
    pt: '18px',
    px: '350',
    pb: '400',
    bg: 'chrome',
    overflowY: 'auto',
    borderLeft: '1px solid border',
  },
  children: [
    {
      type: 'we-input',
      props: {
        label: 'Search the library',
        placeholder: 'Search the library — templates and kits',
        flexShrink: '0',
        value: { $: 'local.librarySearch' },
        onInput: { $setLocal: 'librarySearch', value: { $: 'event.detail' } },
      },
      children: [
        {
          type: 'we-icon',
          slot: 'start',
          props: { name: 'magnifying-glass', size: 'xs', color: 'text-faint', mr: '150' },
        },
      ],
    },
    { type: '$if', props: { condition: { $: IN_LIBRARY }, then: libraryResults, else: whatsIncluded } },
  ],
};

// ── The footer ───────────────────────────────────────────────────────────────────────────────

/*
  The footer's line reads what the space is made with many times over, so it binds the list once, as
  `made`: an `$each` over a list of that one list.
*/
const MADE = `[${CHOSEN_ENTRIES}]`;
/** The first of what the space is made with, said in full; the rest after it. */
const LEAD = "(count(made) > 0 ? first(made).name : 'An empty space')";
const REST =
  "(count(made) == 2 ? ' + ' + last(made).name : count(made) > 2 ? ' + ' + (count(made) - 1) + ' more' : '')";
/** While the library is open, what it all comes to. */
const TOTAL = (key: string, one: string, many: string) =>
  `sum(made.map(d, d.counts.${key})) + ' ' + (sum(made.map(d, d.counts.${key})) == 1 ? ${one} : ${many})`;
const TOTALS = `(${BROWSING} && sum(made.map(d, d.counts.recordTypes + d.counts.flows)) > 0 ? ' · ' + ${TOTAL('recordTypes', RECORD_TYPE_WORD, `lower(${RECORD_TYPES_WORD})`)} + ', ' + ${TOTAL('flows', "'flow'", "'flows'")} : '')`;

const guard = discardGuard({
  dirty: {
    $: 'local.name || local.description || local.avatar || local.coverImage || local.location || local.customServer',
  },
  close: { $invoke: 'weApp.chrome.setCreateSpaceOpen', args: [false] },
  title: 'Discard this space?',
  body: 'The name, description and images you have entered will be lost. The space has not been created yet.',
  discardLabel: 'Discard',
});

const footer: SchemaNode = {
  type: 'Row',
  slot: 'footer',
  props: { gap: '250', ay: 'center', px: '22px', py: '350', borderTop: '1px solid border', bg: 'chrome' },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: 'local.createError' },
        then: {
          type: 'Row',
          props: { role: 'alert', gap: '150', ay: 'center', flex: '1', minWidth: '0', color: 'danger-text' },
          children: [
            { type: 'we-icon', props: { name: 'warning-circle', size: 'xs', flexShrink: '0' } },
            text([{ $: 'local.createError' }], { fontSize: '100', color: 'danger-text', lines: 2 }),
          ],
        },
        else: {
          type: 'Row',
          props: { flex: '1', minWidth: '0' },
          children: [
            {
              type: '$each',
              props: { items: { $: MADE }, as: 'made' },
              children: [
                {
                  type: 'we-text',
                  props: { fontSize: '100', color: 'text-muted', minWidth: '0', truncate: true },
                  children: [
                    { type: 'we-text', props: { inline: true, color: 'text' }, children: [{ $: LEAD }] },
                    { $: `${REST} + ${TOTALS}` },
                  ],
                },
              ],
            },
          ],
        },
      },
    },
    { type: 'we-button', props: { variant: 'outline', text: 'Cancel', onClick: guard.close } },
    {
      type: 'we-button',
      props: {
        text: 'Create space',
        loading: { $: 'local.submitting' },
        disabled: { $: 'local.submitting' },
        onClick: [
          { $touch: '$all' },
          { $setLocal: 'submitting', value: true },
          { $setLocal: 'createError', value: '' },
          {
            $if: {
              condition: { $: "formValid() && (local.server != 'custom' || local.customServer)" },
              then: {
                $invoke: 'weApp.bundles.createSpaceFrom',
                args: [
                  { $: `first(${STARTS}) ?? null` },
                  { $: 'local.name' },
                  { $: 'local.description' },
                  { $: 'local.access' },
                  { $: 'local.discovery' },
                  { $: 'local.avatar' },
                  { $: 'local.coverImage' },
                  { $: 'local.location' },
                  { $: 'local.sharing' },
                  { $: "local.server == 'custom' ? local.customServer : local.server" },
                  { $: ALSO_CHOSEN },
                  { $: 'local.hue' },
                ],
                onSuccess: [
                  { $invoke: 'weApp.chrome.setCreateSpaceOpen', args: [false] },
                  { $invoke: 'navigation.navigateToSpace', args: [{ $: 'result' }] },
                ],
                // Its install turned down or failed: nothing was made, and everything typed stays.
                onRefused: [{ $setLocal: 'createError', value: { $: 'result.message' } }],
                onFinally: [{ $setLocal: 'submitting', value: false }],
              },
              else: { $setLocal: 'submitting', value: false },
            },
          },
        ],
      },
    },
  ],
};

// ── The dialog ───────────────────────────────────────────────────────────────────────────────

/** The form: everything but the pane beside it. Scrolls on its own. */
const form: SchemaNode = {
  type: 'Column',
  props: { flex: '1', minWidth: '0', minHeight: '0', overflowY: 'auto', px: '22px', pb: '22px' },
  children: [
    {
      type: '$surface',
      props: { width: '100%' },
      children: [
        {
          type: 'Column',
          props: { gap: '22px', width: '100%' },
          children: [
            basics,
            { type: 'Column', props: { gap: 'related' }, children: [access, syncChoice] },
            moreOptions,
            { type: 'Column', props: { gap: '250' }, children: [startsAs, browseButton] },
            alsoAdd,
          ],
        },
      ],
    },
  ],
};

export const createSpaceDialog: SchemaNode = {
  type: 'we-modal',
  props: {
    size: 'md',
    close: guard.close,
    hideclosebutton: true,
    flush: true,
    p: '0',
    gap: '0',
    r: '700',
    bg: 'page',
    border: '1px solid border',
    shadow: 'xl',
    // The form's width, and the pane's beside it while it is open. As tall as what it holds, up to the
    // window: the form and the pane scroll on their own past that.
    maxWidth: { $: "local.paneOpen ? 'min(1192px, calc(100dvw - 48px))' : 'min(760px, calc(100dvw - 48px))'" },
    maxHeight: 'calc(100dvh - 80px)',
  },
  $localState: {
    name: { type: 'string', initial: '', validate: [{ rule: 'required', message: 'Name is required' }] },
    description: { type: 'string', initial: '' },
    // Just for you until somebody says otherwise: How it syncs stays out of the way until Shared is picked.
    access: { type: 'string', initial: 'personal' },
    /** The space's hue, and what was picked to give it (the colour button shows what was picked). */
    hue: { type: 'number', initial: { $: 'weApp.chrome.createSpaceHue ?? 0' } },
    colour: { type: 'string', initial: '' },
    discovery: { type: 'string', initial: 'hidden' },
    avatar: { type: 'file', initial: null },
    coverImage: { type: 'file', initial: null },
    location: { type: 'object', initial: null },
    sharing: { type: 'string', initial: '' },
    server: { type: 'string', initial: '' },
    customServer: {
      type: 'string',
      initial: '',
      validate: [
        {
          rule: 'pattern',
          value: '^$|^https?://[^\\s/?#]+([/?#]\\S*)?$',
          message: 'Enter an address starting with https:// or http://',
        },
      ],
    },
    /*
      The start cards: the app's own (a space made inside an app starts as that app's), Hollyhock, then
      what was picked from the library. Opened on one entry (an installed design's "start a space from
      it"), that entry is a card too, and is what it starts as; opened on a kit, the kit is ticked alone.
      Otherwise it starts as the app's own, or as nothing under an app that brings none.
    */
    added: {
      type: 'array',
      initial: {
        $: `concat(${ENTRIES}.filter(d, d.startsAs && d.fromApp && d.id != weApp.chrome.createSpaceDna).map(d, ${dnaItem('d')}), ${EXAMPLES}.filter(e, e.id == '${OFFERED}' && e.id != weApp.chrome.createSpaceDna).map(e, ${exampleItem('e')}), ${ENTRIES}.filter(d, d.startsAs && d.id == weApp.chrome.createSpaceDna).map(d, ${dnaItem('d')}))`,
      },
    },
    startsAs: {
      type: 'string',
      initial: {
        $: `weApp.chrome.createSpaceDna ? (find(${ENTRIES}, { id: weApp.chrome.createSpaceDna }).startsAs ? 'dna:' + weApp.chrome.createSpaceDna : '') : (${APP_START} ? 'dna:' + ${APP_START}.id : '')`,
      },
    },
    alsoAdd: {
      type: 'array',
      initial: { $: `${ENTRIES}.filter(d, !d.startsAs && d.id == weApp.chrome.createSpaceDna).map(d, d.id)` },
    },
    alsoTouched: { type: 'boolean', initial: { $: 'weApp.chrome.createSpaceDna ? true : false' } },
    /** Why the last Create made nothing: an install turned down. */
    createError: { type: 'string', initial: '' },
    moreOpen: { type: 'boolean', initial: false },
    browsing: { type: 'boolean', initial: false },
    /** Whether the pane beside the form is open: shut until somebody asks what is inside, or browses. */
    paneOpen: { type: 'boolean', initial: false },
    librarySearch: { type: 'string', initial: '' },
    submitting: { type: 'boolean', initial: false },
    ...guard.localState,
  },
  children: [
    {
      type: 'Row',
      slot: 'header',
      props: { gap: 'peers', ay: 'center', pt: '18px', px: '22px', pb: '350' },
      children: [
        text(['New space'], { variant: 'heading-md', fontSize: '22px', flex: '1' }),
        {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'sm',
            square: true,
            label: 'Close',
            color: 'text-muted',
            onClick: guard.close,
          },
          children: [{ type: 'we-icon', props: { name: 'x' } }],
        },
      ],
    },
    {
      type: 'Row',
      props: { gap: '0', ay: 'stretch', flex: '1', minHeight: '0' },
      children: [form, { type: '$if', props: { condition: { $: 'local.paneOpen' }, then: pane } }],
    },
    footer,
    guard.node,
  ],
};
