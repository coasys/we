/**
 * Making a space, in the WE app: what it is called and who it is for, what it starts as, what else it
 * begins with, and a line saying what it will have. Everything else — its cover, where it is, whether
 * it is on the globe, how it syncs — waits behind one summary line, filled in, so most people never
 * open it.
 *
 * ## Starts as, and Also add
 *
 * One choice of what the space starts as: an entry that brings a space template (`dna.startsAs`), or
 * nothing at all. Then any number of the rest — kits that add words, flows and rules to whatever the
 * space looks like. Both come from the one registry (`weApp.spaces.socialDna`), so which is which is
 * the data's say, not this file's. What is chosen until somebody chooses is the store's default
 * (`defaultSocialDna`), split the same way.
 *
 * ## Whose dialog this is
 *
 * WE's. An app can bring its own (`Bundle.createSpace`); the Coasys app keeps the form it has always
 * had, placed as the host part `host.createSpace.form`.
 *
 * Named `.schema.ts` so `pnpm --filter @we/schema-shared validate` checks it.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { discardGuard, field } from '@we/template-kit';

const close = { $invoke: 'weApp.chrome.setCreateSpaceOpen', args: [false] };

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

/** The sharing option chosen, or the store's default until somebody chooses. */
const SHARING =
  'find(weApp.spaces.sharingOptions, { value: local.sharing ? local.sharing : weApp.spaces.defaultSharing })';
const SHARED = "local.access == 'shared'";

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

const heading = (label: string, hint?: string): SchemaNode => ({
  type: 'Column',
  props: { gap: '100' },
  children: [
    text([label], { variant: 'label' }),
    ...(hint ? [text([hint], { variant: 'footnote', color: 'text-faint' })] : []),
  ],
});

/** Forgets a server choice, for when the control it was made in goes away. */
const forgetServer = [
  { $setLocal: 'server', value: '' },
  { $setLocal: 'customServer', value: '' },
];

/** One "starts as" choice as a card: chosen, or a press away. `id` is the entry's, '' for empty. */
function startCard(options: {
  id: string;
  icon: string;
  name: string;
  description: string;
  includes?: string;
}): SchemaNode {
  const chosen = `${START} == ${options.id}`;
  return {
    type: 'Column',
    props: {
      role: 'radio',
      tabindex: 0,
      'aria-checked': { $: chosen },
      gap: '100',
      p: '300',
      r: '400',
      minWidth: '0',
      cursor: 'pointer',
      border: { $: `${chosen} ? '1px solid accent' : '1px solid border'` },
      bg: { $: `${chosen} ? 'accent-soft' : 'surface'` },
      hoverProps: { borderColor: 'border-hover' },
      onClick: [
        { $setLocal: 'startsAs', value: { $: options.id } },
        { $setLocal: 'startTouched', value: true },
      ],
    },
    children: [
      {
        type: 'Row',
        props: { gap: '200', ay: 'center' },
        children: [
          {
            type: 'we-icon',
            props: { name: { $: options.icon }, color: { $: `${chosen} ? 'accent' : 'text-muted'` } },
          },
          text([{ $: options.name }], { fontWeight: 'medium', flex: '1', truncate: true }),
          {
            type: '$if',
            props: {
              condition: { $: chosen },
              then: { type: 'we-icon', props: { name: 'check-circle', color: 'accent' } },
            },
          },
        ],
      },
      text([{ $: options.description }], { variant: 'footnote', color: 'text-muted', lines: 2 }),
      ...(options.includes
        ? [
            {
              type: '$if',
              props: {
                condition: { $: options.includes },
                then: text([{ $: options.includes }], { variant: 'footnote', color: 'text-faint', truncate: true }),
              },
            } as SchemaNode,
          ]
        : []),
    ],
  };
}

const startsAs: SchemaNode = {
  type: 'Column',
  props: { gap: '300' },
  children: [
    heading('Starts as', 'How the space looks and what it has to begin with. You can change it later.'),
    {
      type: 'Grid',
      props: { columns: { $: 'surface.width >= 480 ? 2 : 1' }, gap: '200' },
      children: [
        {
          type: '$each',
          props: { items: { $: STARTS }, as: 'dna' },
          children: [
            startCard({
              id: 'dna.id',
              icon: 'dna.icon',
              name: 'dna.name',
              description: 'dna.description',
              includes: 'dna.includes',
            }),
          ],
        },
        startCard({
          id: "''",
          icon: "'circle-dashed'",
          name: "'Nothing to begin with'",
          description: "'No template, records or rules: add views, record types and flows as you need them.'",
        }),
      ],
    },
  ],
};

const IN_ALSO = `indexOf(${ALSO_CHOSEN}, dna.id) >= 0`;

const alsoAdd: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${ALSO}) > 0` },
    then: {
      type: 'Column',
      props: { gap: '200' },
      children: [
        heading('Also add', 'Optional. Each adds words, flows or rules to whatever the space starts as.'),
        {
          type: '$each',
          props: { items: { $: ALSO }, as: 'dna' },
          children: [
            {
              type: 'Row',
              props: { gap: '300', ay: 'center' },
              children: [
                {
                  type: 'we-checkbox',
                  props: {
                    label: { $: 'dna.name' },
                    checked: { $: IN_ALSO },
                    onChange: [
                      {
                        $setLocal: 'alsoAdd',
                        value: { $: `${IN_ALSO} ? without(${ALSO_CHOSEN}, dna.id) : concat(${ALSO_CHOSEN}, [dna.id])` },
                      },
                      { $setLocal: 'alsoTouched', value: true },
                    ],
                  },
                },
                { type: 'we-icon', props: { name: { $: 'dna.icon' }, color: 'text-muted' } },
                {
                  type: 'Column',
                  props: { gap: '0', flex: '1', minWidth: '0' },
                  children: [
                    text([{ $: 'dna.name' }], { fontWeight: 'medium' }),
                    text([{ $: 'dna.includes ? dna.includes : dna.description' }], {
                      variant: 'footnote',
                      color: 'text-faint',
                      truncate: true,
                    }),
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  },
};

/** "This space will have…": each entry chosen, with what it brings, and a way to take it off. */
const willHave: SchemaNode = {
  type: 'Column',
  props: { gap: '200', p: '300', r: '400', bg: 'surface-sunken' },
  children: [
    text(['This space will have…'], { variant: 'label' }),
    {
      type: '$if',
      props: {
        condition: { $: `count(${CHOSEN}) == 0` },
        then: text(['Nothing yet: an empty space, ready for whatever you add.'], {
          variant: 'footnote',
          color: 'text-muted',
        }),
      },
    },
    {
      type: '$each',
      props: { items: { $: `${CHOSEN}.map(c, find(${ENTRIES}, { id: c }))` }, as: 'dna' },
      children: [
        {
          type: 'Row',
          props: { gap: '200', ay: 'center' },
          children: [
            { type: 'we-icon', props: { name: { $: 'dna.icon' }, size: 'sm', color: 'text-muted' } },
            {
              type: 'we-text',
              props: { variant: 'footnote', flex: '1', minWidth: '0', truncate: true },
              children: [{ $: "dna.name + (dna.includes ? ' — ' + dna.includes : '')" }],
            },
            {
              type: 'we-button',
              props: {
                variant: 'ghost',
                size: 'sm',
                square: true,
                label: { $: "'Take ' + dna.name + ' off'" },
                onClick: {
                  $if: {
                    condition: { $: `dna.id == ${START}` },
                    then: [
                      { $setLocal: 'startsAs', value: '' },
                      { $setLocal: 'startTouched', value: true },
                    ],
                    else: [
                      { $setLocal: 'alsoAdd', value: { $: `without(${ALSO_CHOSEN}, dna.id)` } },
                      { $setLocal: 'alsoTouched', value: true },
                    ],
                  },
                },
              },
              children: [{ type: 'we-icon', props: { name: 'x' } }],
            },
          ],
        },
      ],
    },
  ],
};

/** Personal or shared: who the space is for, said first. */
const access: SchemaNode = {
  type: 'Row',
  props: { gap: '300', ay: 'center' },
  children: [
    {
      type: 'Column',
      props: { gap: '100', flex: '1' },
      children: [
        text([{ $: `${SHARED} ? 'Shared space' : 'Personal space'` }], { fontWeight: 'medium' }),
        text([{ $: `${SHARED} ? 'Anyone with the link can join' : 'Only you'` }], {
          variant: 'footnote',
          color: 'text-faint',
        }),
      ],
    },
    {
      type: 'we-switch',
      props: {
        checked: { $: SHARED },
        label: 'Shared space',
        onChange: [
          {
            $if: {
              condition: { $: 'event.detail' },
              then: { $setLocal: 'access', value: 'shared' },
              else: [
                { $setLocal: 'access', value: 'personal' },
                { $setLocal: 'discovery', value: 'hidden' },
                ...forgetServer,
              ],
            },
          },
        ],
      },
    },
  ],
};

/** What "More options" holds, in a line, so it never has to be opened to know. */
const MORE_SUMMARY = `(${SHARED} ? (count(weApp.spaces.sharingOptions) > 0 ? 'Syncs through ' + ${SHARING}.label : 'Shared') + ' · ' + (local.discovery == 'listed' ? 'On the globe' : 'Not on the globe') : 'Only on your devices') + ' · ' + (local.location ? (local.location.city ? local.location.city : 'Pinned on the map') : 'No location') + (local.coverImage ? ' · Cover picture' : '')`;

const syncChoice: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${SHARED} && count(weApp.spaces.sharingOptions) > 0` },
    then: {
      type: 'Column',
      props: { gap: '200' },
      children: [
        heading('How it syncs', 'Fixed once the space is made: a space cannot change how it syncs afterwards.'),
        {
          type: '$if',
          props: {
            condition: { $: 'count(weApp.spaces.sharingOptions) > 1' },
            then: {
              type: 'we-select',
              props: {
                label: 'How it syncs',
                value: { $: 'local.sharing ? local.sharing : weApp.spaces.defaultSharing' },
                options: { $: 'weApp.spaces.sharingOptions' },
                onChange: [{ $setLocal: 'sharing', value: { $: 'event.detail' } }, ...forgetServer],
              },
            },
          },
        },
        text([{ $: `${SHARING}.description` }], { variant: 'footnote', color: 'text-muted' }),
        {
          type: '$if',
          props: {
            condition: { $: `count(${SHARING}.servers) > 0` },
            then: {
              type: 'Column',
              props: { gap: '200' },
              children: [
                {
                  type: 'we-select',
                  props: {
                    label: 'Server',
                    value: { $: `local.server ? local.server : first(${SHARING}.servers).value` },
                    options: { $: `${SHARING}.servers` },
                    onChange: { $setLocal: 'server', value: { $: 'event.detail' } },
                  },
                },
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
      ],
    },
  },
};

const location: SchemaNode = {
  type: 'Column',
  props: { gap: '200' },
  children: [
    heading('Where it is', 'Optional. A pin on the map, and the place in words.'),
    {
      type: 'we-location-picker',
      props: {
        latitude: { $: 'local.location.latitude' },
        longitude: { $: 'local.location.longitude' },
        placeholder: 'Pin your space on the globe…',
        onChange: { $setLocal: 'location', value: { $: 'event.detail' } },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: 'local.location' },
        then: {
          type: 'Row',
          props: { gap: '300' },
          children: [
            {
              type: 'we-input',
              props: {
                flex: '1',
                label: 'City',
                value: { $: 'local.location.city' },
                placeholder: 'City…',
                onInput: { $setLocal: 'location', merge: { city: { $: 'event.detail' } } },
              },
            },
            {
              type: 'we-input',
              props: {
                flex: '1',
                label: 'Country',
                value: { $: 'local.location.country' },
                placeholder: 'Country…',
                onInput: { $setLocal: 'location', merge: { country: { $: 'event.detail' } } },
              },
            },
          ],
        },
      },
    },
  ],
};

const globe: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: SHARED },
    then: {
      type: 'Column',
      props: { gap: '200' },
      children: [
        {
          type: 'Row',
          props: { gap: '300', ay: 'center' },
          children: [
            {
              type: 'Column',
              props: { gap: '100', flex: '1' },
              children: [
                text(['List it on the globe'], { variant: 'label' }),
                text([{ $: '`Shown on the ${appearance.brand.name} discovery globe, where anybody can find it.`' }], {
                  variant: 'footnote',
                  color: 'text-faint',
                }),
              ],
            },
            {
              type: 'we-switch',
              props: {
                checked: { $: "local.discovery == 'listed'" },
                label: 'List it on the globe',
                disabled: { $: '!weApp.spaces.globalDataset' },
                onChange: { $setLocal: 'discovery', value: { $: "event.detail ? 'listed' : 'hidden'" } },
              },
            },
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.spaces.globalSpaceConfigured && !weApp.spaces.globalDataset' },
            then: text([{ $: '`Join the ${appearance.brand.name} discovery space to list your space globally.`' }], {
              variant: 'footnote',
              color: 'text-muted',
            }),
          },
        },
      ],
    },
  },
};

const cover: SchemaNode = {
  type: 'Column',
  props: { gap: '200' },
  children: [
    heading('Cover picture', 'Optional. The banner across the top of the space.'),
    {
      type: 'EditableImage',
      props: {
        src: { $: 'local.coverImage' },
        alt: 'Cover image',
        fit: 'cover',
        width: '100%',
        aspect: 4 / 1,
        r: 'surface',
        placeholderIcon: 'panorama',
        uploadLabel: 'Cover image',
        editLabel: 'Change cover image',
        onImageChange: { $setLocal: 'coverImage', value: { $: 'event' } },
      },
    },
  ],
};

/** "More options": one line saying what will happen, which opens onto the settings behind it. */
const moreOptions: SchemaNode = {
  type: 'Column',
  props: { gap: '300', pt: '300', borderTop: '1px solid border' },
  children: [
    {
      type: 'Row',
      props: {
        role: 'button',
        tabindex: 0,
        'aria-expanded': { $: 'local.moreOpen' },
        gap: '200',
        ay: 'center',
        cursor: 'pointer',
        onClick: { $setLocal: 'moreOpen', value: { $: '!local.moreOpen' } },
      },
      children: [
        { type: 'we-icon', props: { name: { $: "local.moreOpen ? 'caret-down' : 'caret-right'" }, size: 'sm' } },
        text(['More options'], { variant: 'label' }),
        text([{ $: MORE_SUMMARY }], {
          variant: 'footnote',
          color: 'text-faint',
          flex: '1',
          minWidth: '0',
          truncate: true,
        }),
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: 'local.moreOpen' },
        then: { type: 'Column', props: { gap: '500' }, children: [syncChoice, globe, location, cover] },
      },
    },
  ],
};

const guard = discardGuard({
  dirty: {
    $: 'local.name || local.description || local.avatar || local.coverImage || local.location || local.customServer',
  },
  close,
  title: 'Discard this space?',
  body: 'The name, description and images you have entered will be lost. The space has not been created yet.',
  discardLabel: 'Discard',
});

export const createSpaceDialog: SchemaNode = {
  type: 'we-modal',
  props: { size: 'md', close: guard.close },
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
    submitting: { type: 'boolean', initial: false },
    ...guard.localState,
  },
  children: [
    { type: 'we-text', props: { variant: 'heading-md' }, slot: 'header', children: ['New space'] },
    {
      type: '$surface',
      props: { width: '100%' },
      children: [
        {
          type: 'Column',
          props: { gap: '500', width: '100%' },
          children: [
            {
              type: 'Row',
              props: { gap: '400', ay: 'start' },
              children: [
                {
                  type: 'EditableImage',
                  props: {
                    src: { $: 'local.avatar' },
                    alt: 'Space picture',
                    fit: 'cover',
                    width: { $: "surface.width >= 400 ? '72px' : '56px'" },
                    height: { $: "surface.width >= 400 ? '72px' : '56px'" },
                    r: 'avatar',
                    placeholderIcon: 'image',
                    uploadLabel: 'Space picture',
                    editLabel: 'Change space picture',
                    fontSize: '200',
                    onImageChange: { $setLocal: 'avatar', value: { $: 'event' } },
                  },
                },
                {
                  type: 'Column',
                  props: { gap: '300', flex: '1', minWidth: '0' },
                  children: [
                    field({ name: 'name', label: 'Name', placeholder: 'What is it called?', validated: true }),
                    field({
                      name: 'description',
                      label: 'Description',
                      placeholder: 'What is it for? (optional)',
                      control: 'textarea',
                      props: { rows: 2 },
                    }),
                  ],
                },
              ],
            },
            access,
            startsAs,
            alsoAdd,
            willHave,
            moreOptions,
          ],
        },
      ],
    },
    {
      type: 'Row',
      slot: 'footer',
      props: { gap: '300', ax: 'end' },
      children: [
        { type: 'we-button', props: { variant: 'soft', text: 'Cancel', onClick: guard.close } },
        {
          type: 'we-button',
          props: {
            text: 'Create space',
            height: '40px',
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
    },
    guard.node,
  ],
};
