import type { RouteSchema, SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  emptyNote,
  MEMBERS,
  SPACE_TEMPLATE_CHOICES,
  SPACE_THEME_CHOICES,
  startFlowButton,
  templateChoice,
  themeChoice,
  viewSwitcher,
} from '@we/template-kit';

import { viewBar } from './bar.ts';
import { exportTranscriptButton, liveDot } from './marks.ts';
import { BLOCK_CLASSES, MODEL_CLASSES } from './dna.ts';
import { callPath, channelPath, personPath, showDna, SPACE_SUBJECT, viewSlot } from './paths.ts';
import { CALLS, LIVE, newButton, showViewIn, SLOTS_WITH_VIEWS, SUB_CHANNELS } from './tree.ts';

/**
 * The pages a tree group opens: a full view of what the group lists. The tree is a list a line per
 * thing; a page has room to say more about each — when a call was, who is in the space — and to be
 * browsed rather than scanned. Pressing a group's row opens its page; its caret folds the group.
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
  /** The view slot the page fills, when it is not the page's address: `flows` is the flow designs' slot. */
  slot?: string;
  title: string;
  icon: string;
  /** What the page offers to do, above its cards: "Start a flow". */
  action?: SchemaNode;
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
    viewBar([{ label: opts.title }], opts.icon, [viewSwitcher(opts.slot ?? opts.path.slice(1), 'Change view')]),
    // Each group's page is a view of the whole space, which another can take — a map of the calls,
    // a directory of the people. Keyed by the page's address, which names the group.
    viewSlot(opts.slot ?? opts.path.slice(1), opts.title, { subject: 'space' }, SPACE_SUBJECT, {
      type: 'Column',
      props: { flex: '1', minHeight: '0', overflowY: 'auto', px: '500', py: '500', gap: '400' },
      children: [
        ...(opts.action ? [{ type: 'Row', children: [opts.action] }] : []),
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

/**
 * Flows: every record going through one of the space's flows, the latest activity first, each with
 * its flow and the step it is at. A card opens its flow with the record chosen. The flows themselves,
 * as designs, are Social DNA's Flow types.
 */
const flowsPage = groupPage({
  path: '/flows',
  slot: 'runs',
  title: 'Flows',
  icon: 'flow-arrow',
  action: startFlowButton,
  empty: {
    when: 'answered(workflows.listStatus) && !count(workflows.active)',
    note: 'Nothing is in a flow yet. Start one with "Start a flow".',
  },
  cards: [
    {
      type: '$each',
      props: { items: { $: 'workflows.active' }, as: 'run' },
      children: [
        tile({
          lead: glyph({ $: "run.stalled ? 'warning' : run.waiting ? 'hourglass-medium' : 'flow-arrow'" }),
          title: { $: 'run.title' },
          detail: detail({ $: "run.label + ' · ' + run.stateLabel" }),
          onClick: {
            $invoke: 'navigation.navigate',
            args: [
              { $: "navigation.spacePath + '/workflows'" },
              { $: '{ query: { flow: run.workflow, card: run.record } }' },
            ],
          },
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

/** A class as a card, opening its page on the Social DNA page — as its row in the tree does. */
const classTile = tile({
  lead: glyph({ $: 'cls.icon' }),
  title: { $: 'cls.label' },
  detail: detail({ $: "cls.namespace ?? ''" }),
  onClick: showDna("'model|' + cls.id"),
});

/** Record types: every kind of record the space has, its own and other apps', each opening its page. */
const recordTypesPage = groupPage({
  path: '/record-types',
  title: 'Record types',
  icon: 'shapes',
  empty: { when: `!count(${MODEL_CLASSES})`, note: 'No record types yet. Make one on the Social DNA page.' },
  cards: [{ type: '$each', props: { items: { $: MODEL_CLASSES }, as: 'cls' }, children: [classTile] }],
});

/** A heading over one part of the Templates page, with what makes another of it. */
const sectionHeading = (title: string, action?: SchemaNode): SchemaNode => ({
  type: 'Row',
  props: { gap: '200', ay: 'center', pt: '500', pb: '200' },
  children: [
    { type: 'we-text', props: { variant: 'label', tag: 'h2', color: 'text-muted', flex: '1' }, children: [title] },
    ...(action ? [action] : []),
  ],
});

/** A template or theme as a card: pressing it wears it, as its row does; the one in use is ticked. */
const choiceTile = (choice: ReturnType<typeof templateChoice>): SchemaNode =>
  tile({
    lead: glyph(choice.icon),
    title: choice.label,
    detail: {
      type: '$if',
      props: { condition: choice.isDefault ?? false, then: detail("This space's default") },
    },
    onClick: choice.select,
    badge: {
      type: '$if',
      props: { condition: choice.selected, then: { type: 'we-icon', props: { name: 'check', color: 'accent-text' } } },
    },
  });

/**
 * Templates: how the space looks and what it is built from — its templates, then the themes, the views
 * that can take one of its parts, and WE's blocks. Each card does what its row in the tree does.
 */
const templatesPage: RouteSchema = {
  path: '/templates',
  type: 'Column',
  props: { width: '100%', height: '100%' },
  children: [
    viewBar([{ label: 'Templates' }], 'layout'),
    {
      type: 'Column',
      props: { flex: '1', minHeight: '0', overflowY: 'auto', px: '500', pb: '500' },
      children: [
        sectionHeading('Templates', newButton('New template', { $invoke: 'shell.startFresh' })),
        grid([
          {
            type: '$each',
            props: { items: { $: SPACE_TEMPLATE_CHOICES }, as: 'template' },
            children: [choiceTile(templateChoice())],
          },
        ]),
        sectionHeading('Themes', newButton('New theme', { $invoke: 'shell.startThemeFork' })),
        grid([
          {
            type: '$each',
            props: { items: { $: SPACE_THEME_CHOICES }, as: 'theme' },
            children: [choiceTile(themeChoice())],
          },
        ]),
        sectionHeading('Views'),
        {
          type: '$if',
          props: {
            condition: { $: `count(${SLOTS_WITH_VIEWS})` },
            then: grid([
              {
                type: '$each',
                props: { items: { $: SLOTS_WITH_VIEWS }, as: 'slot' },
                children: [
                  {
                    type: '$each',
                    props: { items: { $: 'slot.options' }, as: 'option' },
                    children: [
                      tile({
                        lead: glyph({ $: 'option.icon' }),
                        title: { $: 'option.name' },
                        detail: detail({ $: "'For ' + slot.label" }),
                        onClick: showViewIn('slot.id', 'option.id'),
                      }),
                    ],
                  },
                ],
              },
            ]),
            else: emptyNote('No views yet. Make one from "Change view" on a page.'),
          },
        },
        sectionHeading('Blocks'),
        grid([{ type: '$each', props: { items: { $: BLOCK_CLASSES }, as: 'cls' }, children: [classTile] }]),
      ],
    },
  ],
};

export const groupRoutes: RouteSchema[] = [
  channelsPage,
  callsPage,
  flowsPage,
  peoplePage,
  recordTypesPage,
  templatesPage,
];
