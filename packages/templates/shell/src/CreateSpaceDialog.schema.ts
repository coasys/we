/**
 * Making a space, in the WE app: its picture, name and line, whether it is shared, what it starts as
 * and what else it begins with, and a footer saying what that comes to. Everything else — its cover,
 * where it is, whether it is on the globe, how it syncs — waits behind one summary line, filled in,
 * so most people never open it.
 *
 * ## Starts as, and Also add
 *
 * One choice of what the space starts as: an entry that brings a space template (`dna.startsAs`), or
 * nothing at all. Then any number of the rest — kits that add words, flows and rules to whatever the
 * space looks like. Both come from the one registry (`weApp.spaces.socialDna`), so which is which is
 * the data's say, not this file's. What is chosen until somebody chooses is the store's default
 * (`defaultSocialDna`), split the same way. Each starter's card is drawn in its entry's own hue, so
 * the cards differ without anybody choosing a picture for them.
 *
 * ## The library pane
 *
 * "Browse the library for more" widens the dialog with the library beside it: every kit the registry
 * offers, searchable, each saying who it is by and what it adds, and below them what the space will
 * have, each a press from being taken off. The same entries "Also add" lists, so the two never
 * disagree; the space panel's picker (`spaces/spacePicker.ts`) adds to a space that exists, which a
 * dialog making one cannot.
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

import { tileIcon } from './spaces/panelParts.ts';

const ENTRIES = 'weApp.spaces.socialDna';
const STARTS = `filter(${ENTRIES}, { startsAs: true })`;
const ALSO = `filter(${ENTRIES}, { startsAs: false })`;

/** What it starts as until somebody chooses: the first of the store's default that starts a space. */
const DEFAULT_START = `(first(weApp.spaces.defaultSocialDna.filter(d, find(${ENTRIES}, { id: d }).startsAs)) ?? '')`;
/** What it starts as: an entry's id, or '' for nothing. */
const START = `(local.startTouched ? local.startsAs : ${DEFAULT_START})`;
/** What else it begins with: ids. */
const ALSO_CHOSEN = `(local.alsoTouched ? local.alsoAdd : weApp.spaces.defaultSocialDna.filter(d, !find(${ENTRIES}, { id: d }).startsAs))`;
/** Every entry the space is made with, its start first: what `createSpace` takes. */
const CHOSEN = `distinct(${START} ? [${START}] : [], ${ALSO_CHOSEN})`;
/** The same, as entries. */
const CHOSEN_ENTRIES = `${CHOSEN}.map(c, find(${ENTRIES}, { id: c }))`;

/** The sharing option chosen, or the store's default until somebody chooses. */
const SHARING_VALUE = '(local.sharing ? local.sharing : weApp.spaces.defaultSharing)';
const SHARING = `find(weApp.spaces.sharingOptions, { value: ${SHARING_VALUE} })`;
const SHARED = "local.access == 'shared'";
/** The server a server option syncs through: the one chosen, or its first. */
const SERVER_VALUE = `(local.server ? local.server : first(${SHARING}.servers).value)`;

/** Wider while the library is open beside the form. */
const BROWSING = 'local.browsing';

/** Who an entry is by, in a word: the deployment's, or this person's own. */
const ORIGIN = (dna: string) => `(${dna}.origin == 'installed' ? 'yours' : 'by ' + appearance.brand.name)`;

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

/** An entry's cover: a gradient in its own hue, drawn by the theme's palette. */
const COVER = (dna: string): SchemaProp => ({
  $: `'linear-gradient(135deg, ' + ${dna}.hue + '-text, ' + ${dna}.hue + '-border)'`,
});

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

/** One "starts as" choice as a card: its cover, name, line and what it brings. `id` is the entry's, '' for empty. */
function startCard(options: {
  id: string;
  name: string;
  description: string;
  counts: string;
  cover: SchemaNode;
}): SchemaNode {
  const chosen = `${START} == ${options.id}`;
  return {
    type: 'Column',
    props: {
      role: 'radio',
      tabindex: 0,
      'aria-checked': { $: chosen },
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
        { $setLocal: 'startsAs', value: { $: options.id } },
        { $setLocal: 'startTouched', value: true },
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
          props: { items: { $: STARTS }, as: 'dna' },
          children: [
            startCard({
              id: 'dna.id',
              name: 'dna.name',
              description: 'dna.description',
              counts: countsLine('dna'),
              cover: { type: 'Column', props: { height: '84px', flexShrink: '0', bgImage: COVER('dna') } },
            }),
          ],
        },
        startCard({
          id: "''",
          name: "'Nothing to begin with'",
          description: "'No template, records or rules: add views, record types and flows as you need them.'",
          counts: "'Nothing yet'",
          cover: {
            type: 'Column',
            props: {
              height: '84px',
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
        {
          type: '$if',
          props: {
            condition: { $: `!${BROWSING}` },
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
        },
      ],
    },
  },
};

// ── The library, beside the form ─────────────────────────────────────────────────────────────

/** The kits the library offers, narrowed by what is typed in its search. */
const FOUND = `${ALSO}.filter(dna, contains(dna.name + ' ' + dna.description + ' ' + dna.includes, local.librarySearch))`;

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

/** One line of "This space will have": what it is, what it brings, and — for a kit — a way to take it off. */
const willHaveRow: SchemaNode = {
  type: 'Row',
  props: { gap: '250', ay: 'center', px: '200', py: '7px', r: '9px', bg: 'surface' },
  children: [
    tileIcon({ $: 'dna.icon' }, { $: `dna.id == ${START} ? '' : dna.hue` }, 'sm'),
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
        condition: { $: `dna.id != ${START}` },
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
        condition: { $: `count(${CHOSEN}) == 0` },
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
        placeholder: 'Search packs…',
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
        { type: '$each', props: { items: { $: FOUND }, as: 'dna' }, children: [libraryCard] },
        {
          type: '$if',
          props: {
            condition: { $: `count(${FOUND}) == 0` },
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
          {
            $if: {
              condition: { $: "formValid() && (local.server != 'custom' || local.customServer)" },
              then: {
                $invoke: 'weApp.spaces.createSpace',
                args: [
                  { $: 'local.name' },
                  { $: 'local.description' },
                  { $: 'local.access' },
                  { $: 'local.discovery' },
                  { $: 'local.avatar' },
                  { $: 'local.coverImage' },
                  { $: 'local.location' },
                  { $: 'local.sharing' },
                  { $: "local.server == 'custom' ? local.customServer : local.server" },
                  { $: CHOSEN },
                ],
                onSuccess: [
                  { $invoke: 'weApp.chrome.setCreateSpaceOpen', args: [false] },
                  { $invoke: 'navigation.navigateToSpace', args: [{ $: 'result' }] },
                ],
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
      Opened on one entry (an installed design's "start a space from it"), the space starts as that
      entry and nothing else is added: the dialog was asked for that space, not the default one.
    */
    startsAs: { type: 'string', initial: { $: "weApp.chrome.createSpaceDna ?? ''" } },
    startTouched: { type: 'boolean', initial: { $: 'weApp.chrome.createSpaceDna ? true : false' } },
    alsoAdd: { type: 'array', initial: [] },
    alsoTouched: { type: 'boolean', initial: { $: 'weApp.chrome.createSpaceDna ? true : false' } },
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
