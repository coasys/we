/**
 * The small pieces every Hollyhock page is made of: a person's face and name, a role badge, a topic
 * dot, a card, a pill button, the reactions under a post. Each is a function returning template
 * nodes, so a page reads as the mock's markup does — and each takes the expression its record is
 * under, so the same piece serves a post on the feed and one in a thread.
 */
import type { SchemaNode } from '@we/schema-shared';

export type Expr = { $: string };
export const $ = (expression: string): Expr => ({ $: expression });

// --------------------------------------------------------------------------------- reading

/** A member's profile, by the DID an expression names. */
export const profile = (did: string) => `find(identity.profiles, { did: ${did} })`;

/**
 * The reader, by the DID they are listed under: among the members, on a profile, beside a face. A
 * record they wrote may name another of their devices, so "is this mine" is `in identity.ownDids`.
 */
export const ME = 'last(identity.ownDids)';

/** Everybody here now, the reader first and once: `presence.online` may list them too. */
export const HERE_NOW = `concat([${ME}], distinct(presence.online.map(p, p.did)).filter(d, !(d in identity.ownDids)))`;

/** The role somebody holds here, by slug. Being muted is a restriction, not something to wear. */
export const roleOf = (did: string) =>
  `first(local.grants.filter(held, held.agent == ${did} && held.role != 'muted')).role`;

/** A role's own name. The host's administrator role has no `Role` record of its own. */
export const roleName = (slug: string) =>
  `(find(local.roles, { slug: ${slug} }) ? find(local.roles, { slug: ${slug} }).name : ${slug} == 'admin' ? 'Admin' : ${slug})`;

/** The tone of the roles most spaces have; any other role a community names is drawn neutral. */
export const ROLE_TONE = `{ admin: 'accent', steward: 'accent', moderator: 'orange', organiser: 'orange', new: 'purple' }`;
const roleTone = (did: string) => `(${ROLE_TONE}[${roleOf(did)}] ?? 'neutral')`;

/** How somebody introduces themselves to this space, if they have. */
export const introOf = (did: string) => `find(local.intros, { agent: ${did} })`;

/**
 * The space's channels: the ones filed straight into its own collection. That collection is itself a
 * channel with no name, so asking for every channel would list it too.
 */
export const CHANNELS = {
  entity: 'CollectionBlock',
  where: { kind: 'channel' },
  scope: { anchor: 'CollectionBlock', via: 'children', anchorId: $('spaceSettings.currentSpace.root') },
  order: { createdAt: 'asc' },
  when: $('spaceSettings.currentSpace.root'),
};

/** The space's own queries a page that draws people and posts needs. */
export const PEOPLE_QUERIES = {
  grants: { entity: 'RoleGrant' },
  roles: { entity: 'Role' },
  intros: { entity: 'Introduction' },
};
export const TOPIC_QUERIES = {
  topics: { entity: 'Topic' },
  about: { entity: 'Relationship', where: { targetType: 'Topic' } },
  aboutTypes: { entity: 'RelationshipType', where: { slug: 'about' } },
};
export const SIGNAL_QUERIES = { signalTypes: { entity: 'SignalType', subscribe: true } };

/** Today, as the calendar sees it: `YYYY-MM-DD`. */
export const TODAY = 'calendarMonth({ offset: 0 }).find(d, d.isToday).date';

/** A topic's palette family; one made without a colour takes the theme's accent. */
export const topicTone = (topic: string) => `(${topic}.color ? ${topic}.color : 'accent')`;

/** The topic a record is about, from its `about` relationship. */
export const topicOf = (record: string) =>
  `find(local.topics, { id: local.about.find(r, r.source == ${record}.id).target })`;

// --------------------------------------------------------------------------------- atoms

export const t = (props: Record<string, unknown>, ...children: unknown[]): SchemaNode =>
  ({ type: 'we-text', props, children }) as SchemaNode;

export const icon = (name: string | Expr, props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-icon',
  props: { name, ...props },
});

export const row = (props: Record<string, unknown>, ...children: SchemaNode[]): SchemaNode =>
  ({ type: 'Row', props, children }) as SchemaNode;

export const col = (props: Record<string, unknown>, ...children: SchemaNode[]): SchemaNode =>
  ({ type: 'Column', props, children }) as SchemaNode;

export const when = (condition: string, then: SchemaNode, otherwise?: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: $(condition), then, ...(otherwise ? { else: otherwise } : {}) },
});

export const each = (items: string, as: string, ...children: SchemaNode[]): SchemaNode => ({
  type: '$each',
  props: { items: $(items), as },
  children,
});

/**
 * Go to a page. `query` states the whole of its query, and `'{}'` clears it: a bare path to the page
 * already on screen goes nowhere, so a way back from an open record has to say it is leaving it.
 */
export const go = (path: string | Expr, query?: string) => ({
  $invoke: 'navigation.navigate',
  args: query ? [path, $(`{ query: ${query} }`)] : [path],
});

/** A card: the mock's `.card` — surface, hairline, the theme's surface corner, a resting shadow. */
export const card = (props: Record<string, unknown>, ...children: SchemaNode[]): SchemaNode =>
  col({ bg: 'surface', border: '1px solid border', r: 'surface', shadow: 'sm', width: '100%', ...props }, ...children);

/** A person's face: their picture, or their DID's pattern while it has not arrived. */
export const avatar = (did: string, size = 'md', props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-avatar',
  props: { image: $(`${profile(did)}.avatar`), hash: $(did), size, ...props },
});

/** A face with the green dot of somebody who is here. */
export const presentAvatar = (did: string, size = 'md'): SchemaNode => ({
  type: 'Column',
  props: { position: 'relative', flex: '0 0 auto' },
  children: [
    avatar(did, size),
    when(
      `${did} in presence.online.map(p, p.did) || ${did} in identity.ownDids`,
      row({
        position: 'absolute',
        right: '-1px',
        bottom: '-1px',
        width: '10px',
        height: '10px',
        r: 'full',
        bg: 'success',
        border: '200 solid surface',
      }),
    ),
  ],
});

/** A member's role as a soft badge, left off for a plain member. */
export const roleBadge = (did: string): SchemaNode =>
  when(
    `${roleOf(did)} && ${roleOf(did)} != 'member'`,
    row(
      {
        px: '150',
        height: '18px',
        ay: 'center',
        r: 'pill',
        bg: $(`${roleTone(did)} == 'neutral' ? 'surface-sunken' : ${roleTone(did)} + '-soft'`),
        flex: '0 0 auto',
      },
      t(
        {
          fontSize: '50',
          fontWeight: 'semibold',
          color: $(`${roleTone(did)} == 'neutral' ? 'text-muted' : ${roleTone(did)} + '-text'`),
          lineHeight: 'none',
        },
        $(roleName(roleOf(did))),
      ),
    ),
  );

/** A topic: its colour as a dot and its name in that colour. */
export const topicDot = (topic: string): SchemaNode =>
  when(
    topic,
    row(
      { gap: 'tight', ay: 'center' },
      row({ width: '7px', height: '7px', r: 'full', bg: $(topicTone(topic)) }),
      t({ fontSize: '100', fontWeight: 'medium', color: $(`${topicTone(topic)} + '-text'`) }, $(`${topic}.name`)),
    ),
  );

/**
 * A button drawn as anything: the native button (focus ring, keyboard) around a box the page
 * styles itself. The mock's chips, nav items and rows are all this.
 */
export const press = (
  onClick: unknown,
  box: Record<string, unknown>,
  children: SchemaNode[],
  label?: string | Expr,
): SchemaNode =>
  ({
    type: 'we-button',
    props: {
      variant: 'bare',
      ...(onClick ? { onClick } : {}),
      ...(label ? { label } : {}),
      width: box.width ?? 'auto',
      ...(box.display ? { display: box.display } : {}),
      ...(box.flex ? { flex: box.flex } : {}),
      ...(box.mdUpProps ? { mdUpProps: box.mdUpProps } : {}),
      ...(box.smUpProps ? { smUpProps: box.smUpProps } : {}),
    },
    children: [
      box.direction === 'column'
        ? col(
            {
              textAlign: 'left',
              fontWeight: 'regular',
              ...box,
              direction: undefined,
              ax: box.ay,
              ay: box.ax,
              width: '100%',
            },
            ...children,
          )
        : row({ ay: 'center', textAlign: 'left', fontWeight: 'regular', ...box, width: '100%' }, ...children),
    ],
  }) as unknown as SchemaNode;

/** A filter chip: outlined at rest, filled with the inverse surface while chosen. */
export const chip = (label: string | Expr, selected: string, onClick: unknown, extra: SchemaNode[] = []): SchemaNode =>
  press(
    onClick,
    {
      gap: 'related',
      height: '34px',
      /* pinned: pill button's inset */ px: '400',
      flex: '0 0 auto',
      r: 'pill',
      border: $(`${selected} ? '1px solid surface-inverse' : '1px solid border'`),
      bg: $(`${selected} ? 'surface-inverse' : 'surface'`),
      hoverProps: { borderColor: 'border-hover' },
    },
    [
      t({ fontSize: '200', fontWeight: 'medium', color: $(`${selected} ? 'on-inverse' : 'text-muted'`) }, label),
      ...extra,
    ],
  );

/** The mock's secondary button: surface, hairline, a resting shadow. */
export const secondary = (label: string | Expr, onClick: unknown = null, iconName?: string): SchemaNode =>
  press(
    onClick,
    {
      gap: 'related',
      height: '32px',
      /* pinned: pill button's inset */ px: '300',
      flex: '0 0 auto',
      r: 'pill',
      bg: 'surface',
      border: '1px solid border',
      shadow: 'sm',
      hoverProps: { bg: 'surface-hover', borderColor: 'border-hover' },
      activeProps: { bg: 'surface-active' },
    },
    [
      ...(iconName ? [icon(iconName, { size: 'sm', color: 'text-muted' })] : []),
      t({ fontSize: '200', fontWeight: 'semibold' }, label),
    ],
  );

/** A faint middle dot between two pieces of metadata. */
export const dot: SchemaNode = t({ color: 'text-faint', fontSize: '100' }, '·');

// --------------------------------------------------------------------------------- the space itself

/** The space's own cover, or a quiet band of the accent while it has none. */
export const spaceCover = (): SchemaNode =>
  when(
    'spaceSettings.currentSpace.coverImage',
    {
      type: 'we-image',
      props: { src: $('spaceSettings.currentSpace.coverImage'), alt: '', fit: 'cover', width: '100%', height: '100%' },
    },
    row({ width: '100%', height: '100%', bg: 'accent-soft' }),
  );

/** The space's own picture, or the first letter of its name on the accent. */
export const spaceMark = (fontSize: string): SchemaNode =>
  when(
    'spaceSettings.currentSpace.avatar',
    {
      type: 'we-image',
      props: { src: $('spaceSettings.currentSpace.avatar'), alt: '', fit: 'cover', width: '100%', height: '100%' },
    },
    row(
      { width: '100%', height: '100%', bg: 'accent', ax: 'center', ay: 'center' },
      t(
        { fontSize, fontWeight: 'bold', color: 'on-accent', lineHeight: 'none' },
        $("upper(first(split(trim(spaceSettings.currentSpace.name), '')))"),
      ),
    ),
  );

/** A label over the control it names. */
export const labelled = (label: string, control: SchemaNode): SchemaNode =>
  col({ gap: 'tight', width: '100%' }, t({ fontSize: '200', fontWeight: 'semibold' }, label), control);

/**
 * Whatever is pressed to add a channel, with the dialog it opens: a name and what it is for. The new
 * channel opens once it is made.
 */
export function addChannel(trigger: (open: unknown) => SchemaNode): SchemaNode {
  const close = [
    { $setLocal: 'addingChannel', value: false },
    { $setLocal: 'channelName', value: '' },
    { $setLocal: 'channelAbout', value: '' },
  ];
  const input = (local: string, placeholder: string, extra: Record<string, unknown> = {}): SchemaNode => ({
    type: 'we-input',
    props: { placeholder, value: $(`local.${local}`), onInput: { $setLocal: local, value: $('arg.detail') }, ...extra },
  });
  return {
    type: 'Column',
    props: { flex: '0 0 auto' },
    $localState: {
      addingChannel: { type: 'boolean', initial: false },
      channelName: { type: 'string', initial: '' },
      channelAbout: { type: 'string', initial: '' },
    },
    children: [
      trigger({ $setLocal: 'addingChannel', value: true }),
      when('local.addingChannel', {
        type: 'we-modal',
        props: { size: 'sm', close },
        children: [
          col(
            { gap: 'group', width: '100%' },
            t({ variant: 'heading-md' }, 'New channel'),
            labelled('Name', input('channelName', 'What it is called', { autofocus: true })),
            labelled('What it is for', input('channelAbout', 'Optional')),
            row(
              { gap: 'related', ax: 'end', width: '100%' },
              { type: 'we-button', props: { variant: 'ghost', onClick: close }, children: ['Cancel'] },
              {
                type: 'we-button',
                props: {
                  variant: 'solid',
                  disabled: $("trim(local.channelName) == ''"),
                  onClick: [
                    {
                      $invoke: 'ops.core.createRecord',
                      args: [
                        $(
                          "{ entity: 'CollectionBlock', fields: { kind: 'channel', mode: 'feed', title: trim(local.channelName), description: trim(local.channelAbout) }, home: spaceSettings.currentSpace.root }",
                        ),
                      ],
                      onSuccess: [go('~/chat', '{ id: result }'), ...close],
                    },
                  ],
                },
                children: ['Add channel'],
              },
            ),
          ),
        ],
      }),
    ],
  } as unknown as SchemaNode;
}

// --------------------------------------------------------------------------------- reactions

/** The viewer's own reaction of one type on a record. */
const mine = (record: string, type: string) =>
  `${record}.signals.exists(s, s.signalTypeId == ${type}.id && s.author in identity.ownDids)`;

/**
 * The reactions under a post or a message: a pill per emoji in use, the viewer's own tinted and
 * pressing one again taking it back, then a dashed pill to add one.
 */
export function reactions(record: string, opts: { size?: 'sm' | 'xs'; add?: boolean } = {}): SchemaNode {
  const small = opts.size === 'xs';
  return row(
    { gap: 'related', ay: 'center', wrap: true, flex: '0 1 auto', minWidth: '0' },
    each(
      `signalTypesByUse({ types: local.signalTypes, signals: ${record}.signals }).filter(k, signalTally({ signals: filter(${record}.signals, { signalTypeId: k.id }), type: k }) > 0)`,
      'kind',
      row(
        {
          gap: '150',
          ay: 'center',
          height: small ? '26px' : '30px',
          pl: '200',
          pr: '250',
          r: 'pill',
          cursor: 'pointer',
          bg: $(`${mine(record, 'kind')} ? 'accent-soft' : 'surface-sunken'`),
          border: $(`${mine(record, 'kind')} ? '1px solid accent-border' : '1px solid transparent'`),
          hoverProps: { borderColor: 'border-hover' },
          activeProps: { transform: 'scale(0.95)' },
          transition: 'background 200, border-color 200',
          onClick: {
            $if: {
              condition: $(mine(record, 'kind')),
              then: { $invoke: 'ops.core.withdrawSignal', args: [$(`{ node: ${record}.id, signalType: kind.id }`)] },
              else: {
                $invoke: 'ops.core.upsertSignal',
                args: [$(`{ node: ${record}.id, signalType: kind.id, value: 1 }`)],
              },
            },
          },
        },
        icon($('kind.icon'), { size: small ? '13px' : '15px' }),
        t(
          {
            fontSize: small ? '100' : '200',
            fontWeight: $(`${mine(record, 'kind')} ? 'semibold' : 'medium'`),
            color: $(`${mine(record, 'kind')} ? 'accent-text' : 'text-muted'`),
          },
          $(`signalTally({ signals: filter(${record}.signals, { signalTypeId: kind.id }), type: kind })`),
        ),
      ),
    ),
    ...(opts.add === false
      ? []
      : [
          popover(
            row(
              {
                ay: 'center',
                ax: 'center',
                height: small ? '26px' : '30px',
                px: '200',
                r: 'pill',
                border: '1px dashed border',
                color: 'text-faint',
                cursor: 'pointer',
                hoverProps: { borderColor: 'border-hover', color: 'text-muted' },
              },
              icon('smiley', { size: 'sm' }),
              t({ fontSize: '100', fontWeight: 'bold', mt: '-200', ml: '-50' }, '+'),
            ),
            reactionPicker(record),
            { label: 'Add a reaction' },
          ),
        ]),
  );
}

// --------------------------------------------------------------------------------- floating things

/**
 * Something that opens a floating panel: the trigger pressed, the panel beside it. `we-popover`
 * owns the opening, the placement and the dismissing; a press inside the panel that should close it
 * says so with `dismiss` (a menu item) or by being a menu item at all.
 */
export function popover(
  trigger: SchemaNode,
  content: SchemaNode,
  opts: { placement?: string; label?: string } = {},
): SchemaNode {
  return {
    type: 'we-popover',
    props: { placement: opts.placement ?? 'bottom-start' },
    children: [
      {
        type: 'we-button',
        slot: 'trigger',
        props: { variant: 'bare', ...(opts.label ? { label: opts.label } : {}) },
        children: [trigger],
      },
      { type: 'div', slot: 'content', children: [content] },
    ],
  };
}

export interface MenuItem {
  label: string | Expr;
  icon: string;
  onSelect: unknown;
  /** Shown only while this holds. */
  when?: string;
  tone?: 'danger';
}

/** A menu of actions in a popover, each closing it as it fires. */
export function menu(
  trigger: SchemaNode,
  items: MenuItem[],
  opts: { placement?: string; label?: string } = {},
): SchemaNode {
  const item = (m: MenuItem): SchemaNode => {
    const node = {
      type: 'we-menu-item',
      props: { dismiss: true, onSelect: m.onSelect, ...(m.tone ? { tone: m.tone } : {}) },
      children: [
        icon(m.icon, { size: 'sm', slot: 'start', color: m.tone === 'danger' ? 'danger-text' : 'text-muted' }),
        m.label,
      ],
    } as unknown as SchemaNode;
    return m.when ? when(m.when, node) : node;
  };
  return popover(
    trigger,
    { type: 'we-menu', children: items.map(item) },
    {
      placement: opts.placement ?? 'bottom-end',
      label: opts.label,
    },
  );
}

/**
 * Every reaction the space offers, as a grid of faces: pressing one gives it, or takes it back when
 * it is already the reader's.
 */
export function reactionPicker(record: string): SchemaNode {
  return {
    type: 'Grid',
    props: {
      columns: 6,
      gap: 'tight',
      p: '200',
      bg: 'surface-raised',
      r: 'surface',
      shadow: 'lg',
      border: '1px solid border',
    },
    children: [
      each("local.signalTypes.filter(s, s.mode == 'toggle' && !s.retired)", 'kind', {
        type: 'we-button',
        props: {
          variant: 'ghost',
          size: 'sm',
          square: true,
          label: $('kind.name'),
          bg: $(`${mine(record, 'kind')} ? 'accent-soft' : 'transparent'`),
          onClick: {
            $if: {
              condition: $(mine(record, 'kind')),
              then: { $invoke: 'ops.core.withdrawSignal', args: [$(`{ node: ${record}.id, signalType: kind.id }`)] },
              else: {
                $invoke: 'ops.core.upsertSignal',
                args: [$(`{ node: ${record}.id, signalType: kind.id, value: 1 }`)],
              },
            },
          },
        },
        children: [icon($('kind.icon'), { size: '450' })],
      }),
    ],
  };
}
