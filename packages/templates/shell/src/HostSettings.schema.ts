/**
 * Who is running the node this session is talking to.
 *
 * Absent entirely on the desktop hosts and on a local executor: `sessionStore.host` is only set for
 * a node chosen from the hosting directory, so its presence *is* the question "am I on someone
 * else's machine". Telling a user their data is on their own computer would be noise.
 *
 * It exists because WE was silent about this. An agent could be running on a metered node, paying
 * per operation, with no indication anywhere in the app that a node, an operator or a balance were
 * involved — and would first learn about credits by running out of them mid-call.
 *
 * Read-only throughout. Everything here belongs to whoever runs the node; the connect UI is where it
 * is chosen and changed, and this is the app reporting where it ended up.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

/** One label-and-value line, omitted when there is no value rather than shown as blank. */
function detail(label: string, value: SchemaProp): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: value,
      then: {
        type: 'Row',
        props: { gap: 'peers', ay: 'start', ax: 'between', wrap: true },
        children: [
          { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: [label] },
          {
            type: 'we-text',
            props: { variant: 'footnote', textAlign: 'right' },
            children: [value],
          },
        ],
      },
    },
  };
}

const identity: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', ay: 'center' },
  children: [
    {
      type: 'we-avatar',
      props: {
        image: { $: 'weApp.session.host.imageUrl' },
        initials: { $: 'weApp.session.host.name' },
        size: 'md',
      },
    },
    {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        {
          type: 'we-text',
          props: { variant: 'body', fontWeight: 'medium' },
          children: [{ $: 'weApp.session.host.name' }],
        },
        {
          // Tested on the container, not the field: `host` present with no description is a host
          // that did not write one, and `host` absent is a section that should not be rendering.
          type: '$if',
          props: {
            condition: { $: 'weApp.session.host.description' },
            then: {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-muted' },
              children: [{ $: 'weApp.session.host.description' }],
            },
          },
        },
      ],
    },
  ],
};

/**
 * The balance of any hosted session, with a way to add credits.
 *
 * `freeAccess` is not the same as a zero balance: on a free node the number is meaningless, so a free
 * host reads "Free on this host" and offers no top-up. "Add credits" opens the host's own screen
 * (`core:creditsGate`, the one top-up in WE) and does not draw a second one here.
 *
 * On Plan & usage rather than in the host's details: credits are the person's usage of their plan,
 * and that page is where they look for it. The host section says who runs the node and what it can do.
 */
export const hostCredits: SchemaNode = {
  type: '$if',
  props: {
    // `billing` is the live balance of any hosted session, a password's or a device key's; `hostAccount` is
    // what the host said once at sign-in, and a key session has none.
    condition: { $: 'weApp.session.billing' },
    then: {
      type: 'Row',
      props: { gap: 'peers', ay: 'center', ax: 'between', bg: 'surface', r: '300', px: 'item', py: 'item' },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center' },
          children: [
            { type: 'we-icon', props: { name: 'lightning', color: 'text-muted' } },
            { type: 'we-text', props: { variant: 'footnote' }, children: ['Credits'] },
          ],
        },
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'center' },
          children: [
            {
              type: 'we-text',
              props: { variant: 'footnote' },
              children: [
                {
                  $: "weApp.session.billing.free ? 'Free on this host' : (weApp.session.billing.balance ? weApp.session.billing.balance : 'Checking…')",
                },
              ],
            },
            {
              type: '$if',
              props: {
                condition: { $: '!weApp.session.billing.free' },
                then: {
                  type: 'we-button',
                  props: { size: 'sm', variant: 'soft', onClick: { $invoke: 'weApp.session.addCredits' } },
                  children: ['Add credits'],
                },
              },
            },
          ],
        },
      ],
    },
  },
};

/**
 * What the host says it can run, from the directory rather than from the executor.
 *
 * Worth showing precisely because it needs no capability: a guest may be refused the model list and
 * still get an honest answer here about whether this node can transcribe or prompt at all.
 */
const advertisedModels: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'count(weApp.session.host.aiModels)' },
    then: {
      type: 'Column',
      props: { gap: 'related' },
      children: [
        { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: ['AI models offered'] },
        {
          type: 'Row',
          props: { gap: 'related', wrap: true },
          children: [
            {
              type: '$each',
              props: { items: { $: 'weApp.session.host.aiModels' }, as: 'model' },
              children: [{ type: 'we-tag', props: {}, children: [{ $: 'model' }] }],
            },
          ],
        },
      ],
    },
  },
};

const pricing: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'count(weApp.session.host.rates)' },
    then: {
      type: 'Column',
      props: { gap: 'related' },
      children: [
        { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: ['Rates'] },
        {
          type: '$each',
          props: { items: { $: 'weApp.session.host.rates' }, as: 'rate' },
          children: [
            {
              type: 'Row',
              props: { gap: 'peers', ax: 'between', ay: 'center' },
              children: [
                { type: 'we-text', props: { variant: 'footnote' }, children: [{ $: 'rate.description' }] },
                {
                  type: 'we-text',
                  props: { variant: 'footnote', color: 'text-muted' },
                  children: [{ $: '`${rate.priceInHOT} HF`' }],
                },
              ],
            },
          ],
        },
      ],
    },
  },
};

export const hostSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.session.host' },
    then: {
      type: 'Column',
      props: { gap: 'peers' },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center' },
          children: [
            { type: 'we-icon', props: { name: 'hard-drives', color: 'text-muted' } },
            { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Connected to'] },
          ],
        },
        {
          type: 'Card',
          props: { bg: 'surface' },
          children: [
            {
              type: 'Column',
              props: { gap: 'peers' },
              children: [
                identity,
                {
                  type: 'Column',
                  props: { gap: 'tight' },
                  children: [
                    detail('Address', { $: 'weApp.session.host.url' }),
                    detail('Location', { $: 'weApp.session.host.location' }),
                    detail('Hardware', { $: 'weApp.session.host.computeSpecs' }),
                    detail('Signed in as', { $: 'weApp.session.hostAccount.email' }),
                  ],
                },
                advertisedModels,
                pricing,
                {
                  type: 'we-text',
                  props: { variant: 'footnote', color: 'text-faint', italic: true },
                  children: ['Your data and your agent live on this node.'],
                },
              ],
            },
          ],
        },
      ],
    },
  },
};
