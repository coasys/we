/**
 * The relationship pages in Settings: the people a person knows, making a credential with one in
 * person, and the guardians who can restore the identity.
 *
 * Every word on a row comes worded from the stores (`weApp.people`, `weApp.guardians`), so these
 * nodes only arrange. Nothing here holds a key or a word: choosing guardians, approving a recovery
 * and recovering open the identity window (`weApp.guardians.choose`, `.approve`, `.recover`).
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { back, footnote, heading, listRow } from './IdentitySettingsPages.ts';

const CONTEXTS = ['friend', 'neighbour', 'colleague', 'family'];

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

const iconDisc = (name: string): SchemaNode => ({
  type: 'we-icon',
  props: { name, color: 'accent-text', size: 'lg' },
});

const card = (children: SchemaNode[]): SchemaNode => ({
  type: 'Card',
  props: { bg: 'surface', gap: 'group' },
  children,
});

// ─── People I know ──────────────────────────────────────────────────────────────

const addPersonButton = (variant: 'solid' | 'soft'): SchemaNode => ({
  type: 'we-button',
  props: {
    variant,
    size: 'sm',
    onClick: { $invoke: 'navigation.navigate', args: ['/people/add'] },
  },
  children: [{ type: 'we-icon', props: { name: 'user-plus' } }, 'Add a person'],
});

const personRow: SchemaNode = listRow(
  iconDisc('user-circle'),
  text([{ $: 'person.name' }], { fontWeight: 'semibold' }),
  [
    text([{ $: "person.context + ' · ' + person.since" }], { variant: 'footnote', color: 'text-muted' }),
    {
      type: '$if',
      props: {
        condition: { $: "person.checkText != ''" },
        then: {
          type: 'Row',
          props: { gap: 'tight', ay: 'center' },
          children: [
            {
              type: 'we-icon',
              props: {
                name: {
                  $: "person.check == 'valid' ? 'seal-check' : person.check == 'invalid' ? 'warning' : 'circle-notch'",
                },
                color: {
                  $: "person.check == 'valid' ? 'success-text' : person.check == 'invalid' ? 'danger-text' : 'text-muted'",
                },
              },
            },
            text([{ $: 'person.checkText' }], {
              variant: 'footnote',
              color: { $: "person.check == 'invalid' ? 'danger-text' : 'text-muted'" },
            }),
          ],
        },
      },
    },
  ],
  [
    {
      type: 'we-button',
      props: {
        variant: 'soft',
        size: 'sm',
        loading: { $: "person.check == 'checking'" },
        onClick: { $invoke: 'weApp.people.check', args: [{ $: 'person.id' }] },
      },
      children: ['Check'],
    },
  ],
);

export const peoplePage: SchemaNode = {
  type: 'Column',
  props: { gap: 'group' },
  children: [
    heading(
      'People I know',
      'Meet a person in person and you both hold a credential that says so. Spaces can ask for it.',
      {
        type: '$if',
        props: { condition: { $: 'weApp.people.available' }, then: addPersonButton('solid') },
      },
    ),
    {
      type: '$if',
      props: {
        condition: { $: '!weApp.people.available' },
        then: {
          type: 'we-alert',
          props: { tone: 'warning' },
          children: [
            'This device can’t make credentials. Open Coasys on a computer or phone that holds your identity.',
          ],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: 'count(weApp.people.people)' },
        then: {
          type: 'Column',
          props: { bg: 'surface', r: 'surface', border: '1px solid border', overflow: 'hidden' },
          children: [
            {
              type: '$each',
              props: { items: { $: 'weApp.people.people' }, as: 'person' },
              children: [personRow],
            },
          ],
        },
        else: {
          type: '$if',
          props: {
            condition: { $: 'weApp.people.available' },
            then: card([
              {
                type: 'Row',
                props: { gap: 'peers', ay: 'center' },
                children: [iconDisc('users-three'), text(['No one yet'], { fontWeight: 'semibold' })],
              },
              text(['When you make a credential with someone, they appear here with how you know each other.'], {
                color: 'text-muted',
              }),
              { type: 'Row', children: [addPersonButton('solid')] },
            ]),
          },
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: "weApp.people.error != ''" },
        then: { type: 'we-alert', props: { tone: 'danger' }, children: [{ $: 'weApp.people.error' }] },
      },
    },
    footnote(
      'lock',
      'A credential names two identities and what they know each other as. It holds no message and no location.',
    ),
  ],
};

// ─── Add a person ───────────────────────────────────────────────────────────────

const contextChips: SchemaNode = {
  type: 'Column',
  props: { gap: 'tight' },
  children: [
    text(['You know them as'], { variant: 'label' }),
    {
      type: 'Row',
      props: { gap: 'related', wrap: true },
      children: CONTEXTS.map((context): SchemaNode => ({
        type: 'we-button',
        props: {
          variant: { $: `weApp.people.context == '${context}' ? 'solid' : 'soft'` },
          size: 'sm',
          onClick: { $invoke: 'weApp.people.setContext', args: [context] },
        },
        children: [context[0].toUpperCase() + context.slice(1)],
      })),
    },
  ],
};

const theirCodeField = (label: string, placeholder: string): SchemaNode => ({
  type: 'we-input',
  props: {
    label,
    placeholder,
    value: { $: 'weApp.people.theirCode' },
    onInput: { $invoke: 'weApp.people.setTheirCode', args: [{ $: 'event.detail' }] },
  },
});

const continueButton: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'solid',
    alignSelf: 'start',
    loading: { $: 'weApp.people.busy' },
    disabled: { $: "weApp.people.busy || weApp.people.theirCode == ''" },
    onClick: { $invoke: 'weApp.people.submitCode' },
  },
  children: ['Continue'],
};

/** The QR code sits on white whatever the theme: a scanner needs the contrast. */
const qrBox: SchemaNode = {
  type: 'Column',
  props: { ax: 'center', ay: 'center', bg: 'white', r: 'surface', alignSelf: 'center', p: '300' },
  children: [
    {
      type: 'we-image',
      props: { src: { $: 'weApp.people.myCodeImage' }, alt: 'Your code', width: '208px', height: '208px' },
    },
  ],
};

const startStep: SchemaNode = card([
  {
    type: 'Row',
    props: { gap: 'peers', ay: 'center' },
    children: [iconDisc('handshake'), text(['Meet in person'], { fontWeight: 'semibold' })],
  },
  text(
    [
      'Stand next to each other with both devices. One shows a code. The other answers it, and then they swap one more.',
    ],
    {
      color: 'text-muted',
    },
  ),
  {
    type: 'we-button',
    props: {
      variant: 'solid',
      alignSelf: 'start',
      loading: { $: 'weApp.people.busy' },
      onClick: { $invoke: 'weApp.people.startExchange' },
    },
    children: ['Show my code'],
  },
]);

const offerStep: SchemaNode = card([
  text(['Your code'], { variant: 'label' }),
  qrBox,
  text(['Ask them to scan this with Coasys, or copy the code and send it to them. It works once, for 5 minutes.'], {
    variant: 'footnote',
    color: 'text-muted',
    textAlign: 'center',
  }),
  {
    type: 'we-button',
    props: {
      variant: 'soft',
      alignSelf: 'center',
      // The host puts the text on the clipboard and says so in a toast.
      onClick: { $invoke: 'weApp.chrome.copy', args: [{ $: 'weApp.people.myCode' }, 'Code copied'] },
    },
    children: [{ type: 'we-icon', props: { name: 'copy' } }, 'Copy code'],
  },
  { type: 'we-divider' },
  text(['Or answer their code'], { variant: 'label' }),
  theirCodeField('Their code', 'Paste what their device shows'),
  contextChips,
  continueButton,
]);

const waitingStep: SchemaNode = card([
  {
    type: 'Row',
    props: { gap: 'peers', ay: 'center' },
    children: [iconDisc('hourglass'), text(['Waiting for their device'], { fontWeight: 'semibold' })],
  },
  text(['Show them this reply. Their device finishes it and shows one more.'], { color: 'text-muted' }),
  {
    type: 'we-input',
    props: { label: 'Your reply', value: { $: 'weApp.people.replyCode' }, readonly: true },
  },
  { type: 'we-divider' },
  theirCodeField('Their last code', 'Paste what their device shows next'),
  {
    type: 'we-input',
    props: {
      label: 'Their name',
      placeholder: 'Kept on this device only',
      value: { $: 'weApp.people.theirName' },
      onInput: { $invoke: 'weApp.people.setTheirName', args: [{ $: 'event.detail' }] },
    },
  },
  continueButton,
]);

const doneStep: SchemaNode = card([
  {
    type: 'Row',
    props: { gap: 'peers', ay: 'center' },
    children: [
      { type: 'we-icon', props: { name: 'seal-check', color: 'success-text', size: 'lg' } },
      text([{ $: '`You and ${weApp.people.madeWith} know each other`' }], { fontWeight: 'semibold' }),
    ],
  },
  text(['The credential is saved on this device. Spaces that ask for vouches can count it.'], { color: 'text-muted' }),
  {
    type: '$if',
    props: {
      condition: { $: "weApp.people.replyCode != ''" },
      then: {
        type: 'we-input',
        props: { label: 'Show this on their device to finish', value: { $: 'weApp.people.replyCode' }, readonly: true },
      },
    },
  },
  {
    type: 'we-button',
    props: {
      variant: 'solid',
      alignSelf: 'start',
      onClick: [{ $invoke: 'weApp.people.endExchange' }, { $invoke: 'navigation.navigate', args: ['/people'] }],
    },
    children: ['Done'],
  },
]);

const refusedStep: SchemaNode = card([
  { type: 'we-alert', props: { tone: 'danger' }, children: [{ $: 'weApp.people.refusal' }] },
  {
    type: 'we-button',
    props: { variant: 'solid', alignSelf: 'start', onClick: { $invoke: 'weApp.people.startExchange' } },
    children: ['Start again'],
  },
]);

export const addPersonPage: SchemaNode = {
  type: 'Column',
  props: { gap: 'group' },
  children: [
    back('People I know', '/people'),
    heading('Add a person', 'Make a credential with someone you are with.'),
    {
      type: '$if',
      props: {
        condition: { $: "weApp.people.step == 'offer'" },
        then: offerStep,
        else: {
          type: '$if',
          props: {
            condition: { $: "weApp.people.step == 'waiting'" },
            then: waitingStep,
            else: {
              type: '$if',
              props: {
                condition: { $: "weApp.people.step == 'done'" },
                then: doneStep,
                else: {
                  type: '$if',
                  props: { condition: { $: "weApp.people.step == 'refused'" }, then: refusedStep, else: startStep },
                },
              },
            },
          },
        },
      },
    },
    footnote('shield-check', 'Both devices check each other’s keys. Nothing is sent to a server.'),
  ],
};

// ─── Guardians ──────────────────────────────────────────────────────────────────

const guardianRow: SchemaNode = listRow(
  iconDisc('shield-check'),
  text([{ $: 'guardian.name' }], { fontWeight: 'semibold' }),
  text(['Can help you get back in'], { variant: 'footnote', color: 'text-muted' }),
  [],
);

const pendingRow: SchemaNode = listRow(
  iconDisc('hourglass'),
  text([{ $: 'change.title' }], { fontWeight: 'semibold' }),
  text([{ $: 'change.line' }], { variant: 'footnote', color: 'text-muted' }),
  [
    {
      type: 'we-button',
      props: {
        variant: 'soft',
        size: 'sm',
        onClick: { $invoke: 'weApp.guardians.cancel', args: [{ $: 'change.id' }] },
      },
      children: ['Cancel'],
    },
  ],
);

const requestRow: SchemaNode = listRow(
  iconDisc('user-circle'),
  text(['Someone asks you to approve a recovery'], { fontWeight: 'semibold' }),
  text([{ $: '`Their code is ${request.nonce}`' }], { variant: 'footnote', color: 'text-muted' }),
  [
    {
      type: 'we-button',
      props: {
        variant: 'solid',
        size: 'sm',
        onClick: { $invoke: 'weApp.guardians.approve', args: [{ $: 'request.id' }] },
      },
      children: ['Review'],
    },
  ],
);

const list = (items: string, as: string, row: SchemaNode): SchemaNode => ({
  type: 'Column',
  props: { bg: 'surface', r: 'surface', border: '1px solid border', overflow: 'hidden' },
  children: [{ type: '$each', props: { items: { $: items }, as }, children: [row] }],
});

export const guardiansPage: SchemaNode = {
  type: 'Column',
  props: { gap: 'group' },
  children: [
    back('Security', '/security'),
    heading('Guardians', 'People who can help you get back in if you lose every device. They never see your keys.'),
    {
      type: '$if',
      props: {
        condition: { $: 'count(weApp.guardians.guardians)' },
        then: {
          type: 'Column',
          props: { gap: 'group' },
          children: [
            text([{ $: 'weApp.guardians.summary' }], { color: 'text-muted' }),
            list('weApp.guardians.guardians', 'guardian', guardianRow),
            {
              type: 'we-button',
              props: {
                variant: 'soft',
                alignSelf: 'start',
                loading: { $: 'weApp.guardians.busy' },
                onClick: { $invoke: 'weApp.guardians.choose' },
              },
              children: ['Change guardians'],
            },
          ],
        },
        else: card([
          {
            type: 'Row',
            props: { gap: 'peers', ay: 'center' },
            children: [iconDisc('shield-check'), text(['No guardians yet'], { fontWeight: 'semibold' })],
          },
          text(
            ['Choose people you trust. If you lose every device, enough of them together can restore your identity.'],
            {
              color: 'text-muted',
            },
          ),
          {
            type: 'we-button',
            props: {
              variant: 'solid',
              alignSelf: 'start',
              loading: { $: 'weApp.guardians.busy' },
              onClick: { $invoke: 'weApp.guardians.choose' },
            },
            children: ['Choose guardians'],
          },
        ]),
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: 'count(weApp.guardians.pending)' },
        then: {
          type: 'Column',
          props: { gap: 'related' },
          children: [
            text(['Waiting to take effect'], { variant: 'label' }),
            list('weApp.guardians.pending', 'change', pendingRow),
          ],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: 'count(weApp.guardians.requests)' },
        then: {
          type: 'Column',
          props: { gap: 'related' },
          children: [
            text(['Asked of you'], { variant: 'label' }),
            list('weApp.guardians.requests', 'request', requestRow),
          ],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: 'weApp.guardians.canGuard' },
        then: {
          type: 'Row',
          props: { gap: 'related', ay: 'center', wrap: true },
          children: [
            text(['Guarding for someone?'], { color: 'text-muted' }),
            {
              type: 'we-button',
              props: { variant: 'ghost', size: 'sm', onClick: { $invoke: 'weApp.guardians.keepShare' } },
              children: ['Keep a code'],
            },
            {
              type: 'we-button',
              props: { variant: 'ghost', size: 'sm', onClick: { $invoke: 'weApp.guardians.approveRecovery' } },
              children: ['Approve a recovery'],
            },
          ],
        },
      },
    },
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center', wrap: true },
      children: [
        text(['Lost every device?'], { color: 'text-muted' }),
        {
          type: 'we-button',
          props: { variant: 'ghost', size: 'sm', onClick: { $invoke: 'weApp.guardians.recover' } },
          children: ['Recover my identity'],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: "weApp.guardians.error != ''" },
        then: { type: 'we-alert', props: { tone: 'danger' }, children: [{ $: 'weApp.guardians.error' }] },
      },
    },
    footnote('lock', 'A change of guardians waits seven days. Your other devices can cancel it in that time.'),
  ],
};
