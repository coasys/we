/**
 * Notifications — what a person hears about, across every space they are in, and who may write to
 * them. Each space can turn itself down from its own panel (`spaces/SpaceHub.schema.ts`); this is the
 * person's answer everywhere.
 *
 * Kept where their other settings are, in their own dataset: `weApp.activity.preferences` reads them,
 * `setPreference` writes one.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

/** The kinds a person hears about, each with a switch for in WE and one for this computer. */
const KINDS: { key: string; label: string; says: string; icon: string }[] = [
  { key: 'messages', label: 'Messages', says: 'Someone writes to you', icon: 'chat-circle' },
  {
    key: 'waiting',
    label: 'Waiting on you',
    says: 'A step needs your advice, approval or answer',
    icon: 'hand-pointing',
  },
  { key: 'given', label: 'Given to you', says: 'You’re assigned something, or asked to review it', icon: 'user-plus' },
  { key: 'mention', label: 'Mentions', says: 'Someone names you', icon: 'at' },
  { key: 'reply', label: 'Replies', says: 'Someone answers what you wrote', icon: 'arrow-bend-up-left' },
  { key: 'events', label: 'Events you started', says: 'People say they’re coming', icon: 'calendar-blank' },
  { key: 'reaction', label: 'Reactions', says: 'Likes and the like, grouped', icon: 'heart' },
];

const P = 'weApp.activity.preferences';

/** A glyph on a quiet square: what every row leads with. */
const glyph = (icon: string): SchemaNode => ({
  type: 'Column',
  props: {
    width: '34px',
    height: '34px',
    r: '400',
    bg: 'surface-raised',
    border: '1px solid border',
    ax: 'center',
    ay: 'center',
    flexShrink: '0',
  },
  children: [{ type: 'we-icon', props: { name: icon, size: 'sm', color: 'text-muted' } }],
});

/** A row's words: what it is, and what it means. */
const words = (label: string, says: SchemaNode['children']): SchemaNode => ({
  type: 'Column',
  props: { flex: '1', minWidth: '0', gap: 'lines' },
  children: [text([label], { fontSize: '200' }), text(says, { fontSize: '100', color: 'text-muted' })],
});

/** A switch, named for whoever cannot see the row it is on, writing one preference. */
const toggle = (label: string, key: string): SchemaNode => ({
  type: 'we-switch',
  props: {
    label,
    checked: { $: `${P}.${key}` },
    onChange: { $invoke: 'weApp.activity.setPreference', args: [key, { $: 'event.detail' }] },
  },
});

/** One row of a card, with a line under it unless it is the last. */
const cardRow = (children: SchemaNode[], last: boolean): SchemaNode => ({
  type: 'Row',
  props: {
    gap: 'peers',
    ay: 'center',
    /* pinned: no family: taller than a list row: rows of a settings card */ py: '300',
    ...(last ? {} : { borderBottom: '1px solid border' }),
  },
  children,
});

/** A group of rows on a raised card. */
const card = (children: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props: {
    /* pinned: no family: settings card inset, not a surface */ px: '400',
    /* pinned: no family: settings card inset, not a surface */ py: '200',
    r: '600',
    bg: 'surface',
    border: '1px solid border',
  },
  children,
});

/** A column of switches, as wide as its heading, so the switches line up under it. */
const column = (child: SchemaNode): SchemaNode => ({
  type: 'Row',
  props: { width: '120px', ax: 'center', flexShrink: '0' },
  children: [child],
});

const kinds = card([
  {
    type: 'Row',
    props: { gap: 'peers', /* pinned: no family: column-heading row of a card */ pt: '200', pb: '100' },
    children: [
      { type: 'Column', props: { flex: '1' } },
      column(text(['In WE'], { fontSize: '100', color: 'text-faint' })),
      column(text(['On this computer'], { fontSize: '100', color: 'text-faint' })),
    ],
  },
  ...KINDS.map((kind, i) =>
    cardRow(
      [
        glyph(kind.icon),
        words(kind.label, [kind.says]),
        column(toggle(`${kind.label} in WE`, `inWe.${kind.key}`)),
        column(toggle(`${kind.label} on this computer`, `onComputer.${kind.key}`)),
      ],
      i === KINDS.length - 1,
    ),
  ),
]);

const when = card([
  cardRow(
    [
      glyph('moon'),
      words('Quiet hours', ['Nothing pops up 22:00 – 07:30. It all waits in Activity.']),
      toggle('Quiet hours', 'quietHours'),
    ],
    false,
  ),
  cardRow(
    [
      glyph('desktop'),
      words('When WE is closed', ['Keep WE in the tray so messages still arrive.']),
      toggle('When WE is closed', 'whenClosed'),
    ],
    false,
  ),
  cardRow(
    [
      glyph('device-mobile'),
      words('On your phone', ['Needs your host to be reachable when this computer sleeps.']),
      {
        type: 'we-tag',
        props: { bg: 'purple-soft', color: 'purple-text' },
        children: ['Later'],
      },
    ],
    true,
  ),
]);

const WHO_OPTIONS = [
  { value: 'anyone', label: 'Anyone' },
  { value: 'spaces', label: 'People I share a space with' },
];

/** Who is blocked, and the way to let each back. */
const blocked: SchemaNode = {
  type: 'Column',
  $localState: { managing: { type: 'boolean', initial: false } },
  children: [
    cardRow(
      [
        glyph('prohibit'),
        words('Blocked', [
          {
            $: "count(identity.mutedDids) == 0 ? 'Nobody. Blocking someone hides what they write, everywhere.' : count(identity.mutedDids) + (count(identity.mutedDids) == 1 ? ' person' : ' people') + '. You don’t see what they write, anywhere.'",
          },
        ]),
        {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: 'outline',
            disabled: { $: 'count(identity.mutedDids) == 0' },
            onClick: { $setLocal: 'managing', value: { $: '!local.managing' } },
          },
          children: [{ $: "local.managing ? 'Done' : 'Manage'" }],
        },
      ],
      true,
    ),
    {
      type: '$if',
      props: {
        condition: { $: 'local.managing' },
        then: {
          type: 'Column',
          props: { gap: 'related', /* pinned: no family: space after a muted list */ pb: '300', pl: '46px' },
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
                      props: { gap: 'peers', ay: 'center' },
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
                        text([{ $: 'person.name' }], { fontSize: '200', flex: '1', truncate: true }),
                        {
                          type: 'we-button',
                          props: {
                            size: 'sm',
                            variant: 'ghost',
                            onClick: { $invoke: 'weApp.messages.unblock', args: [{ $: 'did' }] },
                          },
                          children: ['Unblock'],
                        },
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
};

const who = card([
  cardRow(
    [
      glyph('envelope-simple'),
      words('Who can message you', [
        {
          $: `${P}.whoCanMessage == 'spaces' ? 'People you share a space with. Anyone else can’t start a conversation.' : 'Anyone. People you don’t share a space with go to Requests until you accept.'`,
        },
      ]),
      {
        type: 'we-select',
        props: {
          label: 'Who can message you',
          size: 'sm',
          options: WHO_OPTIONS,
          value: { $: `${P}.whoCanMessage` },
          onChange: { $invoke: 'weApp.activity.setPreference', args: ['whoCanMessage', { $: 'event.detail' }] },
        },
      },
    ],
    false,
  ),
  blocked,
]);

/** The Notifications page of a person's settings. */
export const notificationsPage: SchemaNode = {
  type: 'Column',
  props: { gap: 'group', maxWidth: '640px' },
  children: [
    {
      type: 'Column',
      props: { gap: 'related' },
      children: [
        text(['Notifications'], { tag: 'h2', fontSize: '28px', fontWeight: 'regular' }),
        text(['What you hear about, across all your spaces. Each space can turn itself down from its panel.'], {
          fontSize: '200',
          color: 'text-muted',
        }),
      ],
    },
    kinds,
    when,
    who,
  ],
};
