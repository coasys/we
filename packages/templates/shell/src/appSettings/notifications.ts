/**
 * Notifications: what you hear about, across every space.
 *
 * WE's own drawing of the same preferences the Settings page's Notifications reads and writes
 * (`weApp.activity.preferences`, `setPreference`): each kind in WE and on this computer, how it
 * arrives, quiet hours, who may write to you, and the spaces that have turned themselves down.
 */
import type { RouteSchema, SchemaNode } from '@we/schema-shared';

import { panelCard, pill, words } from '../spaces/panelParts.ts';
import { areaLine, settingRow, smallButton, weArea } from './parts.ts';

const P = 'weApp.activity.preferences';
const LEVELS = 'weApp.activity.spaceLevels';

/** The kinds a person hears about: the same keys the Settings page's switches write. */
const KINDS: { key: string; label: string; says: string }[] = [
  { key: 'messages', label: 'Messages', says: 'Someone writes to you' },
  { key: 'waiting', label: 'Waiting on you', says: 'A step needs your advice, approval or answer' },
  { key: 'given', label: 'Given to you', says: 'You’re assigned something, or asked to review it' },
  { key: 'mention', label: 'Mentions', says: 'Someone names you' },
  { key: 'reply', label: 'Replies', says: 'Someone answers what you wrote' },
  { key: 'events', label: 'Events you started', says: 'People say they’re coming' },
  { key: 'reaction', label: 'Reactions', says: 'Likes and the like, grouped' },
];

/** The matrix's columns: where a kind can reach you. */
const COLUMNS: { key: string; label: string; says: string }[] = [
  { key: 'inWe', label: 'In app', says: 'in the app' },
  { key: 'onComputer', label: 'On this computer', says: 'on this computer' },
];

/** Room for the matrix's columns at their full width. */
const WIDE = 'surface.width >= 560';

/** A row that keeps its boxes beside its words however narrow: the words wrap instead. */
const unwrapped = (row: SchemaNode): SchemaNode => ({ ...row, props: { ...row.props, wrap: false } });

/** One column of the matrix, as wide as its heading so the boxes line up under it. */
const cell = (child: SchemaNode): SchemaNode => ({
  type: 'Row',
  props: { width: { $: `${WIDE} ? '6.5rem' : '4.5rem'` }, ax: 'center', flexShrink: '0' },
  children: [child],
});

/** The matrix: a kind on each row, a box for each place it can reach you. */
const matrix: SchemaNode = panelCard({
  title: 'What you hear about',
  children: [
    {
      type: 'Row',
      props: { gap: 'peers', ay: 'end', width: '100%', pb: '150' },
      children: [
        { type: 'Column', props: { flex: '1', minWidth: '0' } },
        ...COLUMNS.map((c) => cell(words([c.label], { fontSize: '50', color: 'text-muted', textAlign: 'center' }))),
      ],
    },
    ...KINDS.map((kind) =>
      unwrapped(
        settingRow(kind.label, {
          sub: kind.says,
          end: COLUMNS.map((c) =>
            cell({
              type: 'we-checkbox',
              props: {
                label: `${kind.label} ${c.says}`,
                checked: { $: `${P}.${c.key}.${kind.key}` },
                onChange: {
                  $invoke: 'weApp.activity.setPreference',
                  args: [`${c.key}.${kind.key}`, { $: 'event.detail' }],
                },
              },
            }),
          ),
        }),
      ),
    ),
  ],
});

/** A switch writing one preference, named for whoever cannot see the row it ends. */
const toggle = (label: string, key: string): SchemaNode => ({
  type: 'we-switch',
  props: {
    label,
    checked: { $: `${P}.${key}` },
    onChange: { $invoke: 'weApp.activity.setPreference', args: [key, { $: 'event.detail' }] },
  },
});

/** How it reaches you: kept running when the window closes, and the phone, which is not here yet. */
const how: SchemaNode = panelCard({
  title: 'How',
  children: [
    settingRow('When WE is closed', {
      icon: 'desktop',
      sub: 'Keep WE in the tray so messages still arrive.',
      end: toggle('When WE is closed', 'whenClosed'),
      divided: false,
    }),
    settingRow('On your phone', {
      icon: 'device-mobile',
      sub: 'Needs your host to be reachable when this computer sleeps.',
      end: pill('Later', { tone: 'purple' }),
    }),
  ],
});

/** Quiet hours, on or off: the card's switch is the whole setting. */
const quiet: SchemaNode = panelCard({
  title: 'Quiet hours',
  sub: 'Nothing pops up 22:00 – 07:30. It all waits in Activity.',
  action: toggle('Quiet hours', 'quietHours'),
  children: [],
});

const BLOCKED = 'count(identity.mutedDids)';

/** Who may start a conversation, and who is blocked, with the way to let each back. */
const who: SchemaNode = panelCard({
  title: 'Who can reach you',
  children: [
    settingRow('Who can message you', {
      icon: 'envelope-simple',
      sub: {
        $: `${P}.whoCanMessage == 'spaces' ? 'People you share a space with. Anyone else can’t start a conversation.' : 'Anyone. People you don’t share a space with go to Requests until you accept.'`,
      },
      end: {
        type: 'we-select',
        props: {
          label: 'Who can message you',
          size: 'sm',
          options: [
            { value: 'anyone', label: 'Anyone' },
            { value: 'spaces', label: 'People I share a space with' },
          ],
          value: { $: `${P}.whoCanMessage` },
          onChange: { $invoke: 'weApp.activity.setPreference', args: ['whoCanMessage', { $: 'event.detail' }] },
        },
      },
      divided: false,
    }),
    settingRow('Blocked', {
      icon: 'prohibit',
      sub: {
        $: `${BLOCKED} == 0 ? 'Nobody. Blocking someone hides what they write, everywhere.' : ${BLOCKED} + (${BLOCKED} == 1 ? ' person' : ' people') + '. You don’t see what they write, anywhere.'`,
      },
      end: {
        type: 'we-button',
        props: {
          size: 'sm',
          variant: 'outline',
          disabled: { $: `${BLOCKED} == 0` },
          onClick: { $toggleLocal: 'managingBlocked' },
        },
        children: [{ $: "local.managingBlocked ? 'Done' : 'Manage'" }],
      },
    }),
    {
      type: '$if',
      props: {
        condition: { $: 'local.managingBlocked' },
        then: {
          type: 'Column',
          props: { gap: 'related', pb: 'item', width: '100%' },
          children: [
            {
              type: '$each',
              props: { items: { $: 'identity.mutedDids' }, as: 'did' },
              children: [
                {
                  type: '$agent',
                  props: { did: { $: 'did' }, as: 'person' },
                  children: [
                    {
                      type: 'Row',
                      props: { gap: 'peers', ay: 'center', width: '100%' },
                      children: [
                        {
                          type: 'we-avatar',
                          props: {
                            image: { $: 'person.avatar' },
                            initials: { $: 'person.name' },
                            hash: { $: 'person.did' },
                            size: '700',
                          },
                        },
                        words([{ $: 'person.name' }], { fontSize: '200', flex: '1', truncate: true }),
                        smallButton(
                          'Unblock',
                          { $invoke: 'weApp.messages.unblock', args: [{ $: 'did' }] },
                          {
                            variant: 'ghost',
                          },
                        ),
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    },
  ],
});

/** The spaces held whose own level is quieter than this page: turned down to nothing, or muted for now. */
const TURNED_DOWN = `filter(shell.spaces, { kind: ['personal', 'shared'] }).filter(s, ${LEVELS}[s.id].level == 'nothing' || ${LEVELS}[s.id].muted)`;

/** One space turned down: its tile, how far, and the way to its own panel, where that is changed. */
const turnedDownRow: SchemaNode = settingRow(
  { $: 'space.name' },
  {
    sub: {
      $: `${LEVELS}[space.id].muted ? 'Muted for now' + (${LEVELS}[space.id].level == 'nothing' ? ', and turned down to nothing' : '') : 'Turned down to nothing'`,
    },
    end: smallButton('Open space panel', [
      { $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.spaceId' }] },
      { $invoke: 'shell.openSpaceSettings' },
    ]),
    divided: { $: `space.id != first(${TURNED_DOWN}).id` },
  },
);

/** The row's words, led by the space's own tile rather than a glyph. */
const withTile = (row: SchemaNode): SchemaNode => ({
  ...row,
  children: [
    {
      type: 'we-avatar',
      props: {
        image: { $: 'space.avatar' },
        initials: { $: 'space.name' },
        hash: { $: 'space.id' },
        hue: { $: 'space.hue' },
        size: '700',
        shape: 'tile',
        fill: 'vivid',
        flexShrink: '0',
      },
    },
    ...(row.children ?? []),
  ],
});

const turnedDown: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.activity.available' },
    then: panelCard({
      title: 'Turned down by a space',
      children: [
        {
          type: '$each',
          props: { items: { $: TURNED_DOWN }, as: 'space' },
          children: [withTile(turnedDownRow)],
        },
        words(
          [
            {
              $: `count(${TURNED_DOWN}) ? 'You set these from each space’s own panel. They only ever make things quieter than here.' : 'No space is turned down. You can do that from each space’s own panel; it only ever makes things quieter than here.'`,
            },
          ],
          { fontSize: '100', color: 'text-muted', pt: '150' },
        ),
      ],
    }),
  },
};

export const notificationsArea: Omit<RouteSchema, 'path'> = weArea(
  [
    areaLine('What you hear about, across every space. A space can also turn itself down from its own panel.'),
    matrix,
    how,
    quiet,
    turnedDown,
    who,
  ],
  { managingBlocked: { type: 'boolean', initial: false } },
);
