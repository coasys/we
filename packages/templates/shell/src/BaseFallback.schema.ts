import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

/**
 * WE's own app before a session, for a deployment whose app brings no `base` of its own.
 *
 * Such a deployment asks nothing before a session — no first run, no choice of where to connect: the
 * base host takes the first place its host offers, as WE always booted. What this draws is only what
 * cannot wait for a session, because there is none yet to draw it:
 *
 * - this device's own backend starting, and why it failed to start, with "Try again" — on the
 *   desktop that was an error box and a quit;
 * - the place chosen could not be reached (offline), with "Try again";
 * - the connection being made;
 * - the connection that could not be made, or the list of places that could not be read, with why
 *   and a way on: each place to connect to again, or "Try again" where there is none.
 *
 * Read against `baseStore` alone, at `BASE_TIER` (`BaseApp`).
 */

const centred = (children: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props: {
    position: 'fixed',
    top: '0',
    left: '0',
    width: '100vw',
    height: '100dvh',
    ax: 'center',
    ay: 'center',
    gap: 'region',
    p: '600',
    bg: 'page',
  },
  children,
});

const waiting = (words: string | { $: string }): SchemaNode =>
  centred([
    { type: 'we-animated-icon', props: { name: 'spinner', size: 'lg' } },
    { type: 'we-text', props: { color: 'text-muted' }, children: [words] },
  ]);

/**
 * "Start again": the one action, `weApp.start.startAgain`. It forgets the remembered connection and
 * the error, and shows the first screen of sign-in. It keeps the identity, the keys and the spaces.
 */
const startAgainButton: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'outline',
    // Never disabled: it reloads, which ends whatever is still pending, so it is the way out of a
    // request that never answers too.
    onClick: { $invoke: 'weApp.start.startAgain' },
  },
  children: ['Start again'],
};

/** `startAgain`: the problem is a place that could not be reached, so a person can leave it. */
const problem = (id: string, title: string | { $: string }, reason: string, startAgain = false): SchemaNode => ({
  ...centred([
    { type: 'we-text', props: { variant: 'heading-lg', tag: 'h1' }, children: [title] },
    {
      type: 'Column',
      props: { width: '100%', maxWidth: '520px', gap: 'group' },
      children: [
        { type: 'we-alert', props: { tone: 'danger' }, children: [{ $: reason }] },
        {
          type: 'Row',
          props: { gap: 'peers', ax: 'end', wrap: true },
          children: [
            {
              type: 'we-button',
              props: {
                variant: 'solid',
                loading: { $: 'weApp.start.busy' },
                onClick: { $invoke: 'weApp.start.retry' },
              },
              // A backend that ran and stopped is started again, under the deployment's name.
              children: [
                {
                  $: "weApp.start.stage == 'failed' && weApp.start.executorStopped ? `Start ${weApp.start.brand.name}` : 'Try again'",
                },
              ],
            },
            ...(startAgain ? [startAgainButton] : []),
          ],
        },
      ],
    },
  ]),
  id,
});

/*
  The connection choice, which this base never asks for: the store lands on it only when the first
  place offered could not be taken — the list could not be read or was empty, the place refused, the
  connector failed — or after a refused sign-in is handed back. Drawn as a wait, it was one that never
  ended, with the reason hidden. So it says why and offers each place again, or "Try again", which
  reads the list afresh.
*/
const connectChoice: SchemaNode = {
  ...centred([
    {
      type: 'we-text',
      props: { variant: 'heading-lg', tag: 'h1' },
      children: [{ $: "weApp.start.error != '' ? 'Can’t connect' : `Open ${weApp.start.brand.name}`" }],
    },
    {
      type: 'Column',
      props: { width: '100%', maxWidth: '520px', gap: 'group' },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: "weApp.start.error != ''" },
            then: { type: 'we-alert', props: { tone: 'danger' }, children: [{ $: 'weApp.start.error' }] },
          },
        },
        {
          type: 'Row',
          props: { gap: 'peers', ax: 'end', wrap: true },
          children: [
            {
              type: '$each',
              props: { items: { $: 'weApp.start.connections' }, as: 'place' },
              children: [
                {
                  type: 'we-button',
                  props: {
                    variant: 'solid',
                    loading: { $: 'weApp.start.busy' },
                    onClick: { $invoke: 'weApp.start.choose', args: [{ $: 'place.id' }] },
                  },
                  children: [{ $: '`Connect to ${place.label}`' }],
                },
              ],
            },
            {
              type: '$if',
              props: {
                condition: { $: 'count(weApp.start.connections) == 0' },
                then: {
                  type: 'we-button',
                  props: {
                    variant: 'solid',
                    loading: { $: 'weApp.start.busy' },
                    onClick: { $invoke: 'weApp.start.retry' },
                  },
                  children: ['Try again'],
                },
              },
            },
            {
              type: '$if',
              props: { condition: { $: "weApp.start.error != ''" }, then: startAgainButton },
            },
          ],
        },
      ],
    },
  ]),
  id: 'chrome__connect',
};

export const baseFallback: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'we-base',
  type: 'Column',
  meta: {
    name: 'Before you sign in',
    description: 'Startup and connection screens.',
    icon: 'power',
    role: 'base',
  },
  props: { display: 'contents' },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: "weApp.start.stage == 'failed'" },
        then: problem(
          'chrome__executor-failed',
          {
            $: 'weApp.start.executorStopped ? `${weApp.start.brand.name} stopped` : `${weApp.start.brand.name} couldn’t start`',
          },
          "weApp.start.executorReason != '' ? weApp.start.executorReason : 'Something went wrong.'",
        ),
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: "weApp.start.stage == 'offline'" },
        then: problem('chrome__offline', 'Can’t connect', 'weApp.start.offlineReason', true),
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: "weApp.start.stage == 'starting'" },
        then: waiting({ $: '`Starting ${weApp.start.brand.name}…`' }),
      },
    },
    {
      type: '$if',
      props: {
        condition: {
          $: "weApp.start.stage == 'loading' || weApp.start.stage == 'handing-off'",
        },
        then: waiting('Connecting…'),
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: "weApp.start.stage == 'connect'" },
        then: connectChoice,
      },
    },
  ],
};
