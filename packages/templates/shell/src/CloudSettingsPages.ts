/**
 * Settings → Devices and This device: a host as a place the person's identity lives.
 *
 * Two roles, from `hostStore`. As a **tenant** the person sees what they use on a host (Coasys cloud,
 * or one they name), can save everything to a file, load such a file, or leave it keeping their data or
 * deleting it. A host that holds them (`weApp.host.held`) allows reading, exporting, usage and leaving
 * only, so those are the buttons left. As the **operator** of the host this computer runs, they choose
 * who may join, send invites and see who is on it.
 *
 * Every word on a row comes worded from the store, which also decides what the host can do; the screens
 * only arrange it.
 */
import type { SchemaNode } from '@we/schema-shared';
import { comingSoon, confirmModal } from '@we/template-kit';

type Content = NonNullable<SchemaNode['children']>[number];

const row = (label: string, value: Content): SchemaNode => ({
  type: 'Row',
  props: { gap: 'peers', ax: 'between', wrap: true },
  children: [
    { type: 'we-text', props: { color: 'text-muted' }, children: [label] },
    { type: 'we-text', children: [value] },
  ],
});

const footnote = (text: string): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'footnote', color: 'text-muted' },
  children: [text],
});

/** What a call to the host or to this computer said went wrong, once. */
const problem = (expression: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `${expression} != ''` },
    then: { type: 'we-text', props: { color: 'danger-text' }, children: [{ $: expression }] },
  },
});

const notice = (expression: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `${expression} != ''` },
    then: { type: 'we-text', props: { color: 'text-muted' }, children: [{ $: expression }] },
  },
});

// ─── As a tenant ────────────────────────────────────────────────────────────────

const usageRows: SchemaNode = {
  type: 'Column',
  props: { gap: 'related' },
  children: [
    row('Host', { $: "weApp.host.usage.host + ' (' + weApp.host.usage.address + ')'" }),
    row('Cost', { $: 'weApp.host.usage.spend' }),
    row('Storage', { $: 'weApp.host.usage.storage' }),
    row('AI', { $: 'weApp.host.usage.aiRuns' }),
    row('Private spaces', { $: 'weApp.host.usage.privateSpaces' }),
    {
      type: '$if',
      props: {
        // "No spaces" only after a read that worked: not while one runs, not beside its error.
        condition: { $: "weApp.host.usage.spaces.length > 0 || weApp.host.busy || weApp.host.error != ''" },
        then: {
          type: '$each',
          props: { items: { $: 'weApp.host.usage.spaces' }, as: 'space' },
          children: [row('', { $: "space.name + ': ' + space.shared" })],
        },
        else: { type: 'we-text', props: { color: 'text-muted' }, children: ['No spaces on this host yet.'] },
      },
    },
  ],
};

/** The host holds this person: say what still works, and nothing else is offered. */
const heldNotice: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.host.held' },
    then: {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        { type: 'we-text', props: { fontWeight: 'semibold', color: 'warning-text' }, children: ['On hold'] },
        {
          type: 'we-text',
          props: { color: 'text-muted' },
          children: ['You can view, export and leave. Nothing else works until the host lifts the hold.'],
        },
      ],
    },
  },
};

const welcome: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.host.isCoasysCloud' },
    then: {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Welcome to Coasys cloud'] },
        {
          type: 'we-text',
          props: { color: 'text-muted' },
          children: ['This device keeps a copy of your spaces, so they open on all your devices.'],
        },
      ],
    },
  },
};

const leaveModal: SchemaNode = confirmModal({
  open: { $: 'local.leaveOpen' },
  close: { $setLocal: 'leaveOpen', value: false },
  title: { $: "'Leave ' + weApp.host.usage.host + '?'" },
  body: {
    $: "'You leave ' + weApp.host.usage.address + ' with your whole account, on all your devices.'",
  },
  children: [
    {
      type: 'we-checkbox',
      props: {
        checked: { $: 'local.exportFirst' },
        onChange: { $setLocal: 'exportFirst', value: { $: 'event.detail' } },
      },
      children: ['Export my data first'],
    },
    {
      type: '$if',
      props: {
        condition: { $: 'local.exportFirst' },
        then: footnote("The file isn't encrypted. Keep it somewhere safe."),
      },
    },
    {
      type: 'we-checkbox',
      props: {
        checked: { $: 'local.deleteData' },
        onChange: { $setLocal: 'deleteData', value: { $: 'event.detail' } },
      },
      children: ['Delete my data on this host'],
    },
    {
      type: '$if',
      props: {
        condition: { $: 'local.deleteData' },
        then: {
          type: 'we-text',
          props: { color: 'danger-text' },
          children: ['Deleting is final. The host destroys your data and no one can recover it.'],
        },
      },
    },
  ],
  confirmLabel: 'Leave',
  confirm: {
    $invoke: 'weApp.host.leave',
    args: [{ $: '!local.deleteData' }, { $: 'local.exportFirst' }],
  },
  busy: { $: 'weApp.host.busy' },
});

/** What the person uses on a host, and what they can do there. */
export const cloudUsageCard: SchemaNode = comingSoon({
  available: { $: 'weApp.host.canViewHost' },
  icon: 'chart-bar',
  title: 'Cloud usage',
  description: 'See what you use on a host, save your data or leave it.',
  preview: [
    {
      type: 'Row',
      props: { gap: 'related', wrap: true },
      children: ['View usage', 'Export data', 'Leave'].map((label) => ({
        type: 'we-button',
        props: { variant: 'soft', size: 'sm' },
        children: [label],
      })),
    },
  ],
  children: [
    {
      type: 'Column',
      props: { gap: 'peers' },
      $localState: {
        hostAddress: { type: 'string', initial: '' },
        leaveOpen: { type: 'boolean', initial: false },
        exportFirst: { type: 'boolean', initial: true },
        deleteData: { type: 'boolean', initial: false },
      },
      children: [
        {
          type: 'we-input',
          props: {
            label: 'Host address',
            placeholder: 'host.example.com',
            value: { $: 'local.hostAddress' },
            onInput: { $setLocal: 'hostAddress', value: { $: 'event.detail' } },
          },
        },
        {
          type: 'Row',
          props: { gap: 'related', wrap: true },
          children: [
            {
              type: 'we-button',
              props: {
                size: 'sm',
                loading: { $: 'weApp.host.busy' },
                // No Coasys cloud to reach on the beta: an empty address opens nothing.
                disabled: { $: "weApp.host.busy || trim(local.hostAddress) == ''" },
                onClick: { $invoke: 'weApp.host.openHost', args: [{ $: 'local.hostAddress' }] },
              },
              children: ['View usage'],
            },
          ],
        },
        problem('weApp.host.error'),
        notice('weApp.host.notice'),
        {
          type: '$if',
          props: {
            condition: { $: '!!weApp.host.usage' },
            then: {
              type: 'Column',
              props: { gap: 'peers' },
              children: [
                welcome,
                heldNotice,
                usageRows,
                {
                  type: 'Row',
                  props: { gap: 'related', wrap: true },
                  children: [
                    {
                      type: 'we-button',
                      props: {
                        size: 'sm',
                        variant: 'soft',
                        disabled: { $: 'weApp.host.busy' },
                        onClick: { $invoke: 'weApp.host.exportData' },
                      },
                      children: ['Export data'],
                    },
                    {
                      type: '$if',
                      props: {
                        condition: { $: '!weApp.host.held' },
                        then: {
                          type: 'we-button',
                          props: {
                            size: 'sm',
                            variant: 'soft',
                            disabled: { $: 'weApp.host.busy' },
                            onClick: { $invoke: 'weApp.host.importData' },
                          },
                          children: ['Import data'],
                        },
                      },
                    },
                    {
                      type: 'we-button',
                      props: {
                        size: 'sm',
                        variant: 'soft',
                        color: 'danger-text',
                        disabled: { $: 'weApp.host.busy' },
                        onClick: { $setLocal: 'leaveOpen', value: true },
                      },
                      children: ['Leave'],
                    },
                  ],
                },
                leaveModal,
              ],
            },
          },
        },
      ],
    },
  ],
});

// ─── As the operator ────────────────────────────────────────────────────────────

const signupChoice: SchemaNode = {
  type: 'we-select',
  props: {
    value: { $: "weApp.host.policy ? weApp.host.policy.signup : ''" },
    options: { $: 'weApp.host.signupOptions' },
    disabled: { $: 'weApp.host.operatorBusy' },
    onChange: { $invoke: 'weApp.host.setSignup', args: [{ $: 'event.detail' }] },
  },
};

const inviteRow: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', ax: 'between', ay: 'center', wrap: true },
  children: [
    {
      type: 'Column',
      props: { gap: '0' },
      children: [
        { type: 'we-text', children: [{ $: 'invite.note' }] },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-muted' },
          children: [{ $: "invite.status + ' until ' + invite.expires" }],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: 'invite.canRevoke' },
        then: {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: 'soft',
            disabled: { $: 'weApp.host.operatorBusy' },
            onClick: { $invoke: 'weApp.host.revokeInvite', args: [{ $: 'invite.id' }] },
          },
          children: ['Revoke'],
        },
      },
    },
  ],
};

const personRow: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', ax: 'between', ay: 'center', wrap: true },
  children: [
    {
      type: 'Column',
      props: { gap: '0' },
      children: [
        { type: 'we-text', children: [{ $: 'person.label' }] },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-muted' },
          children: [{ $: "person.state + ' since ' + person.since" }],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: 'person.canRemove' },
        then: {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: 'soft',
            color: 'danger-text',
            disabled: { $: 'weApp.host.operatorBusy' },
            onClick: { $invoke: 'weApp.host.removePerson', args: [{ $: 'person.id' }] },
          },
          children: ['Remove'],
        },
      },
    },
  ],
};

/** Who may join the host this computer runs, and the invites sent. Absent where the host takes one person. */
export const signupsCard: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.host.canOperate' },
    then: {
      type: 'Card',
      props: { bg: 'surface', gap: 'peers' },
      $localState: {
        inviteNote: { type: 'string', initial: '' },
        inviteDays: { type: 'string', initial: '7' },
        inviteLinkCopied: { type: 'boolean', initial: false },
      },
      children: [
        { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Sign-ups'] },
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.host.choiceNeeded' },
            then: {
              type: 'we-text',
              props: { color: 'warning-text' },
              children: [{ $: 'weApp.host.choiceNeededText' }],
            },
          },
        },
        {
          type: 'we-form-field',
          props: { label: 'Who can join' },
          children: [signupChoice],
        },
        {
          type: 'we-form-field',
          props: { label: 'Invite note' },
          children: [
            {
              type: 'we-input',
              props: {
                placeholder: 'Who is it for?',
                value: { $: 'local.inviteNote' },
                onInput: { $setLocal: 'inviteNote', value: { $: 'event.detail' } },
              },
            },
          ],
        },
        {
          type: 'we-form-field',
          props: { label: 'Lasts (days)', description: 'From 1 to 30 days.' },
          children: [
            {
              type: 'we-input',
              props: {
                type: 'number',
                min: { $: 'weApp.host.inviteDaysRange.min' },
                max: { $: 'weApp.host.inviteDaysRange.max' },
                value: { $: 'local.inviteDays' },
                onInput: { $setLocal: 'inviteDays', value: { $: 'event.detail' } },
              },
            },
          ],
        },
        {
          type: 'Row',
          children: [
            {
              type: 'we-button',
              props: {
                size: 'sm',
                loading: { $: 'weApp.host.operatorBusy' },
                disabled: { $: 'weApp.host.operatorBusy' },
                onClick: [
                  { $setLocal: 'inviteLinkCopied', value: false },
                  { $invoke: 'weApp.host.createInvite', args: [{ $: 'local.inviteNote' }, { $: 'local.inviteDays' }] },
                ],
              },
              children: ['Create invite'],
            },
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: "weApp.host.newInvite != ''" },
            then: {
              type: 'Column',
              props: { gap: 'tight' },
              children: [
                {
                  type: '$if',
                  props: {
                    condition: { $: "weApp.host.newInviteLink != ''" },
                    then: {
                      type: 'Column',
                      props: { gap: 'tight' },
                      children: [
                        { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Invite link'] },
                        {
                          type: 'we-text',
                          props: { variant: 'code', overflowWrap: 'anywhere' },
                          children: [{ $: 'weApp.host.newInviteLink' }],
                        },
                        {
                          type: 'Row',
                          children: [
                            {
                              type: 'we-button',
                              props: {
                                size: 'sm',
                                onClick: [
                                  { $setLocal: 'inviteLinkCopied', value: false },
                                  {
                                    $invoke: 'weApp.host.copyInviteLink',
                                    // The action answers whether the link made it onto the clipboard.
                                    onSuccess: [{ $setLocal: 'inviteLinkCopied', value: { $: 'result' } }],
                                  },
                                ],
                              },
                              children: [{ $: "local.inviteLinkCopied ? 'Copied' : 'Copy link'" }],
                            },
                          ],
                        },
                      ],
                    },
                    // The link holds the code; without a verified public address, the code alone is sent.
                    else: {
                      type: 'Column',
                      props: { gap: 'tight' },
                      children: [
                        { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Invite code'] },
                        { type: 'we-text', props: { variant: 'code' }, children: [{ $: 'weApp.host.newInvite' }] },
                        footnote('To get an invite link, check your public address in Hosting.'),
                      ],
                    },
                  },
                },
                footnote("Copy it now. It isn't shown again."),
                {
                  type: 'we-button',
                  props: { size: 'sm', variant: 'soft', onClick: { $invoke: 'weApp.host.dismissInvite' } },
                  children: ['Done'],
                },
              ],
            },
          },
        },
        problem('weApp.host.operatorError'),
        {
          type: '$if',
          props: {
            condition: { $: "weApp.host.operatorError != ''" },
            then: {
              type: 'we-button',
              props: {
                size: 'sm',
                variant: 'soft',
                disabled: { $: 'weApp.host.operatorBusy' },
                onClick: { $invoke: 'weApp.host.refreshOperator' },
              },
              children: ['Try again'],
            },
          },
        },
        {
          type: '$if',
          props: {
            condition: {
              $: "weApp.host.invites.length > 0 || weApp.host.operatorBusy || weApp.host.operatorError != ''",
            },
            then: {
              type: '$each',
              props: { items: { $: 'weApp.host.invites' }, as: 'invite' },
              children: [inviteRow],
            },
            else: { type: 'we-text', props: { color: 'text-muted' }, children: ['No invites yet.'] },
          },
        },
      ],
    },
  },
};

/** The people on the host this computer runs. */
export const peopleCard: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.host.canOperate' },
    then: {
      type: 'Card',
      props: { bg: 'surface', gap: 'peers' },
      children: [
        { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['People'] },
        {
          type: '$if',
          props: {
            // "No one has joined" only after a read that worked: a failed one says so above, with Try again.
            condition: {
              $: "weApp.host.people.length > 0 || weApp.host.operatorBusy || weApp.host.operatorError != ''",
            },
            then: { type: '$each', props: { items: { $: 'weApp.host.people' }, as: 'person' }, children: [personRow] },
            else: { type: 'we-text', props: { color: 'text-muted' }, children: ['No one has joined yet.'] },
          },
        },
      ],
    },
  },
};
