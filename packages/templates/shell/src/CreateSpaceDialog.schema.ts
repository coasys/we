/**
 * Making a space, in the WE app: its picture, name and line, whether it is shared, what it starts as
 * and what else it begins with, and a footer saying what that comes to. Everything else — its cover,
 * where it is, whether it is on the globe, how it syncs — waits behind one summary line, filled in,
 * so most people never open it.
 *
 * ## Starts as, and Also add
 *
 * One choice of what the space starts as, drawn as cards: Hollyhock, one of the examples, then
 * whatever was picked from the library beside it, and nothing at all, which is chosen until somebody
 * chooses. Each card shows the template as the library does: an example's pictures on its stage, a
 * Commons listing's first screenshot, else its icon. Then any number of kits that add words, flows
 * and rules to whatever the space looks like (`weApp.spaces.socialDna`, `startsAs: false`).
 *
 * ## The library pane
 *
 * "Browse the library for more" widens the dialog with the library beside it, searched by name: the
 * examples, the designs already here (the registry's entries that start a space), the Commons' apps
 * where one is joined, and the kits. Picking a template adds a card for it beside the others and
 * chooses it; picking a kit ticks it, as "Also add" does. Below them is what the space will have,
 * each kit a press from being taken off.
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
  `{ key: 'dna:' + ${d}.id, kind: 'dna', id: ${d}.id, bundleId: '', example: find(${EXAMPLES}, { id: ${d}.id }) ? ${d}.id : '', name: ${d}.name, description: ${d}.description, icon: ${d}.icon, includes: ${d}.includes, src: '', origin: ${ORIGIN(d)}, counts: ${d}.counts }`;
const listingItem = (a: string) =>
  `{ key: 'listing:' + ${a}.id, kind: 'listing', id: ${a}.id, bundleId: ${a}.bundleId, example: '', name: ${a}.name, description: ${a}.description, icon: ${a}.icon ? ${a}.icon : 'package', includes: '', src: first(${a}.screenshots).src ?? '', origin: 'From the Commons', counts: { views: 0, recordTypes: 0, flows: 0 } }`;

/** The example every new space is offered first. */
const OFFERED = 'hollyhock';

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

/** Wider while the library is open beside the form. */
const BROWSING = 'local.browsing';

/**
 * What an entry brings as one line — "4 views · 5 record types · 2 flows" — or, for one that brings
 * none of those (a deployment's own starter), what its starter writes.
 */
function countsLine(dna: string): string {
  const part = (key: string, one: string, many: string) =>
    `(${dna}.counts.${key} ? ${dna}.counts.${key} + plural(${dna}.counts.${key}, ' ${one}', ' ${many}') : '')`;
  const counted = `join([${part('views', 'view', 'views')}, ${part('recordTypes', 'record type', 'record types')}, ${part('flows', 'flow', 'flows')}].filter(s, s), ' · ')`;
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

const basics: SchemaNode = {
  type: 'Row',
  props: { gap: 'group', ay: 'start' },
  children: [
    {
      type: 'EditableImage',
      props: {
        src: { $: 'local.avatar' },
        alt: 'Space picture',
        fit: 'cover',
        width: { $: "surface.width >= 400 ? '76px' : '60px'" },
        height: { $: "surface.width >= 400 ? '76px' : '60px'" },
        r: '700',
        bg: 'transparent',
        border: { $: "local.avatar ? '0' : '1px dashed border-strong'" },
        placeholderIcon: 'image-square',
        placeholderIconSize: '24px',
        uploadLabel: 'Space picture',
        editLabel: 'Change space picture',
        fontSize: '100',
        onImageChange: { $setLocal: 'avatar', value: { $: 'event' } },
      },
    },
    {
      type: 'Column',
      props: { gap: 'related', flex: '1', minWidth: '0' },
      children: [
        field({
          name: 'name',
          placeholder: 'What is it called?',
          validated: true,
          props: { label: 'What is it called?', height: '40px', fontSize: '300' },
        }),
        field({
          name: 'description',
          placeholder: 'What is it for? (optional)',
          props: { label: 'What is it for?', height: '40px' },
        }),
      ],
    },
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

/** How it syncs, in a few words: the server it goes through, or peer to peer. */
const SYNCS = `(count(${SHARING}.servers) > 0 ? 'Syncs through ' + (${SERVER_VALUE} == 'custom' ? (local.customServer ? local.customServer : 'your own server') : (${SERVER_VALUE} == '' ? 'the default server' : find(${SHARING}.servers, { value: ${SERVER_VALUE} }).label)) : 'Syncs ' + lower(${SHARING}.label))`;

/** What "More options" holds, in a line, so it never has to be opened to know. */
const MORE_SUMMARY = `(${SHARED} ? (count(weApp.spaces.sharingOptions) > 0 ? ${SYNCS} : 'Shared') + ' · ' + (local.discovery == 'listed' ? 'On the globe' : 'Not on the globe') : 'Only on your devices') + ' · ' + (local.location ? (local.location.city ? local.location.city : 'Pinned on the map') : 'No location') + (local.coverImage ? ' · Cover picture' : '')`;

/** The line that stands for More options while it is shut. */
const moreSummary: SchemaNode = {
  type: 'Row',
  props: { gap: '250', ay: 'center', px: 'item', py: '250', r: '500', bg: 'surface', border: '1px solid border' },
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
        onClick: { $setLocal: 'moreOpen', value: true },
      },
      children: ['More options', { type: 'we-icon', props: { name: 'caret-down', size: 'xs' } }],
    },
  ],
};

const cover: SchemaNode = {
  type: 'Column',
  props: { gap: '0' },
  children: [
    panelHeading('Cover'),
    {
      type: '$if',
      props: {
        condition: { $: 'local.coverImage' },
        then: {
          type: 'EditableImage',
          props: {
            src: { $: 'local.coverImage' },
            alt: 'Cover image',
            fit: 'cover',
            width: '100%',
            aspect: 4 / 1,
            r: '450',
            uploadLabel: 'Cover image',
            editLabel: 'Change cover image',
            onImageChange: { $setLocal: 'coverImage', value: { $: 'event' } },
          },
        },
        // Before there is one, a short drop zone saying what it is for; the crop still asks for 4:1.
        else: {
          type: 'EditableImage',
          props: {
            alt: 'Cover image',
            width: '100%',
            height: '70px',
            aspect: 4 / 1,
            r: '450',
            bg: 'transparent',
            border: '1px dashed border-strong',
            placeholderIcon: 'image-square',
            placeholderIconSize: '16px',
            placeholderLabel: 'Add a cover image',
            uploadLabel: 'Cover image',
            fontSize: '100',
            onImageChange: { $setLocal: 'coverImage', value: { $: 'event' } },
          },
        },
      },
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
    then: {
      type: 'Column',
      props: { gap: '0' },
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

/** "More options", open: the settings behind the summary line, in one panel where the line was. */
const morePanel: SchemaNode = {
  type: 'Column',
  props: { gap: '350', p: '350', r: '550', bg: 'surface', border: '1px solid border' },
  children: [cover, location, globe, syncChoice],
};

const moreOptions: SchemaNode = {
  type: '$if',
  props: { condition: { $: 'local.moreOpen' }, then: morePanel, else: moreSummary },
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

/** One "starts as" choice as a card: its cover, name, line and what it brings. */
function startCard(options: {
  key: string;
  name: string;
  description: string;
  counts: string;
  cover: SchemaNode;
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
  type: '$if',
  props: {
    condition: { $: '!local.browsing' },
    then: {
      type: 'we-button',
      props: {
        variant: 'bare',
        gap: '150',
        ax: 'start',
        ay: 'center',
        color: 'accent-text',
        fontSize: '150',
        alignSelf: 'start',
        onClick: { $setLocal: 'browsing', value: true },
      },
      children: [{ type: 'we-icon', props: { name: 'book-open', size: 'xs' } }, 'Browse the library for more'],
    },
  },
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
          description: "'No template, records or rules: add views, record types and flows as you need them.'",
          counts: "'Nothing yet'",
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
    browseButton,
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

/** One kit "Also add" offers, as a card: its tile, name, line and who it is by, and a tick. */
const alsoCard: SchemaNode = {
  type: 'Row',
  props: {
    role: 'checkbox',
    tabindex: 0,
    'aria-checked': { $: IN_ALSO },
    'aria-label': { $: 'dna.name' },
    gap: 'peers',
    ay: 'center',
    px: 'item',
    py: '250',
    r: '500',
    cursor: 'pointer',
    border: { $: `${IN_ALSO} ? '1px solid accent-border' : '1px solid border'` },
    bg: { $: `${IN_ALSO} ? 'selected' : 'transparent'` },
    hoverProps: { bg: { $: `${IN_ALSO} ? 'selected' : 'item-hover'` } },
    onClick: TOGGLE_ALSO,
  },
  children: [
    tileIcon({ $: 'dna.icon' }, { $: 'dna.hue' }),
    {
      type: 'Column',
      props: { gap: 'lines', flex: '1', minWidth: '0' },
      children: [
        text([{ $: 'dna.name' }], { fontWeight: 'medium' }),
        {
          type: 'we-text',
          props: { fontSize: '100', color: 'text-muted', truncate: true },
          children: [
            { $: 'dna.description ? dna.description : dna.includes' },
            {
              type: 'we-text',
              props: { inline: true, color: 'text-faint' },
              children: [{ $: `' · ' + ${ORIGIN('dna')}` }],
            },
          ],
        },
      ],
    },
    tick(IN_ALSO),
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
          props: { gap: '150' },
          children: [{ type: '$each', props: { items: { $: ALSO }, as: 'dna' }, children: [alsoCard] }],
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

/** One line of "This space will have": what it is, what it brings, and — for a kit — a way to take it off. */
const willHaveRow: SchemaNode = {
  type: 'Row',
  props: { gap: '250', ay: 'center', px: '200', py: '7px', r: '9px', bg: 'surface' },
  children: [
    // A start card has a key; a kit is an entry of the registry.
    tileIcon({ $: 'dna.icon' }, { $: "dna.key ? '' : dna.hue" }, 'sm'),
    {
      type: 'Column',
      props: { gap: '0', flex: '1', minWidth: '0' },
      children: [
        text([{ $: 'dna.name' }], { fontSize: '100', truncate: true }),
        text([{ $: countsLine('dna') }], { fontSize: '100', color: 'text-muted', truncate: true }),
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: '!dna.key' },
        then: {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'sm',
            square: true,
            color: 'text-muted',
            label: { $: "'Take ' + dna.name + ' off'" },
            onClick: [
              { $setLocal: 'alsoAdd', value: { $: `without(${ALSO_CHOSEN}, dna.id)` } },
              { $setLocal: 'alsoTouched', value: true },
            ],
          },
          children: [{ type: 'we-icon', props: { name: 'x', size: 'xs' } }],
        },
      },
    },
  ],
};

const willHave: SchemaNode = {
  type: 'Column',
  props: { gap: 'tight' },
  children: [
    text(['This space will have'], { tag: 'h3', fontWeight: 'medium', mb: '150' }),
    {
      type: '$if',
      props: {
        condition: { $: `count(${CHOSEN_ENTRIES}) == 0` },
        then: text(['Nothing yet: an empty space, ready for whatever you add.'], {
          fontSize: '100',
          color: 'text-muted',
        }),
      },
    },
    { type: '$each', props: { items: { $: CHOSEN_ENTRIES }, as: 'dna' }, children: [willHaveRow] },
  ],
};

const libraryPane: SchemaNode = {
  type: 'Column',
  props: {
    role: 'complementary',
    'aria-label': 'Library',
    width: '380px',
    flexShrink: '0',
    gap: '250',
    px: '1.125rem',
    py: '400',
    bg: 'chrome',
    overflowY: 'auto',
    borderLeft: '1px solid border',
  },
  children: [
    text(['Library'], { tag: 'h3', fontWeight: 'medium' }),
    {
      type: 'we-input',
      props: {
        label: 'Search the library',
        placeholder: 'Search templates and kits…',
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
    {
      type: 'Column',
      props: { gap: 'related' },
      children: [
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
      ],
    },
    { type: 'Column', props: { flex: '1', minHeight: '200' } },
    willHave,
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
  `sum(made.map(d, d.counts.${key})) + plural(sum(made.map(d, d.counts.${key})), ' ${one}', ' ${many}')`;
const TOTALS = `(${BROWSING} && sum(made.map(d, d.counts.recordTypes + d.counts.flows)) > 0 ? ' · ' + ${TOTAL('recordTypes', 'record type', 'record types')} + ', ' + ${TOTAL('flows', 'flow', 'flows')} : '')`;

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

/** The form: everything but the library. Scrolls on its own while the library is beside it. */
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
          children: [basics, access, moreOptions, startsAs, alsoAdd],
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
    maxWidth: { $: `${BROWSING} ? 'min(1100px, calc(100dvw - 48px))' : 'min(760px, calc(100dvw - 48px))'` },
    maxHeight: 'calc(100dvh - 80px)',
    height: { $: `${BROWSING} ? 'calc(100dvh - 80px)' : 'auto'` },
  },
  $localState: {
    name: { type: 'string', initial: '', validate: [{ rule: 'required', message: 'Name is required' }] },
    description: { type: 'string', initial: '' },
    access: { type: 'string', initial: 'shared' },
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
      The start cards: Hollyhock, then what was picked from the library. Opened on one entry (an installed
      design's "start a space from it"), that entry is a card too, and is what it starts as; opened on a
      kit, the kit is ticked alone. Otherwise it starts as nothing.
    */
    added: {
      type: 'array',
      initial: {
        $: `concat(${EXAMPLES}.filter(e, e.id == '${OFFERED}' && e.id != weApp.chrome.createSpaceDna).map(e, ${exampleItem('e')}), ${ENTRIES}.filter(d, d.startsAs && d.id == weApp.chrome.createSpaceDna).map(d, ${dnaItem('d')}))`,
      },
    },
    startsAs: {
      type: 'string',
      initial: {
        $: `find(${ENTRIES}, { id: weApp.chrome.createSpaceDna }).startsAs ? 'dna:' + weApp.chrome.createSpaceDna : ''`,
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
      type: '$if',
      props: {
        condition: { $: BROWSING },
        then: {
          type: 'Row',
          props: { gap: '0', ay: 'stretch', flex: '1', minHeight: '0', height: '100%' },
          children: [form, libraryPane],
        },
        else: form,
      },
    },
    footer,
    guard.node,
  ],
};
