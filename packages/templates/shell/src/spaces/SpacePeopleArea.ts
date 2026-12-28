import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { confirmModal, field, formModal, MEMBERS } from '@we/template-kit';

import { cardRow, foldCard, headButton, panelCard, pill, tileIcon, words } from './panelParts.ts';
import { spaceAdmissionCard } from './SpaceAdmissionCard.ts';

/**
 * Who is in this space, the standings they hold across it, and the rules those standings carry: the
 * People area of WE's space panel (`SpaceHub.schema.ts`). The shared space settings, which other apps'
 * panels draw, keep their own section (`SpacePeople.ts`).
 *
 * A role is a part in the space itself, where an involvement is a part in one record. Roles sit here
 * rather than under How it works because the question is about people — who looks after this space —
 * and a community deciding that is not reasoning about its words.
 *
 * ## Why it needs the space open
 *
 * Roles and grants are read from the space's own dataset, so a row in the spaces list that is not the
 * open space cannot answer. It says so and offers to open it.
 *
 * ## A member's row, and its menu
 *
 * Each member with their face, whether they are here now (or when they were last), and the roles they
 * hold as pills in each role's colour. The `…` holds what can be done about them: the roles, ticked for
 * those they hold, for whoever administers the space; and a message to them. The menu reports a toggle
 * before its tick changes, so a ticked entry is a role to take away and an unticked one a role to give.
 * The one refusal — the last admin cannot lose `admin` — is the store's, and says so in a toast.
 *
 * ## The rules sit with the roles
 *
 * The space's policy names roles — moderators delete anything, admins change the settings — so it is
 * read beside them: the presets as cards, and each permission as a sentence beside who it is about
 * (`policy.ruleGroups`). The admins' own rules and those for looking after the space fold to a count:
 * most people never need them, and they are most of the list. Switching preset is offered to whoever
 * the policy lets change it (`can()`), and the store judges the switch again.
 *
 * A rule is changed one at a time. Taking one out asks first, and says what that opens up
 * (`rule.ifRemoved`). A sentence to fill in sets who alone may make, change or delete a kind of record
 * — or anything — and shows what it would replace before it is set. "Who alone" because permissions
 * on one action add up: making deletes admin-only has to take the members' permission away.
 *
 * While the node does not enforce rules, the card says so on its face and folds, on a hatched ground
 * that reads as "not working yet"; opened, the rules can still be set up ahead.
 *
 * ## An app's slots are wired here too
 *
 * An installed app's workflows count people through slots it names, which the space fills with its own
 * roles and kinds of involvement. Folded at the end, and shown only while an app here has any.
 */

/** Whether the viewer may change the rules: what offers each control below. */
const MAY_CHANGE_RULES = "can({ action: 'Policy.edit' })";

/** Wide enough for a member's roles to sit beside their name, and four role cards across. */
const WIDE = 'surface.width >= 560';

const openSpaceFirst: SchemaNode = panelCard({
  title: 'People',
  sub: 'Who holds which role is read from the space itself, so this one has to be open to see it.',
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'soft',
        size: 'sm',
        alignSelf: 'start',
        onClick: { $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.id' }] },
      },
      children: ['Open this space', { type: 'we-icon', props: { name: 'arrow-right', size: 'xs' } }],
    },
  ],
});

/*
  The space's roles and who holds them, read as its `Role`, `RoleGrant` and `RoleRevocation` records —
  bound by the section below. A grant is held until a revocation names it (see `RoleRevocation`);
  `admin` leads, and the rest follow as the community wrote them.
*/
const ROLES = "distinct(filter(local.roles, { slug: 'admin' }), local.roles)";

/**
 * Whether anybody is held to the rules, and so to the roles they name: false while the node does not
 * enforce them. Rules and Roles are both folded shut then, on a hatched ground, with Show disabled.
 */
const NOT_ENFORCED = 'spaceSettings.policy.enforced == false';

/** Whether a card is open: as its own state says, and never while not enforced. */
const opened = (shown: string): string => `(local.${shown} && !(${NOT_ENFORCED}))`;

/** A card's ground while not enforced, when it is always folded: set up ahead, not working yet. */
const hatched: SchemaProp = {
  $: `${NOT_ENFORCED} ? 'repeating-linear-gradient(135deg, surface 0 10px, surface-hover 10px 20px)' : ''`,
};

/** A card's Show / Hide, disabled while not enforced: there is nothing working to show. */
const foldButton = (shown: string): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: 'ghost',
    size: 'sm',
    gap: 'tight',
    disabled: { $: NOT_ENFORCED },
    'aria-expanded': { $: opened(shown) },
    onClick: { $setLocal: shown, value: { $: `!local.${shown}` } },
  },
  children: [
    { $: `${opened(shown)} ? 'Hide' : 'Show'` },
    { type: 'we-icon', props: { name: { $: `${opened(shown)} ? 'caret-down' : 'caret-right'` }, size: 'xs' } },
  ],
});

/** "Not enforced yet", beside a card's title while it is not. */
const notEnforcedTag: SchemaNode = {
  type: '$if',
  props: { condition: { $: NOT_ENFORCED }, then: pill('Not enforced yet', { tone: 'orange' }) },
};
const HELD = 'local.roleGrants.filter(g, !local.roleRevocations.exists(r, r.grant == g.id))';
/** Who holds the role a card draws, each once. */
const HOLDERS = `distinct(${HELD}.filter(g, g.role == role.slug).map(g, g.agent))`;
/** The roles a member holds, as records. */
const MEMBER_ROLES = `${ROLES}.filter(r, ${HELD}.exists(g, g.agent == member.did && g.role == r.slug))`;
/** The slugs a member holds. */
const MEMBER_HOLDS = `${MEMBER_ROLES}.map(r, r.slug)`;
/** A role's name, or its slug where it has none. */
const roleName = (role: string) => `(${role}.name ? ${role}.name : ${role}.slug)`;
/** A role's glyph: its own, else a crown for the admins and a shield for the rest. */
const roleIcon = (role: string) => `(${role}.icon ? ${role}.icon : (${role}.slug == 'admin' ? 'crown' : 'shield'))`;
/** A role's colour, a palette hue: its own, else the admins' gold and nothing for the rest. */
const roleTone = (role: string) => `(${role}.color ? ${role}.color : (${role}.slug == 'admin' ? 'yellow' : ''))`;

/** A role as a pill, in its glyph and colour: on a member's row, and beside a group of rules. */
const rolePill = (role: string): SchemaNode =>
  pill({ $: roleName(role) }, { icon: { $: roleIcon(role) }, tone: { $: roleTone(role) } });

const createRoleModal: SchemaNode = formModal({
  open: { $: 'local.createRoleOpen' },
  close: { $setLocal: 'createRoleOpen', value: false },
  title: 'New role',
  size: 'sm',
  localState: {
    roleName: { type: 'string', initial: '' },
    roleDescription: { type: 'string', initial: '' },
  },
  children: [
    field({ name: 'roleName', label: 'Name', placeholder: 'Moderator, Steward, Host…' }),
    field({
      name: 'roleDescription',
      label: 'What it means here',
      control: 'textarea',
      // The line a member reads before they grant it to somebody, so it is worth more than the name.
      placeholder: 'What somebody holding it looks after, and what they may do.',
      props: { rows: 2 },
    }),
  ],
  disabled: { $: '!local.roleName' },
  discardWhen: { $: 'local.roleName || local.roleDescription' },
  submitLabel: 'Create',
  submit: {
    $invoke: 'weApp.policy.createRole',
    args: [{ name: { $: 'local.roleName' }, description: { $: 'local.roleDescription' } }],
  },
});

// ── Members ────────────────────────────────────────────────────────────────────────────────────

/** The search, in lower case. */
const NEEDLE = "lower(local.memberQuery ?? '')";

/** The members the search leaves, in the space's order. */
const SHOWN_MEMBERS = `${MEMBERS}.filter(m, ${NEEDLE} == '' || contains(m.name, ${NEEDLE}))`;

/** Whether the member a row draws is here now. */
const HERE = 'presence.online.exists(p, p.did == member.did)';

/** When the member was last heard from, where this node has heard from them at all. */
const LAST_SEEN = 'find(presence.peers, { did: member.did }).updatedAt';

/** Whether the member a row draws is the viewer. */
const ME = 'member.did in identity.ownDids';

/** A member's face: their picture or initials, and a dot while they are here. */
const memberFace: SchemaNode = {
  type: 'Column',
  props: { position: 'relative', flexShrink: '0' },
  children: [
    {
      type: 'we-avatar',
      props: {
        size: '850',
        shape: 'circle',
        image: { $: 'member.avatar' },
        initials: { $: 'member.name' },
        hash: { $: 'member.did' },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: HERE },
        then: {
          type: 'Column',
          props: {
            position: 'absolute',
            right: '-1px',
            bottom: '-1px',
            width: '10px',
            height: '10px',
            r: 'pill',
            bg: 'success',
            ring: '0 0 0 2px var(--we-role-surface)',
            pointerEvents: 'none',
          },
        },
      },
    },
  ],
};

/** The roles a member holds, as pills. */
const memberPills = (props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `count(${MEMBER_ROLES}) > 0` },
    then: {
      type: 'Row',
      props: { gap: 'tight', wrap: true, ay: 'center', ...props },
      children: [{ type: '$each', props: { items: { $: MEMBER_ROLES }, as: 'held' }, children: [rolePill('held')] }],
    },
  },
});

/** What can be done about a member: their roles for an admin, and a message for anybody but themselves. */
const MENU_ITEMS = `concat(
  spaceSettings.canAdministerCurrentSpace && count(local.roles) > 0
    ? [{ type: 'group', id: 'roles', label: 'Roles', collapsible: false, items: ${ROLES}.map(r, { type: 'toggle', id: r.slug, label: ${roleName('r')}, checked: r.slug in ${MEMBER_HOLDS} }) }]
    : [],
  spaceSettings.canAdministerCurrentSpace && count(local.roles) > 0 && !(${ME}) ? [{ type: 'divider' }] : [],
  !(${ME}) ? [{ id: 'message', label: 'Message ' + (member.firstName ? member.firstName : member.name), icon: 'chat-circle-dots' }] : []
)`;

const memberMenu: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${MENU_ITEMS}) > 0` },
    then: {
      type: 'DropdownMenu',
      props: {
        triggerIcon: 'dots-three',
        triggerVariant: 'ghost',
        triggerTitle: 'Roles and more',
        size: 'sm',
        itemSize: 'sm',
        placement: 'bottom-end',
        items: { $: MENU_ITEMS },
        onSelect: {
          $if: {
            condition: { $: "arg.id == 'message'" },
            then: [
              { $invoke: 'weApp.messages.startDirect', args: [{ $: 'member.did' }] },
              { $invoke: 'shell.openView', args: ['messages'] },
            ],
            else: {
              $if: {
                condition: { $: 'arg.checked' },
                then: { $invoke: 'weApp.policy.revokeRole', args: [{ $: 'arg.id' }, { $: 'member.did' }] },
                else: { $invoke: 'weApp.policy.grantRole', args: [{ $: 'arg.id' }, { $: 'member.did' }] },
              },
            },
          },
        },
      },
    },
  },
};

/** "Here now", or when they were last, where this node has heard from them. */
const memberWhere: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: HERE },
    then: words(['Here now'], { fontSize: '100', color: 'text-muted' }),
    else: {
      type: '$if',
      props: {
        condition: { $: LAST_SEEN },
        then: {
          type: 'Row',
          props: { gap: 'tight', ay: 'center' },
          children: [
            words(['Last here'], { fontSize: '100', color: 'text-muted' }),
            {
              type: 'we-timestamp',
              props: { value: { $: LAST_SEEN }, relative: true, fontSize: '100', color: 'text-muted' },
            },
          ],
        },
      },
    },
  },
};

const memberRow: SchemaNode = cardRow(
  [
    memberFace,
    {
      type: 'Column',
      props: { gap: 'lines', flex: '1', minWidth: '0' },
      children: [
        {
          type: 'Row',
          props: { gap: 'tight', ay: 'baseline', minWidth: '0' },
          children: [
            words([{ $: 'member.name' }], { fontSize: '200', fontWeight: 'medium', truncate: true }),
            {
              type: '$if',
              props: {
                condition: { $: ME },
                then: words(['you'], {
                  fontSize: '0.71875rem',
                  fontWeight: 'medium',
                  color: 'text-faint',
                  flexShrink: '0',
                }),
              },
            },
          ],
        },
        memberWhere,
        // Narrow, the roles go under the name, where there is room for them.
        { type: '$if', props: { condition: { $: `!(${WIDE})` }, then: memberPills({ pt: '0.3125rem' }) } },
      ],
    },
    { type: '$if', props: { condition: { $: WIDE }, then: memberPills({ ax: 'end' }) } },
    memberMenu,
  ],
  {},
  { $: `member.did != first(${SHOWN_MEMBERS}).did` },
);

const searchField: SchemaNode = {
  type: 'we-input',
  props: {
    width: '100%',
    mb: '150',
    placeholder: { $: `'Search ' + count(${MEMBERS}) + (count(${MEMBERS}) == 1 ? ' member' : ' members')` },
    value: { $: 'local.memberQuery' },
    onInput: { $setLocal: 'memberQuery', value: { $: 'event.detail' } },
    label: 'Search members',
  },
  children: [{ type: 'we-icon', slot: 'start', props: { name: 'magnifying-glass', color: 'text-faint', mr: '200' } }],
};

const membersCard: SchemaNode = panelCard({
  title: 'Members',
  action: {
    type: '$if',
    props: {
      condition: { $: "space.kind == 'shared'" },
      then: headButton('Invite', 'user-plus', { $invoke: 'weApp.spaces.copyShareLink', args: [{ $: 'space.id' }] }),
    },
  },
  children: [
    searchField,
    { type: '$each', props: { items: { $: SHOWN_MEMBERS }, as: 'member' }, children: [memberRow] },
    {
      type: '$if',
      props: {
        condition: { $: `count(${SHOWN_MEMBERS}) == 0` },
        then: words(['Nobody here is called that.'], { fontSize: '200', color: 'text-muted', p: '200' }),
      },
    },
  ],
});

// ── Roles ──────────────────────────────────────────────────────────────────────────────────────

/** One role as a card: its glyph, its name, what it means, and how many hold it. */
const roleCard: SchemaNode = {
  type: 'Column',
  props: { gap: 'lines', p: '300', r: '500', border: '1px solid border', bg: 'page', minWidth: '0' },
  children: [
    {
      type: 'Column',
      props: { mb: '200' },
      children: [tileIcon({ $: roleIcon('role') }, { $: roleTone('role') }, 'md')],
    },
    words([{ $: roleName('role') }], { fontSize: '200', fontWeight: 'semibold' }),
    {
      type: '$if',
      props: {
        condition: { $: 'role.description' },
        then: words([{ $: 'role.description' }], { fontSize: '100', color: 'text-muted', lineHeight: '1.45' }),
      },
    },
    words(
      [
        {
          $: `count(${HOLDERS}) == 0 ? 'Nobody yet' : count(${HOLDERS}) + (count(${HOLDERS}) == 1 ? ' person' : ' people')`,
        },
      ],
      {
        fontSize: '100',
        color: 'text-faint',
        mt: '200',
      },
    ),
  ],
};

/** Folded roles: one line on where they stand. */
const rolesFolded: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', ay: 'start', color: 'text-muted' },
  children: [
    { type: 'we-icon', props: { name: 'lock-simple', size: 'xs', mt: '3px', color: 'text-faint' } },
    words(
      [
        {
          $: `'Roles start to count once your node enforces the rules that name them. ' + (count(${ROLES}) == 1 ? '1 role' : count(${ROLES}) + ' roles') + ' set up so far.'`,
        },
      ],
      { fontSize: '0.78125rem', lineHeight: '1.5', color: 'text-muted', flex: '1' },
    ),
  ],
};

/*
  Folded and hatched while not enforced, as Rules is: holding a role changes nothing until the rules
  that name it are enforced. New role stays only once they are, with the roles shown.
*/
const rolesCard: SchemaNode = panelCard({
  title: 'Roles',
  sub: 'The standing people hold here.',
  tag: notEnforcedTag,
  action: {
    type: 'Row',
    props: { gap: 'related', ay: 'center' },
    children: [
      {
        type: '$if',
        props: {
          condition: { $: `spaceSettings.canAdministerCurrentSpace && !(${NOT_ENFORCED})` },
          then: headButton('New role', 'plus', { $setLocal: 'createRoleOpen', value: true }, 'outline'),
        },
      },
      foldButton('rolesShown'),
    ],
  },
  props: { bgImage: hatched },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: opened('rolesShown') },
        then: {
          type: 'Grid',
          props: { columns: { $: `${WIDE} ? 4 : 2` }, gap: 'related' },
          children: [{ type: '$each', props: { items: { $: ROLES }, as: 'role' }, children: [roleCard] }],
        },
        else: rolesFolded,
      },
    },
    // Carries its own `$if` — see `formModal`.
    createRoleModal,
  ],
});

// ── Rules ──────────────────────────────────────────────────────────────────────────────────────

/** Who a rule can be about, in the builder: everyone, whoever made it, or one of the space's roles. */
const WHO_OPTIONS =
  "distinct([{ value: 'member', label: 'members' }, { value: 'author', label: 'whoever made it' }, { value: 'anyone', label: 'anyone' }], local.roles.map(r, { value: r.slug, label: lower(r.name) }))";
/** What a rule can be about, in the builder: anything, or one kind of record. */
const WHAT_OPTIONS =
  "distinct([{ value: '*', label: 'anything' }], recordTypes.creatable.map(k, { value: k.value, label: lower(k.label) }))";
const VERB_OPTIONS = [
  { value: 'create', label: 'make' },
  { value: 'edit', label: 'change' },
  { value: 'delete', label: 'delete' },
];

/**
 * One preset as a card: its glyph, its name and a line on what it lets people do. Chosen, it is
 * ringed in the accent and ticked. "Your own" is chosen while the space's rules are its own, and
 * pressing it opens the sentence below to change one.
 */
function presetCard(opts: {
  key: string;
  name: string;
  icon: string;
  description: string;
  chosen: string;
  press: SchemaProp;
}): SchemaNode {
  return {
    type: 'we-button',
    props: {
      variant: 'bare',
      pressed: { $: opts.chosen },
      disabled: { $: `!(${MAY_CHANGE_RULES})` },
      onClick: opts.press,
      position: 'relative',
      p: '300',
      r: '500',
      ax: 'start',
      ay: 'start',
      width: '100%',
      minWidth: '0',
      border: { $: `(${opts.chosen}) ? '1px solid accent' : '1px solid border'` },
      ring: { $: `(${opts.chosen}) ? '0 0 0 1px var(--we-role-accent)' : ''` },
      bg: { $: `(${opts.chosen}) ? 'selected' : 'page'` },
    },
    children: [
      {
        type: 'Column',
        props: { gap: 'lines', width: '100%', ax: 'start' },
        children: [
          {
            type: 'Column',
            props: {
              width: '26px',
              height: '26px',
              r: '400',
              ax: 'center',
              ay: 'center',
              bg: 'item-hover',
              mb: '150',
            },
            children: [{ type: 'we-icon', props: { name: opts.icon, size: 'xs' } }],
          },
          words([opts.name], { fontSize: '200', fontWeight: 'semibold' }),
          words([opts.description], { fontSize: '100', color: 'text-muted', lineHeight: '1.45', textAlign: 'start' }),
        ],
      },
      {
        type: '$if',
        props: {
          condition: { $: opts.chosen },
          then: {
            type: 'we-icon',
            props: {
              name: 'check-circle',
              size: 'sm',
              color: 'accent-text',
              position: 'absolute',
              top: '250',
              right: '250',
            },
          },
        },
      },
    ],
  };
}

const presets: SchemaNode = {
  type: 'Grid',
  props: { columns: { $: `${WIDE} ? 3 : 1` }, gap: 'related', mb: '300' },
  children: [
    presetCard({
      key: 'open',
      name: 'Open',
      icon: 'hand-pointing',
      description: 'Everyone who joined may do anything.',
      chosen: "spaceSettings.policy.preset == 'open'",
      press: { $invoke: 'weApp.policy.setPolicyPreset', args: ['open'] },
    }),
    presetCard({
      key: 'community',
      name: 'Community',
      icon: 'users-three',
      description: 'Make things, look after your own. Moderators tidy up.',
      chosen: "spaceSettings.policy.preset == 'community'",
      press: { $invoke: 'weApp.policy.setPolicyPreset', args: ['community'] },
    }),
    presetCard({
      key: 'own',
      name: 'Your own',
      icon: 'sliders-horizontal',
      description: 'Start from these and change any line.',
      chosen: 'spaceSettings.policy.loaded && !spaceSettings.policy.preset',
      press: { $setLocal: 'builderOpen', value: true },
    }),
  ],
};

/**
 * One rule, in words. Whoever may change the rules can take it out, after a question that says what
 * taking it out opens up (`rule.ifRemoved`).
 */
const ruleRow: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', ay: 'start', width: '100%' },
  $localState: { removeOpen: { type: 'boolean', initial: false }, removing: { type: 'boolean', initial: false } },
  children: [
    words([{ $: 'rule.says' }], { fontSize: '200', lineHeight: '1.5', flex: '1', minWidth: '0' }),
    {
      type: '$if',
      props: {
        condition: { $: MAY_CHANGE_RULES },
        then: {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'xs',
            title: 'Take this rule out',
            label: 'Take this rule out',
            color: 'text-faint',
            onClick: { $setLocal: 'removeOpen', value: true },
          },
          children: [{ type: 'we-icon', props: { name: 'x', size: 'xs' } }],
        },
      },
    },
    confirmModal({
      open: { $: 'local.removeOpen' },
      close: { $setLocal: 'removeOpen', value: false },
      title: 'Take this rule out?',
      body: { $: 'rule.says' },
      detail: { $: 'rule.ifRemoved' },
      confirmLabel: 'Take it out',
      busyLocal: 'removing',
      confirm: { $invoke: 'weApp.policy.removePolicyRule', args: [{ $: 'rule.index' }] },
    }),
  ],
};

/** A group that folds to a count: the admins' own rules, and those for looking after the space. */
const FOLDED = "group.key == 'governance' || group.key == 'role:admin'";

/** The role a group of rules is about, where it is one. */
const GROUP_ROLE = "local.roles.find(r, 'role:' + r.slug == group.key)";

/** Who a group is about, as a pill: the role's own, else a glyph for everyone, a thing's maker, the space. */
const groupWho: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: GROUP_ROLE },
    then: pill({ $: 'group.label' }, { icon: { $: roleIcon(GROUP_ROLE) }, tone: { $: roleTone(GROUP_ROLE) } }),
    else: pill(
      { $: 'group.label' },
      {
        icon: {
          $: "group.key == 'everyone' ? 'users' : group.key == 'author' ? 'user' : group.key == 'governance' ? 'gear-six' : 'question'",
        },
      },
    ),
  },
};

/** One group of rules beside who they are about. The admins' fold to a count until opened. */
const ruleGroup: SchemaNode = {
  type: 'Grid',
  props: {
    template: { $: `${WIDE} ? '120px minmax(0, 1fr)' : 'minmax(0, 1fr)'` },
    gap: { $: `${WIDE} ? '300' : '0.375rem'` },
    ay: 'start',
    py: '250',
    borderTop: '1px solid border',
  },
  $localState: { groupOpen: { type: 'boolean', initial: false } },
  children: [
    { type: 'Row', props: { minWidth: '0' }, children: [groupWho] },
    {
      type: 'Column',
      props: { gap: 'tight', minWidth: '0' },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: FOLDED },
            then: {
              type: 'we-button',
              props: {
                variant: 'bare',
                gap: 'related',
                ay: 'center',
                px: '150',
                py: '100',
                ml: '-150',
                ax: 'start',
                color: 'text-muted',
                fontSize: '100',
                'aria-expanded': { $: 'local.groupOpen' },
                onClick: { $setLocal: 'groupOpen', value: { $: '!local.groupOpen' } },
              },
              children: [
                {
                  type: 'we-icon',
                  props: { name: { $: "local.groupOpen ? 'caret-down' : 'caret-right'" }, size: 'xs' },
                },
                { $: "count(group.rules) + (count(group.rules) == 1 ? ' permission' : ' permissions')" },
              ],
            },
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: `!(${FOLDED}) || local.groupOpen` },
            then: {
              type: 'Column',
              props: { gap: 'tight' },
              children: [{ type: '$each', props: { items: { $: 'group.rules' }, as: 'rule' }, children: [ruleRow] }],
            },
          },
        },
      ],
    },
  ],
};

/** The rule the builder would set, as a sentence. */
const BUILT = `'Only ' + find(${WHO_OPTIONS}, { value: local.ruleWho }).label + ' will be able to ' + find(${JSON.stringify(VERB_OPTIONS).replace(/"/g, "'")}, { value: local.ruleVerb }).label + ' ' + find(${WHAT_OPTIONS}, { value: local.ruleWhat }).label + '.'`;
/** The rule it replaces, when one names the same thing. */
const REPLACED = "find(spaceSettings.policy.rules, { action: local.ruleWhat + '.' + local.ruleVerb })";

/** A choice inside the sentence, drawn as a token. */
const token = (key: string, options: SchemaProp, label: string): SchemaNode => ({
  type: 'we-select',
  props: {
    variant: 'token',
    size: 'sm',
    label,
    value: { $: `local.${key}` },
    options,
    onChange: { $setLocal: key, value: { $: 'event.detail' } },
  },
});

/**
 * A rule as a sentence to fill in — "Only [members] may [delete] [decisions]" — with what it would
 * replace beneath, before anything is set. On a dashed card: it is a draft until added.
 */
const ruleBuilder: SchemaNode = {
  type: 'Column',
  props: { gap: '250', mt: '250', p: '350', r: '500', border: '1px dashed border-strong' },
  $localState: {
    ruleWho: { type: 'string', initial: 'member' },
    ruleVerb: { type: 'string', initial: 'delete' },
    ruleWhat: { type: 'string', initial: '*' },
  },
  children: [
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center', wrap: true, fontSize: '300' },
      children: [
        words(['Only'], { fontSize: '300' }),
        token('ruleWho', { $: WHO_OPTIONS }, 'Who'),
        words(['may'], { fontSize: '300' }),
        token('ruleVerb', VERB_OPTIONS, 'Do what'),
        token('ruleWhat', { $: WHAT_OPTIONS }, 'To what'),
      ],
    },
    {
      type: 'Row',
      props: { gap: 'related', ay: 'start', color: 'text-muted' },
      children: [
        { type: 'we-icon', props: { name: 'info', size: 'xs', mt: '50' } },
        words(
          [
            {
              $: `${REPLACED} ? ${BUILT} + ' It replaces: ' + ${REPLACED}.says : ${BUILT} + ' It goes in front of the general rule for this, which stays for everything else.'`,
            },
          ],
          { fontSize: '100', color: 'text-muted', lineHeight: '1.5', flex: '1' },
        ),
      ],
    },
    {
      type: 'Row',
      props: { gap: 'related', ax: 'end' },
      children: [
        {
          type: 'we-button',
          props: { variant: 'ghost', size: 'sm', onClick: { $setLocal: 'builderOpen', value: false } },
          children: ['Cancel'],
        },
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            size: 'sm',
            onClick: [
              {
                $invoke: 'weApp.policy.setPolicyRule',
                args: [{ $: '{ what: local.ruleWhat, verb: local.ruleVerb, who: local.ruleWho }' }],
              },
              { $setLocal: 'builderOpen', value: false },
            ],
          },
          children: ['Add this rule'],
        },
      ],
    },
  ],
};

/** The presets, the rules beside who they are about, and the sentence that adds one. */
const rulesBody: SchemaNode = {
  type: 'Column',
  props: { gap: '0', width: '100%' },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: NOT_ENFORCED },
        then: {
          type: 'Row',
          props: {
            gap: '250',
            ay: 'start',
            /* pinned: no family: callout inset */ px: '300',
            py: '250',
            r: '450',
            bg: 'orange-soft',
            color: 'orange-text',
            mb: '250',
          },
          children: [
            { type: 'we-icon', props: { name: 'info', size: 'sm', mt: '50' } },
            words(
              [
                {
                  type: 'we-text',
                  props: { inline: true, fontWeight: 'semibold', color: 'orange-text' },
                  children: ['Not enforced yet. '],
                },
                'Everyone here can do anything for now. These rules start to apply when your node enforces them — you can set them up already.',
              ],
              { fontSize: '0.78125rem', lineHeight: '1.5', color: 'orange-text', flex: '1' },
            ),
          ],
        },
      },
    },
    presets,
    { type: '$each', props: { items: { $: 'spaceSettings.policy.ruleGroups' }, as: 'group' }, children: [ruleGroup] },
    {
      type: '$if',
      props: {
        condition: { $: MAY_CHANGE_RULES },
        then: {
          type: '$if',
          props: {
            condition: { $: 'local.builderOpen' },
            then: ruleBuilder,
            else: {
              type: 'we-button',
              props: {
                variant: 'ghost',
                size: 'sm',
                alignSelf: 'start',
                mt: '200',
                onClick: { $setLocal: 'builderOpen', value: true },
              },
              children: [{ type: 'we-icon', props: { name: 'plus', size: 'xs' } }, 'Add a rule'],
            },
          },
        },
      },
    },
  ],
};

/** The preset in use, by name, for the folded card's line. */
const PRESET_NAME =
  "spaceSettings.policy.preset == 'community' ? 'Community' : spaceSettings.policy.preset == 'open' ? 'Open' : 'rules of its own'";

/** Folded: one line on where the rules stand. */
const rulesFolded: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', ay: 'start', color: 'text-muted' },
  children: [
    {
      type: 'we-icon',
      props: { name: { $: `${NOT_ENFORCED} ? 'lock-simple' : 'scales'` }, size: 'xs', mt: '3px', color: 'text-faint' },
    },
    words(
      [
        {
          $: `(${NOT_ENFORCED} ? 'Rules can be set up now and start to apply once your node enforces them. ' : '') + 'The space uses '`,
        },
        {
          type: 'we-text',
          props: { inline: true, fontWeight: 'semibold', color: 'text' },
          children: [{ $: PRESET_NAME }],
        },
        '.',
      ],
      { fontSize: '0.78125rem', lineHeight: '1.5', color: 'text-muted', flex: '1' },
    ),
  ],
};

export const spaceRulesArea: SchemaNode = {
  type: 'Column',
  props: { width: '100%' },
  $localState: { rulesShown: { type: 'boolean', initial: false }, builderOpen: { type: 'boolean', initial: false } },
  children: [
    panelCard({
      title: 'Rules',
      sub: 'Who may do what here.',
      tag: notEnforcedTag,
      action: foldButton('rulesShown'),
      // Folded while not enforced, on a hatched ground: set up ahead, not working yet.
      props: { bgImage: hatched },
      children: [
        {
          type: '$if',
          props: { condition: { $: opened('rulesShown') }, then: rulesBody, else: rulesFolded },
        },
      ],
    }),
  ],
};

// ── App slots ──────────────────────────────────────────────────────────────────────────────────

/** Whether the viewer may say which roles fill an app's slots. */
const MAY_REWIRE = "can({ action: 'Wiring.edit' })";

/** What can fill the slot a row draws: the space's roles for a role slot, its kinds of involvement for a part slot. */
const SLOT_FILLERS = `distinct([{ value: '', label: 'Nobody yet' }], slot.kind == 'role' ? ${ROLES}.map(r, { value: r.slug, label: ${roleName('r')} }) : local.involvementTypes.map(k, { value: k.slug, label: k.name ? k.name : k.slug }))`;

/** What fills a slot, in words, for whoever may not change it. */
const SLOT_FILLED = `slot.to ? (slot.kind == 'role' ? (find(local.roles, { slug: slot.to }).name ? find(local.roles, { slug: slot.to }).name : slot.to) : slot.to) : 'Nobody yet — its steps wait'`;

/** The app a slot row is in, by name. */
const APP_NAME =
  'find(weApp.bundles.installed, { id: wiring.bundle }) ? find(weApp.bundles.installed, { id: wiring.bundle }).name : wiring.bundle';

/** One slot of an app: what it is for, the app it is in, and what fills it. */
const slotRow: SchemaNode = cardRow(
  [
    {
      type: 'Column',
      props: { gap: 'lines', flex: '1', minWidth: '0' },
      children: [
        words([{ $: 'slot.hint ? slot.hint : slot.slot' }], { fontSize: '200', fontWeight: 'medium' }),
        words([{ $: `${APP_NAME} + ' · ' + slot.slot` }], { fontSize: '100', color: 'text-muted' }),
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: MAY_REWIRE },
        then: {
          type: 'we-select',
          props: {
            size: 'sm',
            fit: true,
            value: { $: "slot.to ? slot.to : ''" },
            options: { $: SLOT_FILLERS },
            onChange: {
              $invoke: 'weApp.policy.rewire',
              args: [{ $: 'wiring.bundle' }, { $: 'slot.slot' }, { $: 'event.detail' }],
            },
          },
        },
        else: words([{ $: SLOT_FILLED }], { fontSize: '100', color: { $: "slot.to ? 'text-muted' : 'warning-text'" } }),
      },
    },
  ],
  { px: '0' },
);

const slotsSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'count(spaceSettings.wirings)' },
    then: {
      type: 'Column',
      props: { width: '100%' },
      $localState: { slotsOpen: { type: 'boolean', initial: false } },
      children: [
        foldCard('slotsOpen', 'App slots', [
          words(
            [
              'The apps here count people through slots of their own, each filled by one of this space’s roles — or, for a part in a record, a kind of involvement. A step counting a slot nobody fills waits until somebody does.',
            ],
            { fontSize: '100', color: 'text-muted', lineHeight: '1.45' },
          ),
          {
            type: '$each',
            props: { items: { $: 'spaceSettings.wirings' }, as: 'wiring' },
            children: [{ type: '$each', props: { items: { $: 'wiring.slots' }, as: 'slot' }, children: [slotRow] }],
          },
        ]),
      ],
    },
  },
};

export const spacePeopleArea: SchemaNode = {
  type: '$if',
  props: {
    // The row being configured is the dataset currently open — see the docblock.
    condition: { $: 'space.id == weApp.spaces.currentDataset.id' },
    then: {
      type: 'Column',
      props: { gap: 'peers', width: '100%' },
      $localState: {
        createRoleOpen: { type: 'boolean', initial: false },
        memberQuery: { type: 'string', initial: '' },
        // Open, as the roles always were, wherever they are enforced; folded while they are not.
        rolesShown: { type: 'boolean', initial: true },
      },
      // The space's roles and grants, for every section here — curated sets, read whole.
      $queries: {
        roles: { entity: 'Role' },
        roleGrants: { entity: 'RoleGrant' },
        roleRevocations: { entity: 'RoleRevocation' },
        involvementTypes: { entity: 'InvolvementType' },
      },
      children: [membersCard, spaceAdmissionCard, rolesCard, spaceRulesArea, slotsSection],
    },
    else: openSpaceFirst,
  },
};
