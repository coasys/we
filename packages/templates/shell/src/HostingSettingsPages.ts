/**
 * Settings → Devices: the two halves of the hosting index.
 *
 * **Find a host** — the list a person reads before adding a cloud device: Coasys cloud first, then
 * "Another host", the hosts the index lists, then "Add by its address", an address typed in. The index
 * is a convenience and never the only way to a host, so the address field stays when the index does
 * not answer.
 * Choosing an entry calls `weApp.hosting.choose` (or `chooseAddress`), which records it in
 * `weApp.hosting.chosen` and starts "Add a cloud device" with that host (`weApp.devices.addCloudDevice`).
 * This is the one place an address is typed; the Add a cloud device card has none.
 *
 * **Earn with it** — for an operator's device: the text of its listing, List, Withdraw, and what the
 * index says about it now (listed, can't be reached, removed and why).
 *
 * Every word comes worded from the `weApp.hosting` contract, so these nodes only arrange. Nothing here
 * is offered to a space template: `hosting` is in the chrome tier only.
 */
import type { SchemaNode } from '@we/schema-shared';

const card = (children: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props: { gap: 'peers', p: '400', bg: 'surface', r: 'surface', border: '1px solid border' },
  children,
});

const title = (text: string, blurb: string): SchemaNode => ({
  type: 'Column',
  props: { gap: 'tight' },
  children: [
    { type: 'we-text', props: { variant: 'heading-sm', tag: 'h2' }, children: [text] },
    { type: 'we-text', props: { variant: 'body', color: 'text-muted' }, children: [blurb] },
  ],
});

const muted = (children: SchemaNode['children']): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'footnote', color: 'text-muted' },
  children,
});

const alert = (condition: string, tone: string, text: string): SchemaNode => ({
  type: '$if',
  props: { condition: { $: condition }, then: { type: 'we-alert', props: { tone }, children: [{ $: text }] } },
});

// ─── Find a host ────────────────────────────────────────────────────────────────

const hostRow: SchemaNode = {
  type: 'Column',
  props: { gap: 'related', p: '300', bg: 'surface', r: 'control', border: '1px solid border' },
  children: [
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center', ax: 'between', wrap: true },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center' },
          children: [
            { type: 'we-text', props: { fontWeight: 'semibold' }, children: [{ $: 'host.name' }] },
            {
              type: '$if',
              props: {
                condition: { $: 'host.runByCoasys' },
                then: { type: 'we-badge', props: { tone: 'accent' }, children: ['Run by Coasys'] },
              },
            },
          ],
        },
        {
          type: 'we-button',
          props: {
            variant: 'soft',
            size: 'sm',
            disabled: { $: '!host.joinable || !weApp.devices.canAddCloudDevice' },
            onClick: { $invoke: 'weApp.hosting.choose', args: [{ $: 'host.id' }] },
          },
          children: ['Choose'],
        },
      ],
    },
    {
      type: '$if',
      props: { condition: { $: "host.details != ''" }, then: muted([{ $: 'host.details' }]) },
    },
    muted([{ $: 'host.signup' }]),
    { type: '$if', props: { condition: { $: "host.charge != ''" }, then: muted([{ $: 'host.charge' }]) } },
    {
      type: '$if',
      props: { condition: { $: "host.models != ''" }, then: muted([{ $: '`Runs ${host.models}`' }]) },
    },
    { type: '$if', props: { condition: { $: "host.address != ''" }, then: muted([{ $: 'host.address' }]) } },
  ],
};

const anotherHost: SchemaNode = card([
  { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Add by its address'] },
  muted(['Enter the address of a host you know, like riverbank.example.']),
  {
    type: 'we-input',
    props: {
      label: 'Address',
      placeholder: 'riverbank.example',
      value: { $: 'weApp.hosting.address' },
      onInput: { $invoke: 'weApp.hosting.setAddress', args: [{ $: 'event.detail' }] },
    },
  },
  alert("weApp.hosting.addressProblem != ''", 'warning', 'weApp.hosting.addressProblem'),
  {
    type: 'Row',
    props: { ax: 'end' },
    children: [
      {
        type: 'we-button',
        props: {
          variant: 'soft',
          size: 'sm',
          disabled: {
            $: "weApp.hosting.address == '' || weApp.hosting.addressProblem != '' || !weApp.devices.canAddCloudDevice",
          },
          onClick: { $invoke: 'weApp.hosting.chooseAddress' },
        },
        children: ['Choose this host'],
      },
    ],
  },
]);

const chosenCard: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.hosting.chosen' },
    then: card([
      { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Host chosen'] },
      {
        type: 'we-text',
        props: { fontFamily: 'mono', variant: 'footnote' },
        children: [
          {
            $: "weApp.hosting.chosen.kind == 'listed' ? (weApp.hosting.chosen.host.runByCoasys ? 'Coasys cloud' : weApp.hosting.chosen.host.url) : weApp.hosting.chosen.url",
          },
        ],
      },
      {
        type: 'Row',
        props: { ax: 'end' },
        children: [
          {
            type: 'we-button',
            props: { variant: 'ghost', size: 'sm', onClick: { $invoke: 'weApp.hosting.clearChoice' } },
            children: ['Choose another'],
          },
        ],
      },
    ]),
  },
};

/** The list of hosts, read when the person asks for it: reading it reaches the network. */
export const findHostSection: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers' },
  children: [
    title('Find a host', 'Coasys cloud, another host from the hosting index, or a host you add by its address.'),
    { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Another host'] },
    {
      type: '$if',
      props: {
        condition: { $: "weApp.hosting.hostListState == 'unconfigured'" },
        then: muted(['This app is not set up to read the hosting index. "Add by its address" still works.']),
        else: {
          type: 'Column',
          props: { gap: 'peers' },
          children: [
            {
              type: 'Row',
              props: { gap: 'related', ay: 'center' },
              children: [
                {
                  type: 'we-button',
                  props: {
                    variant: 'soft',
                    size: 'sm',
                    loading: { $: "weApp.hosting.hostListState == 'loading'" },
                    onClick: { $invoke: 'weApp.hosting.loadHosts' },
                  },
                  children: [
                    {
                      $: "weApp.hosting.hostListState == 'idle' ? 'Show hosts' : 'Refresh the list'",
                    },
                  ],
                },
              ],
            },
            {
              type: '$if',
              props: {
                condition: { $: "weApp.hosting.hostListState == 'down'" },
                then: {
                  type: 'we-alert',
                  props: { tone: 'warning' },
                  children: [
                    { $: 'weApp.hosting.hostListError' },
                    {
                      type: 'we-button',
                      props: { variant: 'ghost', size: 'sm', onClick: { $invoke: 'weApp.hosting.loadHosts' } },
                      children: ['Try again'],
                    },
                  ],
                },
              },
            },
            {
              type: '$if',
              props: {
                condition: { $: "weApp.hosting.hostListState == 'ready' && weApp.hosting.hosts.length == 0" },
                then: muted(['The hosting index lists no hosts yet.']),
              },
            },
            {
              type: 'Column',
              props: { gap: 'related' },
              children: [
                { type: '$each', props: { items: { $: 'weApp.hosting.hosts' }, as: 'host' }, children: [hostRow] },
              ],
            },
          ],
        },
      },
    },
    anotherHost,
    chosenCard,
  ],
};

// ─── Earn with it ───────────────────────────────────────────────────────────────

/** A labelled field of the listing: `we-input` draws no label of its own, so `we-form-field` holds it. */
const field = (label: string, name: string, placeholder: string, multiline = false): SchemaNode => ({
  type: 'we-form-field',
  props: { label },
  children: [
    {
      type: multiline ? 'we-textarea' : 'we-input',
      props: {
        placeholder,
        ...(multiline ? { rows: 3 } : {}),
        value: { $: `weApp.hosting.draft.${name}` },
        onInput: { $invoke: 'weApp.hosting.setDraftField', args: [name, { $: 'event.detail' }] },
      },
    },
  ],
});

const listingState: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.hosting.listing' },
    then: card([
      {
        type: 'Row',
        props: { gap: 'related', ay: 'center', wrap: true },
        children: [
          { type: 'we-text', props: { fontWeight: 'semibold' }, children: [{ $: 'weApp.hosting.listing.name' }] },
          {
            type: 'we-badge',
            props: { tone: { $: 'weApp.hosting.listing.tone' } },
            children: [{ $: 'weApp.hosting.listing.label' }],
          },
        ],
      },
      muted([{ $: 'weApp.hosting.listing.line' }]),
      muted([{ $: 'weApp.hosting.listing.address' }]),
      {
        type: '$if',
        props: {
          condition: { $: "weApp.hosting.listing.models != ''" },
          then: muted([{ $: '`Runs ${weApp.hosting.listing.models}`' }]),
        },
      },
      {
        type: '$each',
        props: { items: { $: 'weApp.hosting.listing.rates' }, as: 'rate' },
        children: [muted([{ $: 'rate' }])],
      },
      {
        type: '$if',
        props: {
          condition: { $: '!weApp.hosting.listing.confirmed' },
          then: muted(['Shown from what this device remembers. The index has not confirmed it.']),
        },
      },
    ]),
  },
};

/** Whether this device is on the hosting index, and the words to put it there. */
export const earnWithItSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.hosting.available' },
    then: {
      type: 'Column',
      props: { gap: 'peers' },
      children: [
        title(
          'Earn with it',
          'List this device on the hosting index so people can find it and add it as a cloud device.',
        ),
        alert(
          "weApp.hosting.indexError != ''",
          'warning',
          '`The hosting index does not answer. ${weApp.hosting.indexError}`',
        ),
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.hosting.noOperator' },
            then: muted(['This identity cannot offer devices yet.']),
            else: {
              type: '$if',
              props: {
                condition: { $: 'weApp.hosting.notAllowed' },
                then: muted(['This identity cannot offer devices yet. The hosting index does not list it.']),
                else: {
                  type: 'Column',
                  props: { gap: 'peers' },
                  children: [
                    listingState,
                    field('Name', 'name', 'Riverbank'),
                    field('Where', 'location', 'Lyon'),
                    field('Address', 'url', 'riverbank.example'),
                    field('Listing text', 'description', 'Who it is for and what it offers', true),
                    alert(
                      "weApp.hosting.problem != '' && weApp.hosting.draft.name != ''",
                      'warning',
                      'weApp.hosting.problem',
                    ),
                    alert("weApp.hosting.error != ''", 'danger', 'weApp.hosting.error'),
                    {
                      type: 'Row',
                      props: { gap: 'related', ax: 'end' },
                      children: [
                        {
                          type: '$if',
                          props: {
                            condition: { $: 'weApp.hosting.isListed' },
                            then: {
                              type: 'we-button',
                              props: {
                                variant: 'ghost',
                                size: 'sm',
                                loading: { $: 'weApp.hosting.withdrawing' },
                                disabled: { $: 'weApp.hosting.publishing' },
                                onClick: { $invoke: 'weApp.hosting.withdraw' },
                              },
                              children: ['Withdraw'],
                            },
                          },
                        },
                        {
                          type: 'we-button',
                          props: {
                            variant: 'solid',
                            size: 'sm',
                            disabled: { $: "weApp.hosting.problem != '' || weApp.hosting.withdrawing" },
                            loading: { $: 'weApp.hosting.publishing' },
                            onClick: { $invoke: 'weApp.hosting.publish' },
                          },
                          children: [{ $: "weApp.hosting.isListed ? 'Update the listing' : 'List'" }],
                        },
                      ],
                    },
                  ],
                },
              },
            },
          },
        },
      ],
    },
  },
};
