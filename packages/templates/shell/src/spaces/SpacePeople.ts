import type { SchemaNode } from '@we/schema-shared';
import { field, formModal, MEMBERS, sectionCard } from '@we/template-kit';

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
 * read beside them: which preset the space is on, and each permission as a sentence. Switching preset
 * is offered to whoever the policy lets change it (`can()`), and the store judges the switch again.
 *
 * A rule is changed one at a time: each sentence can be taken out, and a row below sets who alone may
 * make, change or delete a kind of record — or anything. "Who alone" because permissions on one action
 * add up: making deletes admin-only has to take the members' permission away, not sit beside it.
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
  props: { gap: '300', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
  children: [
    {
      type: 'Column',
      props: { gap: '100' },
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
  props: { gap: '300', ay: 'center', width: '100%', py: '300', borderBottom: '1px solid border' },
  children: [
    { type: 'we-icon', props: { name: { $: "role.slug == 'admin' ? 'crown' : 'shield'" }, color: 'text-muted' } },
    {
      type: 'Column',
      props: { gap: '100', flex: '1' },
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

/** One preset the space can be on: chosen, or offered to whoever may change the rules. */
const presetOption = (preset: 'community' | 'open', name: string, description: string): SchemaNode => ({
  type: 'Row',
  props: { gap: '300', ay: 'start', width: '100%', py: '200' },
  children: [
    {
      type: 'we-icon',
      props: {
        name: { $: `spaceSettings.policy.preset == '${preset}' ? 'check-circle' : 'circle'` },
        color: { $: `spaceSettings.policy.preset == '${preset}' ? 'accent' : 'text-faint'` },
      },
    },
    {
      type: 'Column',
      props: { gap: '100', flex: '1' },
      children: [
        { type: 'we-text', props: { fontWeight: '600' }, children: [name] },
        { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: [description] },
      ],
    },
    {
      type: '$if',
      props: {
        condition: {
          $: `spaceSettings.policy.preset != '${preset}' && can({ action: 'Policy.edit' })`,
        },
        then: {
          type: 'we-button',
          props: {
            variant: 'soft',
            size: 'sm',
            onClick: { $invoke: 'weApp.policy.setPolicyPreset', args: [preset] },
          },
          children: [{ type: 'we-text', children: ['Use these'] }],
        },
      },
    },
  ],
});

/** One permission, in words, and a way to take it out for whoever may change the rules. */
const ruleRow: SchemaNode = {
  type: 'Row',
  props: { gap: '200', ay: 'center', width: '100%' },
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
            onClick: { $invoke: 'weApp.policy.removePolicyRule', args: [{ $: 'rule.index' }] },
          },
          children: [{ type: 'we-icon', props: { name: 'x' } }],
        },
      },
    },
  ],
};

/** Who alone may make, change or delete what: three choices and a button. */
const ruleSetter: SchemaNode = {
  type: 'Row',
  props: { gap: '200', ay: 'center', wrap: true, pt: '300' },
  $localState: {
    ruleWho: { type: 'string', initial: 'member' },
    ruleVerb: { type: 'string', initial: 'delete' },
    ruleWhat: { type: 'string', initial: '*' },
  },
  children: [
    { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: ['Only'] },
    {
      type: 'we-select',
      props: {
        size: 'sm',
        value: { $: 'local.ruleWho' },
        options: {
          // `distinct` joins the two lists: the grammar has no operator for it.
          $: "distinct([{ value: 'member', label: 'members' }, { value: 'author', label: 'whoever made it' }, { value: 'anyone', label: 'anyone' }], local.roles.map(r, { value: r.slug, label: r.name }))",
        },
        onChange: { $setLocal: 'ruleWho', value: { $: 'event.detail' } },
      },
    },
    { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: ['may'] },
    {
      type: 'we-select',
      props: {
        size: 'sm',
        value: { $: 'local.ruleVerb' },
        options: [
          { value: 'create', label: 'make' },
          { value: 'edit', label: 'change' },
          { value: 'delete', label: 'delete' },
        ],
        onChange: { $setLocal: 'ruleVerb', value: { $: 'event.detail' } },
      },
    },
    {
      type: 'we-select',
      props: {
        size: 'sm',
        value: { $: 'local.ruleWhat' },
        options: {
          $: "distinct([{ value: '*', label: 'anything' }], recordTypes.creatable.map(k, { value: k.value, label: k.label }))",
        },
        onChange: { $setLocal: 'ruleWhat', value: { $: 'event.detail' } },
      },
    },
    {
      type: 'we-button',
      props: {
        variant: 'soft',
        size: 'sm',
        onClick: {
          $invoke: 'weApp.policy.setPolicyRule',
          args: [{ $: '{ what: local.ruleWhat, verb: local.ruleVerb, who: local.ruleWho }' }],
        },
      },
      children: [{ type: 'we-text', children: ['Set'] }],
    },
  ],
};

/** Said first where nobody is held to the rules: they can be written and read, and refuse nothing yet. */
const notEnforced: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'spaceSettings.policy.enforced == false' },
    then: {
      type: 'we-text',
      props: { variant: 'footnote', color: 'warning-text' },
      children: ['Not enforced yet. Everybody in this space can do anything, whatever these rules and the roles say.'],
    },
  },
};

const policySection: SchemaNode = sectionCard({
  title: 'Rules',
  description:
    'What people may do here. Every change anybody makes in this space is checked against them, and one they do not allow is refused with the reason.',
  children: [
    notEnforced,
    presetOption(
      'community',
      'Community',
      'Members make things and look after their own. Moderators delete anything; admins look after the space and its rules.',
    ),
    presetOption(
      'open',
      'Open',
      'Everybody who has joined may do anything. Admins still decide the rules and the roles.',
    ),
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
    {
      type: 'Column',
      props: { gap: '100', pt: '300', borderTop: '1px solid border' },
      children: [
        {
          type: '$each',
          props: { items: { $: 'spaceSettings.policy.rules' }, as: 'rule' },
          children: [ruleRow],
        },
      ],
    },
    {
      type: '$if',
      props: { condition: { $: MAY_CHANGE_RULES }, then: ruleSetter },
    },
  ],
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
  props: { gap: '300', ay: 'center', width: '100%', py: '200', borderBottom: '1px solid border' },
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
      props: { gap: '100', flex: '1' },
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
  props: { gap: '100', width: '100%' },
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
          props: { gap: '300' },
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
  props: { gap: '300', ay: 'center', width: '100%', py: '200', borderBottom: '1px solid border' },
  children: [
    { type: 'we-avatar', props: { image: { $: 'member.avatar' }, hash: { $: 'member.did' }, size: 'sm' } },
    {
      type: 'we-text',
      props: { flex: '1', truncate: true },
      children: [{ $: "member.did in identity.ownDids ? member.name + ' (you)' : member.name" }],
    },
    { type: 'Row', props: { gap: '100', wrap: true, ay: 'center' }, children: [memberBadges] },
    memberRoleMenu,
  ],
};

const membersSection: SchemaNode = sectionCard({
  title: 'Members',
  description: 'Everyone in this space, and the roles each of them holds here.',
  children: [{ type: '$each', props: { items: { $: MEMBERS }, as: 'member' }, children: [memberRow] }],
});

export const spacePeopleSection: SchemaNode = {
  type: '$if',
  props: {
    // The row being configured is the dataset currently open — see the docblock.
    condition: { $: 'space.id == weApp.spaces.currentDataset.id' },
    then: {
      type: 'Column',
      props: { gap: '400' },
      $localState: { createRoleOpen: { type: 'boolean', initial: false } },
      // The space's roles and grants, for every section here — curated sets, read whole.
      $queries: {
        roles: { entity: 'Role' },
        roleGrants: { entity: 'RoleGrant' },
        roleRevocations: { entity: 'RoleRevocation' },
        involvementTypes: { entity: 'InvolvementType' },
      },
      children: [membersSection, rolesSection, slotsSection, policySection],
    },
    else: openSpaceFirst,
  },
};
