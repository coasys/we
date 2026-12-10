/**
 * Blank slate — a space that is almost empty, so that what it becomes is said rather than chosen.
 *
 * A new space made from it holds its own copy of this template and opens on the space's assistant,
 * which asks what the space is for and builds it while people answer: views, a look, kinds of record,
 * the records themselves. So this template is deliberately the least it can be. Everything here is
 * what a space needs before anybody has said what it is for: its name, who is here, a way to talk,
 * and the way back to the assistant once it has moved aside.
 *
 * The middle is left empty on purpose. While the space is new the assistant stands there (it is the
 * app's, drawn over the template, never part of it — a template the assistant is rewriting must not
 * be able to remove the thing rewriting it). After its first change it moves to an edge, and the
 * middle is the assistant's to fill.
 */
import type { SchemaNode } from '@we/schema-shared';
import { peopleRow } from '@we/template-kit';

/** A call is running in this space. */
const CALL_HERE = 'count(modules.call.liveCalls) > 0';

/**
 * Talk, now: join the call that is running here, or start one about the space. One button, since on
 * a space this new there is at most one conversation worth having.
 */
const callButton: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'modules.call' },
    then: {
      type: 'we-button',
      props: {
        size: 'sm',
        variant: { $: `${CALL_HERE} ? 'primary' : 'ghost'` },
        gap: '200',
        onClick: {
          $if: {
            condition: { $: CALL_HERE },
            then: { $invoke: 'modules.call.joinCall', args: [{ $: 'first(modules.call.liveCalls).id' }] },
            // `''` is "about the space": a press with no args would hand `startCall` the click.
            else: { $invoke: 'modules.call.startCall', args: [''] },
          },
        },
      },
      children: [
        { type: 'we-icon', props: { name: 'phone', size: 'sm' } },
        { $: `${CALL_HERE} ? 'Join the call' : 'Start a call'` },
      ],
    },
  },
};

/**
 * The top of the space: its name on one side; who is here and the call on the other. The right edge
 * clears the module rail, which is chrome floating over the window's right edge, as Default's header
 * does: without it the call button sits under the rail.
 */
const header: SchemaNode = {
  type: 'Row',
  props: {
    ax: 'between',
    ay: 'center',
    gap: '300',
    pl: '400',
    pr: 'calc(var(--we-space-400) + var(--we-chrome-rail-width, 0px))',
    py: '300',
    width: '100%',
    flexShrink: '0',
  },
  children: [
    {
      type: 'we-text',
      props: { fontSize: '400', fontWeight: '600', truncate: true },
      children: [{ $: 'spaceSettings.currentSpace.name' }],
    },
    {
      type: 'Row',
      props: { ay: 'center', gap: '300' },
      children: [
        peopleRow({ items: { $: 'presence.onlineHere' }, dids: true, max: 5, noun: 'here', nounPlural: 'here' }),
        callButton,
      ],
    },
  ],
};

/**
 * The empty middle, once the assistant has moved aside: what to do next, and the way back to it.
 * Hidden while the assistant is open: centred, it stands over this spot, and docked it is already there.
 */
const emptyMiddle: SchemaNode = {
  type: 'Column',
  props: { flex: '1', ax: 'center', ay: 'center', gap: '300', p: '500' },
  children: [
    {
      // Nothing while the assistant is open: centred, it stands over this spot, and its question and
      // field would be read against these words behind them.
      type: '$if',
      props: {
        condition: { $: '!shell.assistantOpen' },
        then: {
          type: 'Column',
          props: { ax: 'center', gap: '300' },
          children: [
            {
              type: 'we-text',
              props: { fontSize: '300', color: 'text-muted', textAlign: 'center' },
              children: ['Nothing here yet. Say what this space is for, and the assistant will build it.'],
            },
            {
              type: 'we-button',
              props: { size: 'sm', gap: '200', onClick: { $invoke: 'shell.openAssistant' } },
              children: [{ type: 'we-icon', props: { name: 'magic-wand', size: 'sm' } }, 'Open the assistant'],
            },
          ],
        },
      },
    },
  ],
};

export const blankSlateTemplate = {
  schemaVersion: 1,
  meta: {
    name: 'Blank slate',
    description: 'An empty space, built by its assistant from what people say it is for.',
    icon: 'magic-wand',
    requires: {
      contracts: ['presence', 'identity', 'space-settings'],
      // The way back to the assistant is the host's; without one the middle says what to do.
      optionalContracts: ['shell'],
      // The call button is drawn only where the call module is.
      optionalModules: ['call'],
    },
  },
  type: 'Column',
  props: { bg: 'page', width: '100%', minHeight: '100%' },
  children: [header, { type: '$routes' }],
  routes: [{ path: '/', type: 'Column', props: { width: '100%', flex: '1' }, children: [emptyMiddle] }],
};
