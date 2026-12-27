/**
 * Settings → Plans, Billing, Hosted executor and Coasys account: the person's account with the
 * Coasys platform, from `platformStore` (`weApp.platform`).
 *
 * Every page is behind `weApp.platform.enabled`, which is the seed's `platformApi`. With none, the
 * pages draw nothing, their nav entries are not there, and nothing calls the network: the closed
 * beta. With one, a page first asks the person to connect (`weApp.platform.refresh`), which signs in
 * with their own executor, and then shows the account.
 *
 * Every word on a row comes worded from the store, which counts in credits and never in micro-credits.
 * There are no prices: the platform's catalog carries none, and what a plan costs and is called is a
 * product decision still open. A plan shows its id read as words, and its allowance in credits.
 */
import type { SchemaNode } from '@we/schema-shared';
import { confirmModal } from '@we/template-kit';

type Content = NonNullable<SchemaNode['children']>[number];

const heading = (title: string, blurb: string): SchemaNode => ({
  type: 'Column',
  props: { gap: 'tight' },
  children: [
    { type: 'we-text', props: { variant: 'heading-sm', tag: 'h2' }, children: [title] },
    { type: 'we-text', props: { variant: 'body', color: 'text-muted' }, children: [blurb] },
  ],
});

const row = (label: string, value: Content): SchemaNode => ({
  type: 'Row',
  props: { gap: 'peers', ax: 'between', wrap: true },
  children: [
    { type: 'we-text', props: { color: 'text-muted' }, children: [label] },
    { type: 'we-text', children: [value] },
  ],
});

const muted = (text: Content): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'footnote', color: 'text-muted' },
  children: [text],
});

const card = (children: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props: { gap: 'related', bg: 'surface', r: 'item', px: 'item', py: 'item' },
  children,
});

const showIf = (condition: string, then: SchemaNode, otherwise?: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: { $: condition }, then, ...(otherwise ? { else: otherwise } : {}) },
});

/** What a call said went wrong, once. */
const problem: SchemaNode = showIf("weApp.platform.error != ''", {
  type: 'we-text',
  props: { color: 'danger-text' },
  children: [{ $: 'weApp.platform.error' }],
});

/** The lines at the top of a page: canceled payment, past due, paused executor, no credits, no service, sign in again. */
const banners: SchemaNode = {
  type: '$each',
  props: { items: { $: 'weApp.platform.banners' }, as: 'banner' },
  children: [
    {
      type: 'we-alert',
      props: { tone: { $: 'banner.tone' } },
      children: [
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'center', ax: 'between', wrap: true },
          children: [
            { type: 'we-text', children: [{ $: 'banner.text' }] },
            showIf("banner.action == 'portal'", {
              type: 'we-button',
              props: {
                size: 'sm',
                variant: 'soft',
                disabled: { $: 'weApp.platform.busy' },
                onClick: { $invoke: 'weApp.platform.openPortal' },
              },
              children: [{ $: 'banner.actionLabel' }],
            }),
            showIf("banner.action == 'dismiss'", {
              type: 'we-button',
              props: {
                size: 'sm',
                variant: 'soft',
                onClick: { $invoke: 'weApp.platform.dismissCanceled' },
              },
              children: [{ $: 'banner.actionLabel' }],
            }),
            showIf("banner.action == 'refresh'", {
              type: 'we-button',
              props: {
                size: 'sm',
                variant: 'soft',
                disabled: { $: 'weApp.platform.busy' },
                onClick: { $invoke: 'weApp.platform.refresh' },
              },
              children: [{ $: 'banner.actionLabel' }],
            }),
          ],
        },
      ],
    },
  ],
};

/** Before the account is read: the person connects, which is the first thing that reaches the platform. */
const connect: SchemaNode = card([
  { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Connect to your Coasys account'] },
  muted('This signs in with your own key. It does not ask for a password.'),
  {
    type: 'Row',
    props: { gap: 'related', wrap: true },
    children: [
      {
        type: 'we-button',
        props: {
          size: 'sm',
          loading: { $: 'weApp.platform.busy' },
          disabled: { $: 'weApp.platform.busy' },
          onClick: { $invoke: 'weApp.platform.refresh' },
        },
        children: ['Connect'],
      },
    ],
  },
]);

/** What the pages say when the identity has no account yet. */
const noAccount: SchemaNode = card([
  { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['You have no Coasys account yet'] },
  muted('Make one on the Coasys account page to choose a plan.'),
]);

/**
 * A page's frame: nothing at all with no platform in the seed; with one, the banners and the error,
 * then `content` once the account is read and the connect card before.
 */
function platformPage(content: SchemaNode[], options: { needsAccount?: boolean } = {}): SchemaNode {
  const loaded: SchemaNode = options.needsAccount
    ? showIf('weApp.platform.needsSignup', noAccount, { type: 'Column', props: { gap: 'group' }, children: content })
    : { type: 'Column', props: { gap: 'group' }, children: content };
  return showIf('weApp.platform.enabled', {
    type: 'Column',
    props: { gap: 'group' },
    children: [banners, problem, showIf('weApp.platform.loaded', loaded, connect)],
  });
}

// ─── Plans ──────────────────────────────────────────────────────────────────────

const planCards: SchemaNode = {
  type: '$each',
  props: { items: { $: 'weApp.platform.catalog.plans' }, as: 'plan' },
  children: [
    card([
      {
        type: 'Row',
        props: { gap: 'related', ay: 'center', ax: 'between', wrap: true },
        children: [
          { type: 'we-text', props: { fontWeight: 'semibold' }, children: [{ $: 'plan.name' }] },
          showIf('plan.current', { type: 'we-badge', props: { tone: 'accent', size: 'sm' }, children: ['Your plan'] }),
        ],
      },
      { type: 'we-text', children: [{ $: 'plan.allowance' }] },
      {
        type: '$each',
        props: { items: { $: 'plan.includes' }, as: 'line' },
        children: [muted({ $: 'line' })],
      },
      showIf('!plan.current && !weApp.platform.needsSignup', {
        type: 'Row',
        props: { gap: 'related' },
        children: [
          {
            type: 'we-button',
            props: {
              size: 'sm',
              disabled: { $: 'weApp.platform.busy' },
              onClick: { $invoke: 'weApp.platform.subscribe', args: [{ $: 'plan.id' }] },
            },
            children: ['Subscribe'],
          },
        ],
      }),
    ]),
  ],
};

/**
 * The plans on offer, for the end of Plan & usage. No price is shown, and the platform's allowance is
 * shown in credits: see the file's note.
 */
export const platformPlans: SchemaNode = platformPage([
  heading('Plans', 'Choose a plan. You pay on Stripe, not here.'),
  showIf('!weApp.platform.catalog', muted('No plans to show yet.'), {
    type: 'Column',
    props: { gap: 'related' },
    children: [planCards],
  }),
]);

// ─── Billing ────────────────────────────────────────────────────────────────────

const packButtons: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', wrap: true },
  children: [
    {
      type: '$each',
      props: { items: { $: 'weApp.platform.catalog.packs' }, as: 'pack' },
      children: [
        {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: 'soft',
            disabled: { $: 'weApp.platform.busy' },
            onClick: { $invoke: 'weApp.platform.buyPack', args: [{ $: 'pack.id' }] },
          },
          children: [{ $: "'Add ' + pack.credits" }],
        },
      ],
    },
  ],
};

const entryList: SchemaNode = {
  type: 'Column',
  props: { gap: 'related' },
  children: [
    { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Activity'] },
    showIf('count(weApp.platform.entries) == 0', muted('Nothing yet.'), {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        {
          type: '$each',
          props: { items: { $: 'weApp.platform.entries' }, as: 'entry' },
          children: [
            {
              type: 'Row',
              props: { gap: 'peers', ax: 'between', wrap: true },
              children: [
                {
                  type: 'Column',
                  props: { gap: '0' },
                  children: [{ type: 'we-text', children: [{ $: 'entry.what' }] }, muted({ $: 'entry.when' })],
                },
                {
                  type: 'we-text',
                  props: { color: { $: "entry.gain ? 'success-text' : 'text'" } },
                  children: [{ $: 'entry.amount' }],
                },
              ],
            },
          ],
        },
        showIf('weApp.platform.moreEntries', {
          type: 'Row',
          props: { gap: 'related' },
          children: [
            {
              type: 'we-button',
              props: {
                size: 'sm',
                variant: 'ghost',
                loading: { $: 'weApp.platform.busy' },
                disabled: { $: 'weApp.platform.busy' },
                onClick: { $invoke: 'weApp.platform.loadMoreEntries' },
              },
              children: ['Load more'],
            },
          ],
        }),
      ],
    }),
  ],
};

export const billingPage: SchemaNode = platformPage(
  [
    heading('Billing', 'Your credits, and what they were spent on.'),
    showIf('!!weApp.platform.billing', {
      type: 'Column',
      props: { gap: 'group' },
      children: [
        card([
          row('Plan', { $: 'weApp.platform.billing.planName' }),
          row('Plan credits', { $: 'weApp.platform.billing.planCredits' }),
          row('Credits you added', { $: 'weApp.platform.billing.topUpCredits' }),
          row('You can spend', { $: 'weApp.platform.billing.spendable' }),
          showIf("weApp.platform.billing.owed != ''", {
            type: 'we-text',
            props: { color: 'danger-text' },
            children: [{ $: 'weApp.platform.billing.owed' }],
          }),
          showIf("weApp.platform.billing.subscription != ''", muted({ $: 'weApp.platform.billing.subscription' })),
        ]),
        card([
          { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Add credits'] },
          packButtons,
          showIf('weApp.platform.billing.canManage', {
            type: 'Row',
            props: { gap: 'related' },
            children: [
              {
                type: 'we-button',
                props: {
                  size: 'sm',
                  variant: 'ghost',
                  disabled: { $: 'weApp.platform.busy' },
                  onClick: { $invoke: 'weApp.platform.openPortal' },
                },
                children: ['Manage billing'],
              },
            ],
          }),
        ]),
        entryList,
      ],
    }),
  ],
  { needsAccount: true },
);

// ─── Hosted executor ────────────────────────────────────────────────────────────

export const executorPage: SchemaNode = platformPage(
  [
    heading('Hosted executor', 'A computer of Coasys that runs your spaces for you.'),
    showIf(
      '!!weApp.platform.executor',
      card([row('Host', { $: 'weApp.platform.executor.host' }), row('State', { $: 'weApp.platform.executor.state' })]),
      card([
        { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['You have no hosted executor'] },
        muted('Some plans include one.'),
        {
          type: 'Row',
          props: { gap: 'related' },
          children: [
            {
              type: 'we-button',
              props: {
                size: 'sm',
                loading: { $: 'weApp.platform.busy' },
                disabled: { $: 'weApp.platform.busy' },
                onClick: { $invoke: 'weApp.platform.provision' },
              },
              children: ['Get a hosted executor'],
            },
          ],
        },
      ]),
    ),
  ],
  { needsAccount: true },
);

// ─── Account ────────────────────────────────────────────────────────────────────

/** The local state the Coasys account page keeps. */
export const platformAccountLocalState = {
  acceptTerms: { type: 'boolean' as const, initial: false },
  closeOpen: { type: 'boolean' as const, initial: false },
};

const signUpCard: SchemaNode = card([
  { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Make a Coasys account'] },
  muted('It is made with your own key. Nothing is charged until you pick a plan.'),
  {
    type: 'we-checkbox',
    props: {
      checked: { $: 'local.acceptTerms' },
      onChange: { $setLocal: 'acceptTerms', value: { $: 'event.detail' } },
    },
    children: ['I accept the Coasys terms'],
  },
  {
    type: 'Row',
    props: { gap: 'related' },
    children: [
      {
        type: 'we-button',
        props: {
          size: 'sm',
          loading: { $: 'weApp.platform.busy' },
          disabled: { $: '!local.acceptTerms || weApp.platform.busy' },
          onClick: { $invoke: 'weApp.platform.signUp', args: [{ $: 'local.acceptTerms' }] },
        },
        children: ['Make account'],
      },
    ],
  },
]);

const accountCard: SchemaNode = card([
  row('Plan', { $: "weApp.platform.billing ? weApp.platform.billing.planName : ''" }),
  row('Status', { $: 'weApp.platform.account.status' }),
  row('Identity', { $: 'weApp.platform.account.did' }),
  {
    type: 'Row',
    props: { gap: 'related' },
    children: [
      {
        type: 'we-button',
        props: {
          size: 'sm',
          variant: 'soft',
          disabled: { $: 'weApp.platform.busy' },
          onClick: { $setLocal: 'closeOpen', value: true },
        },
        children: ['Close account'],
      },
    ],
  },
  confirmModal({
    open: { $: 'local.closeOpen' },
    close: { $setLocal: 'closeOpen', value: false },
    title: 'Close your Coasys account?',
    body: 'Your plan and credits end. Your hosted executor is removed.',
    detail: 'This cannot be undone.',
    confirmLabel: 'Close account',
    cancelLabel: 'Keep it',
    confirm: [{ $invoke: 'weApp.platform.deleteAccount' }, { $setLocal: 'closeOpen', value: false }],
    busy: { $: 'weApp.platform.busy' },
  }),
]);

export const coasysAccountPage: SchemaNode = platformPage([
  heading('Coasys account', 'Your plan, credits and hosted executor are kept on this account.'),
  showIf('weApp.platform.needsSignup', signUpCard, accountCard),
]);
