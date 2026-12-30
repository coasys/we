import type { SchemaNode } from '@we/schema-shared';
import { confirmModal, field, formModal, MEMBERS, sectionCard } from '@we/template-kit';

/**
 * Who is in this space, and the standings they hold across it — its admins, its moderators, whatever
 * else this community names.
 *
 * A role is a part in the space itself, where an involvement is a part in one record. They sit on a
 * tab of their own rather than under Vocabulary because the question here is about people — who looks
 * after this space — and a community deciding that is not reasoning about its words.
 *
 * ## Why it needs the space open
 *
 * Vocabulary's reason: roles and grants are read from the space's own dataset, so a row in the spaces
 * list that is not the open space cannot answer. It says so and offers to open it.
 *
 * ## Granting is one menu per member
 *
 * A toggle per role, ticked for the roles the member holds. The menu reports a toggle before its tick
 * changes, so a ticked entry is a role to take away and an unticked one a role to give. The one refusal
 * — the last admin cannot lose `admin` — is the store's, and says so in a toast rather than leaving the
 * tick where it was without a word.
 *
 * ## The rules sit with the roles
 *
 * The space's policy names roles — moderators delete anything, admins change the settings — so it is
 * read beside them: the two presets as cards, and each permission as a sentence, grouped by who it is
 * about (`policy.ruleGroups`). The admins' own rules, and those for looking after the space, fold to a
 * line: most people never need them, and they are most of the list. Switching preset is offered to
 * whoever the policy lets change it (`can()`), and the store judges the switch again.
 *
 * A rule is changed one at a time. Taking one out asks first, and says what that opens up
 * (`rule.ifRemoved`): a rule naming one thing stands in front of a general one, so the answer is
 * rarely "nothing". A sentence to fill in sets who alone may make, change or delete a kind of record —
 * or anything — and shows the rule it would set and the one it would replace before it is set. "Who
 * alone" because permissions on one action add up: making deletes admin-only has to take the members'
 * permission away, not sit beside it.
 *
 * While the node does not enforce rules, all of this waits behind a note saying so, greyed, for
 * whoever wants to set them up ahead.
 *
 * ## An app's slots are wired here too
 *
 * An installed app's workflows count people through slots it names — "reviewer", "the people reviewing
 * a piece" — which the space fills with its own roles and kinds of involvement. Setting a space up fills
 * a slot with the role of its own name where there is one, and leaves the rest unwired; this is where
 * whoever may change the wiring (`Wiring.edit`) fills or changes them. Shown only while an app here has
 * any.
 */

/** Whether the viewer may change the rules: what offers each control below. */
const MAY_CHANGE_RULES = "can({ action: 'Policy.edit' })";

const openSpaceFirst: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', p: '400', bg: 'surface', r: 'item', border: '1px solid border' },
  children: [
    {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: ['People'] },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-faint' },
          children: ['Who holds which role is read from the space itself, so this one has to be open to see it.'],
        },
      ],
    },
    {
      type: 'we-button',
      props: {
        variant: 'soft',
        size: 'sm',
        alignSelf: 'start',
        onClick: { $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.id' }] },
      },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: ['Open this space'] },
        { type: 'we-icon', props: { name: 'arrow-right' } },
      ],
    },
  ],
};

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

/*
  The space's roles and who holds them, read as its `Role`, `RoleGrant` and `RoleRevocation` records —
  bound by the section below. A grant is held until a revocation names it (see `RoleRevocation`);
  `admin` leads, and the rest follow as the community wrote them.
*/
const ROLES = "distinct(filter(local.roles, { slug: 'admin' }), local.roles)";
const HELD = 'local.roleGrants.filter(g, !local.roleRevocations.exists(r, r.grant == g.id))';
/** Who holds the role a row draws, each once. */
const HOLDERS = `distinct(${HELD}.filter(g, g.role == role.slug).map(g, g.agent))`;
/** The slugs a member holds. */
const MEMBER_HOLDS = `distinct(${HELD}.filter(g, g.agent == member.did).map(g, g.role))`;
/** A role's name, or its slug where it has none. */
const roleName = (role: string) => `(${role}.name ? ${role}.name : ${role}.slug)`;

/** One role: its name, what it means, and how many hold it. */
const roleRow: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', ay: 'center', width: '100%', py: 'bar', borderBottom: '1px solid border' },
  children: [
    { type: 'we-icon', props: { name: { $: "role.slug == 'admin' ? 'crown' : 'shield'" }, color: 'text-muted' } },
    {
      type: 'Column',
      props: { gap: 'tight', flex: '1' },
      children: [
        { type: 'we-text', props: { fontWeight: '600' }, children: [{ $: roleName('role') }] },
        {
          type: '$if',
          props: {
            condition: { $: 'role.description' },
            then: {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-muted' },
              children: [{ $: 'role.description' }],
            },
          },
        },
      ],
    },
    {
      type: 'we-text',
      props: { variant: 'footnote', color: 'text-faint' },
      children: [{ $: `\`\${count(${HOLDERS})} \${plural(count(${HOLDERS}), 'person', 'people')}\`` }],
    },
  ],
};

const rolesSection: SchemaNode = sectionCard({
  title: 'Roles',
  description:
    'The standings people hold across this space. An admin changes the space itself — its settings, its vocabulary, and who holds which role.',
  aside: {
    type: '$if',
    props: {
      condition: { $: 'space.canAdminister' },
      then: {
        type: 'we-button',
        props: { variant: 'soft', size: 'sm', onClick: { $setLocal: 'createRoleOpen', value: true } },
        children: [
          { type: 'we-icon', props: { name: 'plus' } },
          { type: 'we-text', children: ['Add role'] },
        ],
      },
    },
  },
  children: [
    { type: '$each', props: { items: { $: ROLES }, as: 'role' }, children: [roleRow] },
    // Carries its own `$if` — see `formModal`.
    createRoleModal,
  ],
});

/** Who a rule can be about, in the builder: everyone, whoever made it, or one of the space's roles. */
const WHO_OPTIONS =
  "distinct([{ value: 'member', label: 'members' }, { value: 'author', label: 'whoever made it' }, { value: 'anyone', label: 'anyone' }], local.roles.map(r, { value: r.slug, label: r.name }))";
/** What a rule can be about, in the builder: anything, or one kind of record. */
const WHAT_OPTIONS =
  "distinct([{ value: '*', label: 'anything' }], recordTypes.creatable.map(k, { value: k.value, label: k.label }))";
const VERB_OPTIONS = [
  { value: 'create', label: 'make' },
  { value: 'edit', label: 'change' },
  { value: 'delete', label: 'delete' },
];

/**
 * One preset as a card: what it lets people do, chosen or offered. Two side by side where the panel
 * is wide enough, so the choice reads as one between them.
 */
const presetCard = (preset: 'community' | 'open', name: string, icon: string, description: string): SchemaNode => {
  const chosen = `spaceSettings.policy.preset == '${preset}'`;
  return {
    type: 'Column',
    props: {
      gap: 'related',
      p: '400',
      /* pinned: Coasys's themes round surfaces and controls far more; this corner predates them */ r: '400',
      minWidth: '0',
      border: { $: `${chosen} ? '1px solid accent' : '1px solid border'` },
      bg: { $: `${chosen} ? 'accent-soft' : 'surface'` },
    },
    children: [
      {
        type: 'Row',
        props: { gap: 'related', ay: 'center' },
        children: [
          { type: 'we-icon', props: { name: icon, color: { $: `${chosen} ? 'accent' : 'text-muted'` } } },
          { type: 'we-text', props: { fontWeight: '600', flex: '1' }, children: [name] },
          {
            type: '$if',
            props: {
              condition: { $: chosen },
              then: { type: 'we-badge', props: { tone: 'accent', size: 'sm' }, children: ['In use'] },
            },
          },
        ],
      },
      { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: [description] },
      {
        type: '$if',
        props: {
          condition: { $: `!(${chosen}) && ${MAY_CHANGE_RULES}` },
          then: {
            type: 'we-button',
            props: {
              variant: 'soft',
              size: 'sm',
              alignSelf: 'start',
              onClick: { $invoke: 'weApp.policy.setPolicyPreset', args: [preset] },
            },
            children: [{ type: 'we-text', children: ['Use these'] }],
          },
        },
      },
    ],
  };
};

/**
 * One rule, in words. Whoever may change the rules can take it out, after a question that says what
 * taking it out opens up (`rule.ifRemoved`): a rule naming one thing stands in front of a general
 * one, so removing it is rarely the same as allowing nothing.
 */
const ruleRow: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', ay: 'center', width: '100%' },
  $localState: { removeOpen: { type: 'boolean', initial: false }, removing: { type: 'boolean', initial: false } },
  children: [
    { type: 'we-text', props: { variant: 'footnote', flex: '1' }, children: [{ $: 'rule.says' }] },
    {
      type: '$if',
      props: {
        condition: { $: MAY_CHANGE_RULES },
        then: {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'sm',
            title: 'Take this rule out',
            'aria-label': 'Take this rule out',
            onClick: { $setLocal: 'removeOpen', value: true },
          },
          children: [{ type: 'we-icon', props: { name: 'x' } }],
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

/** A group that folds to one line: the admins' own rules, and those for looking after the space. */
const FOLDED = "group.key == 'governance' || group.key == 'role:admin'";

/** One group of rules under who they are about. The admins' fold to a line until opened. */
const ruleGroup: SchemaNode = {
  type: 'Column',
  props: { gap: 'tight', pt: 'bar', borderTop: '1px solid border' },
  $localState: { groupOpen: { type: 'boolean', initial: false } },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: FOLDED },
        then: {
          type: 'Row',
          props: {
            role: 'button',
            tabindex: 0,
            'aria-expanded': { $: 'local.groupOpen' },
            gap: 'related',
            ay: 'center',
            cursor: 'pointer',
            onClick: { $setLocal: 'groupOpen', value: { $: '!local.groupOpen' } },
          },
          children: [
            { type: 'we-icon', props: { name: { $: "local.groupOpen ? 'caret-down' : 'caret-right'" }, size: 'sm' } },
            { type: 'we-text', props: { variant: 'label', flex: '1' }, children: [{ $: 'group.label' }] },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-faint' },
              children: [
                {
                  $: "group.key == 'governance' ? 'Admins change these rules and the roles, and set the space up for apps' : count(group.rules) + (count(group.rules) == 1 ? ' rule' : ' rules')",
                },
              ],
            },
          ],
        },
        else: { type: 'we-text', props: { variant: 'label' }, children: [{ $: 'group.label' }] },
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
};

/** The rule the builder would set, as a sentence. */
const BUILT = `'Only ' + find(${WHO_OPTIONS}, { value: local.ruleWho }).label + ' will be able to ' + find(${JSON.stringify(VERB_OPTIONS).replace(/"/g, "'")}, { value: local.ruleVerb }).label + ' ' + find(${WHAT_OPTIONS}, { value: local.ruleWhat }).label + '.'`;
/** The rule it replaces, when one names the same thing. */
const REPLACED = "find(spaceSettings.policy.rules, { action: local.ruleWhat + '.' + local.ruleVerb })";

/**
 * A rule as a sentence to fill in — "Only [members] may [delete] [tasks]" — with what it would say
 * and what it would replace beneath, before anything is set.
 */
const ruleSetter: SchemaNode = {
  type: 'Column',
  props: { gap: 'related', pt: 'bar', borderTop: '1px solid border' },
  $localState: {
    ruleWho: { type: 'string', initial: 'member' },
    ruleVerb: { type: 'string', initial: 'delete' },
    ruleWhat: { type: 'string', initial: '*' },
  },
  children: [
    { type: 'we-text', props: { variant: 'label' }, children: ['Add or change a rule'] },
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center', wrap: true },
      children: [
        { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: ['Only'] },
        {
          type: 'we-select',
          props: {
            size: 'sm',
            value: { $: 'local.ruleWho' },
            // `distinct` joins the two lists: the grammar has no operator for it.
            options: { $: WHO_OPTIONS },
            onChange: { $setLocal: 'ruleWho', value: { $: 'event.detail' } },
          },
        },
        { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: ['may'] },
        {
          type: 'we-select',
          props: {
            size: 'sm',
            value: { $: 'local.ruleVerb' },
            options: VERB_OPTIONS,
            onChange: { $setLocal: 'ruleVerb', value: { $: 'event.detail' } },
          },
        },
        {
          type: 'we-select',
          props: {
            size: 'sm',
            value: { $: 'local.ruleWhat' },
            options: { $: WHAT_OPTIONS },
            onChange: { $setLocal: 'ruleWhat', value: { $: 'event.detail' } },
          },
        },
      ],
    },
    {
      type: 'Column',
      props: { gap: 'tight', p: '300', r: 'item', bg: 'surface-sunken' },
      children: [
        { type: 'we-text', props: { variant: 'footnote' }, children: [{ $: BUILT }] },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-muted' },
          children: [
            {
              $: `${REPLACED} ? 'It replaces: ' + ${REPLACED}.says : 'It goes in front of the general rule for this, which stays for everything else.'`,
            },
          ],
        },
      ],
    },
    {
      type: 'we-button',
      props: {
        variant: 'soft',
        size: 'sm',
        alignSelf: 'start',
        onClick: {
          $invoke: 'weApp.policy.setPolicyRule',
          args: [{ $: '{ what: local.ruleWhat, verb: local.ruleVerb, who: local.ruleWho }' }],
        },
      },
      children: [{ type: 'we-text', children: ['Set this rule'] }],
    },
  ],
};

/** Whether anybody is held to the rules: false while the node does not enforce them. */
const NOT_ENFORCED = 'spaceSettings.policy.enforced == false';

/** The presets, the rules by who they are about, and the builder. */
const rulesBody: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', opacity: { $: `${NOT_ENFORCED} ? '600' : '1'` } },
  children: [
    {
      type: 'Grid',
      props: { columns: { $: 'surface.width >= 560 ? 2 : 1' }, gap: 'peers' },
      children: [
        presetCard(
          'community',
          'Community',
          'users-three',
          'Members make things and look after their own. Moderators delete anything; admins look after the space and its rules.',
        ),
        presetCard(
          'open',
          'Open',
          'door-open',
          'Everybody who has joined may do anything. Admins still decide the rules and the roles.',
        ),
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: 'spaceSettings.policy.loaded && !spaceSettings.policy.preset' },
        then: {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-muted' },
          children: ['This space has rules of its own, set out below.'],
        },
      },
    },
    { type: '$each', props: { items: { $: 'spaceSettings.policy.ruleGroups' }, as: 'group' }, children: [ruleGroup] },
    { type: '$if', props: { condition: { $: MAY_CHANGE_RULES }, then: ruleSetter } },
  ],
};

/**
 * Said first, and in place of the rules, where nobody is held to them: they can be written and read,
 * and refuse nothing yet. The rules are a press away, greyed, for whoever wants to set them up ahead.
 */
const rulesWhileNotEnforced: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers' },
  $localState: { rulesShown: { type: 'boolean', initial: false } },
  children: [
    {
      type: 'Row',
      props: { gap: 'related', ay: 'start', p: '300', r: 'item', bg: 'surface-sunken' },
      children: [
        { type: 'we-icon', props: { name: 'info', color: 'text-muted' } },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-muted', flex: '1' },
          children: [
            'Not enforced yet: everyone in this space can do anything for now. Rules start applying when your node enforces them.',
          ],
        },
      ],
    },
    {
      type: 'we-button',
      props: {
        variant: 'ghost',
        size: 'sm',
        alignSelf: 'start',
        'aria-expanded': { $: 'local.rulesShown' },
        onClick: { $setLocal: 'rulesShown', value: { $: '!local.rulesShown' } },
      },
      children: [
        { type: 'we-icon', props: { name: { $: "local.rulesShown ? 'caret-down' : 'caret-right'" } } },
        { type: 'we-text', children: [{ $: "local.rulesShown ? 'Hide the rules' : 'Set them up ahead'" }] },
      ],
    },
    { type: '$if', props: { condition: { $: 'local.rulesShown' }, then: rulesBody } },
  ],
};

export const spaceRulesSection: SchemaNode = sectionCard({
  title: 'Rules',
  description:
    'What people may do here. Every change anybody makes in this space is checked against them, and one they do not allow is refused with the reason.',
  children: [{ type: '$if', props: { condition: { $: NOT_ENFORCED }, then: rulesWhileNotEnforced, else: rulesBody } }],
});

/** Whether the viewer may say which roles fill an app's slots. */
const MAY_REWIRE = "can({ action: 'Wiring.edit' })";

/** What can fill the slot a row draws: the space's roles for a role slot, its kinds of involvement for a part slot. */
const SLOT_FILLERS = `distinct([{ value: '', label: 'Nobody yet' }], slot.kind == 'role' ? ${ROLES}.map(r, { value: r.slug, label: ${roleName('r')} }) : local.involvementTypes.map(k, { value: k.slug, label: k.name ? k.name : k.slug }))`;

/** What fills a slot, in words, for whoever may not change it. */
const SLOT_FILLED = `slot.to ? (slot.kind == 'role' ? (find(local.roles, { slug: slot.to }).name ? find(local.roles, { slug: slot.to }).name : slot.to) : slot.to) : 'Nobody yet — its steps wait'`;

/** One slot of an app: what it is for, and what fills it. */
const slotRow: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', ay: 'center', width: '100%', py: 'item', borderBottom: '1px solid border' },
  children: [
    {
      type: 'we-icon',
      props: {
        name: { $: "slot.kind == 'role' ? 'shield' : 'user-plus'" },
        color: { $: "slot.to ? 'text-muted' : 'warning-text'" },
      },
    },
    {
      type: 'Column',
      props: { gap: 'tight', flex: '1' },
      children: [
        { type: 'we-text', props: { fontWeight: '600' }, children: [{ $: 'slot.slot' }] },
        { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: [{ $: 'slot.hint' }] },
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
            value: { $: "slot.to ? slot.to : ''" },
            options: { $: SLOT_FILLERS },
            onChange: {
              $invoke: 'weApp.policy.rewire',
              args: [{ $: 'wiring.bundle' }, { $: 'slot.slot' }, { $: 'event.detail' }],
            },
          },
        },
        else: {
          type: 'we-text',
          props: { variant: 'footnote', color: { $: "slot.to ? 'text-muted' : 'warning-text'" } },
          children: [{ $: SLOT_FILLED }],
        },
      },
    },
  ],
};

/** One app's slots, under its name. */
const appSlots: SchemaNode = {
  type: 'Column',
  props: { gap: 'tight', width: '100%' },
  children: [
    {
      type: 'we-text',
      props: { variant: 'label', color: 'text-muted' },
      children: [
        {
          $: 'find(weApp.bundles.installed, { id: wiring.bundle }) ? find(weApp.bundles.installed, { id: wiring.bundle }).name : wiring.bundle',
        },
      ],
    },
    { type: '$each', props: { items: { $: 'wiring.slots' }, as: 'slot' }, children: [slotRow] },
  ],
};

const slotsSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'count(spaceSettings.wirings)' },
    then: sectionCard({
      title: 'App slots',
      description:
        'The apps here count people through slots of their own. Each is filled by one of this space’s roles — or, for a part in a record, a kind of involvement. A step counting a slot nobody fills waits until somebody does.',
      children: [
        {
          type: 'Column',
          props: { gap: 'peers' },
          children: [
            { type: '$each', props: { items: { $: 'spaceSettings.wirings' }, as: 'wiring' }, children: [appSlots] },
          ],
        },
      ],
    }),
  },
};

/** The roles a member holds, by name, as badges. */
const memberBadges: SchemaNode = {
  type: '$each',
  props: { items: { $: MEMBER_HOLDS }, as: 'held' },
  children: [
    {
      type: 'we-badge',
      props: { size: 'sm' },
      children: [{ $: 'find(local.roles, { slug: held }).name ? find(local.roles, { slug: held }).name : held' }],
    },
  ],
};

/** An admin's way to change what a member holds: every role, ticked for those they hold. */
const memberRoleMenu: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'space.canAdminister && count(local.roles)' },
    then: {
      type: 'DropdownMenu',
      props: {
        triggerIcon: 'shield',
        triggerVariant: 'ghost',
        triggerTitle: 'Roles',
        size: 'sm',
        itemSize: 'sm',
        placement: 'bottom-end',
        items: {
          $: `${ROLES}.map(r, { type: 'toggle', id: r.slug, label: ${roleName('r')}, checked: r.slug in ${MEMBER_HOLDS} })`,
        },
        onSelect: {
          $if: {
            condition: { $: 'arg.checked' },
            then: { $invoke: 'weApp.policy.revokeRole', args: [{ $: 'arg.id' }, { $: 'member.did' }] },
            else: { $invoke: 'weApp.policy.grantRole', args: [{ $: 'arg.id' }, { $: 'member.did' }] },
          },
        },
      },
    },
  },
};

const memberRow: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', ay: 'center', width: '100%', py: 'item', borderBottom: '1px solid border' },
  children: [
    { type: 'we-avatar', props: { image: { $: 'member.avatar' }, hash: { $: 'member.did' }, size: 'sm' } },
    {
      type: 'we-text',
      props: { flex: '1', truncate: true },
      children: [{ $: "member.did in identity.ownDids ? member.name + ' (you)' : member.name" }],
    },
    { type: 'Row', props: { gap: 'tight', wrap: true, ay: 'center' }, children: [memberBadges] },
    memberRoleMenu,
  ],
};

const membersSection: SchemaNode = sectionCard({
  title: 'Members',
  description: 'Everyone in this space, and the roles each of them holds here.',
  children: [{ type: '$each', props: { items: { $: MEMBERS }, as: 'member' }, children: [memberRow] }],
});

/** The space's people and what each may do, with `last` after them: the rules, or nothing. */
const peopleWith = (last: SchemaNode[]): SchemaNode => ({
  type: '$if',
  props: {
    // The row being configured is the dataset currently open — see the docblock.
    condition: { $: 'space.id == weApp.spaces.currentDataset.id' },
    then: {
      type: 'Column',
      props: { gap: 'group' },
      $localState: { createRoleOpen: { type: 'boolean', initial: false } },
      // The space's roles and grants, for every section here — curated sets, read whole.
      $queries: {
        roles: { entity: 'Role' },
        roleGrants: { entity: 'RoleGrant' },
        roleRevocations: { entity: 'RoleRevocation' },
        involvementTypes: { entity: 'InvolvementType' },
      },
      children: [membersSection, rolesSection, slotsSection, ...last],
    },
    else: openSpaceFirst,
  },
});

export const spacePeopleSection: SchemaNode = peopleWith([spaceRulesSection]);

/** The same without the rules, for an app that gives the rules a section of their own. */
export const spaceMembersSection: SchemaNode = peopleWith([]);
