import type { RouteSchema, SchemaNode, SchemaProp } from '@we/schema-shared';
import { emptyNote, MEMBERS } from '@we/template-kit';

import { viewBar } from './bar.ts';
import { exportTranscriptButton, liveDot } from './marks.ts';
import { callPath, channelPath, personPath, slotIcon, slotTitle, SPACE_SUBJECT, viewSlot } from './paths.ts';
import { CALLS, LIVE, SUB_CHANNELS } from './tree.ts';

/**
 * The pages a group opens: a full view of what it lists — the channels, the calls, the people. The tree
 * is a list a line per thing; a page has room to say more about each — when a call was, who is in the
 * space — and to be browsed rather than scanned.
 *
 * Each is a grid of cards, the same card for every kind, so the pages read as one family.
 */

/**
 * One thing, as a card: what leads it (a glyph or a face), its name, a line under it, and what
 * pressing it does. Without `onClick` it is a card and not a button, for something with nowhere to
 * open. Lit under the pointer as the first-steps cards are.
 */
/** What a node's children hold: text, a node, or an expression. */
type Child = NonNullable<SchemaNode['children']>[number];

/**
 * `selected` is an expression: the card is where the address is, and is outlined as the tree's row is lit.
 *
 * `action` is a control at the card's end — the call's transcript to take away. A button cannot hold
 * another button, so a card with one is not one big button: its name side (lead, title, detail and
 * badge) is what opens it, and the action stands beside that inside the card. A card without one is
 * drawn exactly as before.
 */
export const tile = (opts: {
  lead: SchemaNode;
  title: Child;
  detail?: SchemaNode;
  badge?: SchemaNode;
  onClick?: SchemaProp;
  selected?: string;
  /** Lines the title may wrap to, for a title that is a sentence; one, cut short, otherwise. */
  titleLines?: number;
  /** A control at the card's end, outside what pressing the card does. */
  action?: SchemaNode;
}): SchemaNode => {
  const body: SchemaNode[] = [
    opts.lead,
    {
      type: 'Column',
      props: { flex: '1', minWidth: '0', gap: '100' },
      children: [
        {
          type: 'we-text',
          props: { fontWeight: 'semibold', ...(opts.titleLines ? { lines: opts.titleLines } : { truncate: true }) },
          children: [opts.title],
        },
        ...(opts.detail ? [opts.detail] : []),
      ],
    },
    ...(opts.badge ? [opts.badge] : []),
  ];
  // With an action, only the name side is pressable; the row holds the same pieces the card would.
  const pressable: SchemaNode | undefined =
    opts.action && opts.onClick
      ? {
          type: 'Row',
          props: { flex: '1', minWidth: '0' },
          children: [
            {
              type: 'we-button',
              props: { variant: 'bare', width: '100%', onClick: opts.onClick },
              children: [{ type: 'Row', props: { gap: '300', width: '100%', ay: 'center' }, children: body }],
            },
          ],
        }
      : undefined;
  const card: SchemaNode = {
    type: 'Card',
    props: {
      bg: 'surface',
      gap: '300',
      width: '100%',
      height: '100%',
      direction: 'row',
      ay: 'center',
      border: opts.selected
        ? { $: `(${opts.selected}) ? '1px solid accent' : '1px solid transparent'` }
        : '1px solid transparent',
      ...(opts.onClick ? { hoverProps: { border: '1px solid accent-border', shadow: 'glow' } } : {}),
    },
    children: opts.action ? [...(pressable ? [pressable] : body), opts.action] : body,
  };
  return opts.onClick && !opts.action
    ? { type: 'we-button', props: { variant: 'bare', width: '100%', onClick: opts.onClick }, children: [card] }
    : card;
};

export const glyph = (name: SchemaProp): SchemaNode => ({
  type: 'we-icon',
  props: { name, color: 'accent-text', size: 'md' },
});

export const detail = (text: Child): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'footnote', color: 'text-muted', truncate: true },
  children: [text],
});

export const grid = (cards: SchemaNode[]): SchemaNode => ({
  type: 'Grid',
  props: { minChildWidth: '240px', gap: '300' },
  children: cards,
});

/** A group's page: its bar, then its cards in a grid that fills the width, or a note while it is empty. */
const groupPage = (opts: {
  path: string;
  title: string;
  icon: string;
  queries?: SchemaNode['$queries'];
  /** When it has nothing to show, and what it says then. Absent for a page that is never empty. */
  empty?: { when: string; note: string };
  cards: SchemaNode[];
}): RouteSchema => ({
  path: opts.path,
  type: 'Column',
  props: { width: '100%', height: '100%' },
  ...(opts.queries ? { $queries: opts.queries } : {}),
  children: [
    // A view chosen for the page's part names the bar, as the page's own name does without one.
    viewBar(
      [{ label: { $: slotTitle(opts.path.slice(1), `'${opts.title}'`) } }],
      { $: slotIcon(opts.path.slice(1), `'${opts.icon}'`) },
      [],
    ),
    // Each group's page is a view of the whole space, which another can take — a map of the calls,
    // a directory of the people. Keyed by the page's address, which names the group.
    viewSlot(opts.path.slice(1), opts.title, { subject: 'space' }, SPACE_SUBJECT, {
      type: 'Column',
      props: { flex: '1', minHeight: '0', overflowY: 'auto', px: '500', py: '500', gap: '400' },
      children: [
        opts.empty
          ? {
              type: '$if',
              props: { condition: { $: opts.empty.when }, then: emptyNote(opts.empty.note), else: grid(opts.cards) },
            }
          : grid(opts.cards),
      ],
    }),
  ],
});

/** Channels: General first, as every space has it, then the channels under it. */
const channelsPage = groupPage({
  path: '/channels',
  title: 'Channels',
  icon: 'chats-circle',
  queries: { subChannels: SUB_CHANNELS },
  // General is always there, so the page is never empty.
  cards: [
    tile({
      lead: glyph('hash'),
      title: 'General',
      detail: detail('Everyone in the space'),
      onClick: { $invoke: 'navigation.navigate', args: [{ $: channelPath('spaceSettings.currentSpace.root') }] },
    }),
    {
      type: '$each',
      props: { items: { $: 'local.subChannels' }, as: 'channel' },
      children: [
        tile({
          lead: glyph('hash'),
          title: { $: "channel.title ? channel.title : 'Untitled channel'" },
          detail: {
            type: 'we-timestamp',
            props: { value: { $: 'channel.createdAt' }, dateStyle: 'medium', color: 'text-muted', fontSize: '100' },
          },
          onClick: { $invoke: 'navigation.navigate', args: [{ $: channelPath('channel.id') }] },
        }),
      ],
    },
  ],
});

/** Calls: every call held here, newest first, the one running marked Live, each with its transcript to take away. */
const callsPage = groupPage({
  path: '/calls',
  title: 'Calls',
  icon: 'phone',
  queries: { calls: { ...CALLS, limit: 100 } },
  empty: {
    when: 'answered(local.callsStatus) && !count(local.calls)',
    note: 'No calls yet. Start one from the sidebar.',
  },
  cards: [
    {
      type: '$each',
      props: { items: { $: 'local.calls' }, as: 'call' },
      children: [
        tile({
          lead: glyph({ $: `${LIVE} ? 'phone-call' : 'phone'` }),
          title: { $: "call.title ? call.title : 'Call'" },
          detail: {
            type: 'we-timestamp',
            // Narrow, as the tree's: the card shares its width with Live and the export, and a
            // timestamp overflows rather than truncating.
            props: {
              value: { $: 'call.createdAt' },
              relative: true,
              relativeStyle: 'narrow',
              color: 'text-muted',
              fontSize: '100',
            },
          },
          badge: {
            type: '$if',
            props: {
              condition: { $: LIVE },
              then: { type: 'we-badge', props: { tone: 'success', size: 'xs' }, children: [liveDot, 'Live'] },
            },
          },
          onClick: { $invoke: 'navigation.navigate', args: [{ $: callPath('call.id') }] },
          action: exportTranscriptButton('call.id', 'sm', "call.title ? call.title : 'Call'"),
        }),
      ],
    },
  ],
});

/** People: everyone in the space, by face and name; each opens their profile. */
const peoplePage = groupPage({
  path: '/people',
  title: 'People',
  icon: 'users',
  empty: { when: `!count(${MEMBERS})`, note: 'Nobody here yet.' },
  cards: [
    {
      type: '$each',
      props: { items: { $: MEMBERS }, as: 'person' },
      children: [
        tile({
          lead: {
            type: 'we-avatar',
            props: {
              size: 'md',
              image: { $: 'person.avatar' },
              initials: { $: 'person.name' },
              hash: { $: 'person.did' },
            },
          },
          title: { $: 'person.name' },
          detail: detail({ $: "person.handle ? '@' + person.handle : ''" }),
          onClick: { $invoke: 'navigation.navigate', args: [{ $: personPath('person.did') }] },
        }),
      ],
    },
  ],
});

/**
 * The plan: the part of the space a project-management bundle's views are drawn in — the goals, the
 * backlog, the board and a work item. Without a view chosen it says where they are, since the views
 * are the bundle's and a space without the bundle has none.
 */
const planPage = groupPage({
  path: '/plan',
  title: 'Plan',
  icon: 'kanban',
  empty: { when: 'true', note: 'Choose a view of the plan under Social DNA, in the Project management bundle.' },
  cards: [],
});

/*
  No page lists the space's shapes, flows, templates or views: the sidebar lists them under Social DNA,
  and each opens its own page. The plan is the one page that is only a slot, for the views of a bundle.
*/
export const groupRoutes: RouteSchema[] = [channelsPage, callsPage, peoplePage, planPage];
