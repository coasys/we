/**
 * Signing: one question at a time, each answered question folding into a row you can go back to,
 * and the people who have signed below.
 *
 * The steps are the form's own local state, so nothing is written until the last one. Two of them
 * are asked only when an earlier answer calls for them: "signing as" when you chose to be listed,
 * and the group's name when you sign for a group. Which comes next is an expression over the
 * answers, written beside each step, and the summary rows are the same conditions read backwards.
 *
 * There is no email step, which the design this is drawn from asks for: in a space the signatory
 * is already somebody, and their signature carries who they are as its author.
 */
import type { LocalStateField, SchemaNode, SchemaProp } from '@we/schema-shared';

import { BODY, label, MEASURE, prose, RULE, SERIES, SIGN_ID, text } from './ui.ts';

type Props = Record<string, unknown>;
const $ = (source: string) => ({ $: source });

const QUESTION = 'clamp(24px, 2.7cqi, 39px)';
const ANSWER = 'clamp(20px, 2.25cqi, 30px)';
const CHOICE = 'clamp(16px, 1.4cqi, 20px)';
const OUTLINE = '1px solid color-mix(in oklab, currentColor 34%, transparent)';
const WASH = 'color-mix(in oklab, currentColor 5%, transparent)';

export const SIGN_LOCALS: Record<string, LocalStateField> = {
  step: { type: 'number', initial: 0 },
  name: { type: 'string', initial: '' },
  listed: { type: 'boolean', initial: false },
  signingAs: { type: 'string', initial: 'person' },
  group: { type: 'string', initial: '' },
  location: { type: 'string', initial: '' },
  interests: { type: 'array', initial: [] },
  consent: { type: 'boolean', initial: false },
  error: { type: 'string', initial: '' },
};

/** The name a signature is listed under: the group's, when it was signed for one. */
const listedName = (of: string) => `${of}.signingAs == 'group' && ${of}.group != '' ? ${of}.group : ${of}.name`;

/** Whose signature is on screen: mine, once I have signed. */
const MINE_ALL = 'local.signatures.filter(s, s.author in identity.ownDids)';
const SIGNED = `count(${MINE_ALL}) > 0`;

const interestNames = (ids: string) => `join(local.topics.filter(t, t.id in ${ids}).map(t, t.name), ', ')`;

interface Step {
  row: string;
  /** Whether it is asked, given the answers so far. */
  asked: string;
  /** What its summary row says. */
  answer: string;
}

/** The steps, in order: name, listed, signing as, group, location, interests, consent. */
const STEPS: Step[] = [
  { row: 'Your name', asked: 'true', answer: 'local.name' },
  { row: 'Visibility', asked: 'true', answer: "local.listed ? 'On the list' : 'Private signature'" },
  { row: 'Signing as', asked: 'local.listed', answer: "local.signingAs == 'group' ? 'A group' : 'Myself'" },
  {
    row: 'Group',
    asked: "local.listed && local.signingAs == 'group'",
    answer: "local.group != '' ? local.group : 'Skipped'",
  },
  { row: 'Location', asked: 'true', answer: "local.location != '' ? local.location : 'Skipped'" },
  {
    row: 'What you do',
    asked: 'true',
    answer: `count(local.interests) > 0 ? ${interestNames('local.interests')} : 'Skipped'`,
  },
];

/** The step after `n`, skipping the ones the answers do not call for. */
const NEXT: Record<number, string> = {
  0: '1',
  1: 'local.listed ? 2 : 4',
  2: "local.signingAs == 'group' ? 3 : 4",
  3: '4',
  4: '5',
  5: '6',
};

const advance = (step: number, valid = 'true', message = ''): SchemaProp => ({
  $if: {
    condition: $(valid),
    then: [
      { $setLocal: 'error', value: '' },
      { $setLocal: 'step', value: $(NEXT[step]) },
    ],
    else: [{ $setLocal: 'error', value: message }],
  },
});

/** A finished step as a row: its label, the answer, and Edit to go back to it. */
const summaryRow = (step: Step, n: number): SchemaNode => ({
  type: '$if',
  props: {
    condition: $(`local.step > ${n} && (${step.asked})`),
    then: {
      type: 'we-button',
      props: {
        variant: 'bare',
        width: '100%',
        color: 'inherit',
        onClick: { $setLocal: 'step', value: n },
        hoverProps: { bg: WASH },
      },
      children: [
        {
          type: 'Row',
          props: {
            width: '100%',
            minHeight: '48px',
            py: '12px',
            gap: 'clamp(10px, 2cqi, 22px)',
            ay: 'baseline',
            borderBottom: OUTLINE,
          },
          children: [
            text([step.row], {
              tag: 'span',
              flex: '1',
              fontFamily: 'var(--we-font-mono)',
              fontSize: '11px',
              color: 'inherit',
              textAlign: 'start',
            }),
            text([$(step.answer)], {
              tag: 'span',
              flex: '1.5',
              minWidth: '0',
              fontSize: BODY,
              color: 'inherit',
              textAlign: 'start',
            }),
            text(['Edit'], {
              tag: 'span',
              fontFamily: 'var(--we-font-mono)',
              fontSize: '11px',
              textDecoration: 'underline',
              color: 'inherit',
            }),
          ],
        },
      ],
    },
  },
});

const question = (words: string, help?: string): SchemaNode[] => [
  text([words], {
    tag: 'h3',
    fontSize: QUESTION,
    fontWeight: '400',
    lineHeight: '1.04',
    letterSpacing: '-0.02em',
    color: 'inherit',
  }),
  ...(help ? [text([help], { fontSize: '13px', lineHeight: '1.4', color: 'inherit', mt: '-6px' })] : []),
];

const errorLine: SchemaNode = {
  type: '$if',
  props: {
    condition: $("local.error != ''"),
    then: text([$('local.error')], {
      fontSize: '13px',
      pl: '9px',
      borderLeft: '2px solid currentColor',
      color: 'inherit',
    }),
  },
};

/** The outlined Continue (or Skip, on an empty optional step) with its return glyph. */
const continueButton = (onClick: SchemaProp, skippable?: string): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: 'bare',
    onClick,
    alignSelf: 'start',
    minHeight: '48px',
    px: '14px',
    py: '8px',
    gap: '32px',
    border: OUTLINE,
    bg: WASH,
    color: 'inherit',
    hoverProps: { borderColor: 'currentColor' },
  },
  children: [
    text([skippable ? $(`${skippable} ? 'Skip' : 'Continue'`) : 'Continue'], {
      tag: 'span',
      fontSize: BODY,
      color: 'inherit',
    }),
    { type: 'we-icon', props: { name: 'arrow-elbow-down-left', size: '18px', color: 'currentColor' } },
  ],
});

/** A question answered by typing: the field, Enter or Continue to go on. */
function textStep(
  n: number,
  field: string,
  words: string,
  props: Props,
  valid = 'true',
  message = '',
  help?: string,
): SchemaNode {
  const onward = advance(n, valid, message);
  return {
    type: 'Column',
    props: { gap: '18px', py: 'clamp(20px, 4cqi, 36px)' },
    children: [
      ...question(words, help),
      {
        type: 'we-input',
        props: {
          value: $(`local.${field}`),
          size: 'lg',
          width: '100%',
          border: OUTLINE,
          bg: 'transparent',
          color: 'inherit',
          // The field stays the page's own paper, in either ink: the input's own fills are measured
          // for the page, so on the flood they would put light ink on a light field.
          hoverProps: { bg: 'transparent', border: '1px solid currentColor' },
          focusProps: { bg: 'transparent', border: '1px solid currentColor' },
          fontSize: ANSWER,
          onInput: { $setLocal: field, value: $('event.detail') },
          onKeyDown: {
            $if: { condition: $("event.detail.key == 'Enter' && !event.detail.isComposing"), then: [onward] },
          },
          ...props,
        },
      },
      errorLine,
      continueButton(onward, valid === 'true' ? `local.${field} == ''` : undefined),
    ],
  };
}

/** One option of a choice: a bordered row, washed and outlined in ink when it is the one chosen. */
function option(
  chosen: string,
  onClick: SchemaProp,
  words: unknown,
  hint?: string,
  mark: 'radio' | 'check' = 'radio',
): SchemaNode {
  return {
    type: 'we-button',
    props: {
      variant: 'bare',
      width: '100%',
      onClick,
      color: 'inherit',
      border: $(`${chosen} ? '1px solid currentColor' : '${OUTLINE}'`),
      bg: $(`${chosen} ? '${WASH}' : 'transparent'`),
      hoverProps: { borderColor: 'currentColor' },
    },
    children: [
      {
        type: 'Row',
        props: { width: '100%', minHeight: '54px', px: '14px', py: '10px', gap: '12px', ay: 'center' },
        children: [
          {
            type: 'Column',
            props: {
              width: '19px',
              height: '19px',
              flexShrink: '0',
              r: mark === 'radio' ? 'full' : '2px',
              border: '1.5px solid currentColor',
              ax: 'center',
              ay: 'center',
            },
            children: [
              {
                type: '$if',
                props: {
                  condition: $(chosen),
                  then:
                    mark === 'radio'
                      ? { type: 'Column', props: { width: '9px', height: '9px', r: 'full', bg: 'currentColor' } }
                      : {
                          type: 'we-icon',
                          props: { name: 'check', size: '13px', weight: 'bold', color: 'currentColor' },
                        },
                },
              },
            ],
          },
          {
            type: 'Column',
            props: { flex: '1', minWidth: '0', gap: '3px' },
            children: [
              text([words], { tag: 'span', fontSize: CHOICE, lineHeight: '1.3', color: 'inherit', textAlign: 'start' }),
              ...(hint ? [text([hint], { tag: 'span', fontSize: '13px', color: 'inherit', textAlign: 'start' })] : []),
            ],
          },
        ],
      },
    ],
  };
}

const choiceStep = (n: number, words: string, options: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props: { gap: '18px', py: 'clamp(20px, 4cqi, 36px)' },
  children: [
    ...question(words),
    { type: 'Column', props: { gap: '8px' }, children: options },
    continueButton(advance(n)),
  ],
});

const steps: SchemaNode[] = [
  textStep(
    0,
    'name',
    'Your name',
    { autocomplete: 'name', maxlength: 120 },
    "trim(local.name) != ''",
    'Enter your name.',
    'As you would like it to appear.',
  ),
  choiceStep(1, 'Show you on the list of signatories?', [
    option('!local.listed', { $setLocal: 'listed', value: false }, 'Keep my signature private'),
    option(
      'local.listed',
      { $setLocal: 'listed', value: true },
      'Add me to the list',
      'Your name or group, where you are and what you do appear on this page.',
    ),
  ]),
  choiceStep(2, 'Who are you signing for?', [
    option("local.signingAs == 'person'", { $setLocal: 'signingAs', value: 'person' }, 'Myself'),
    option("local.signingAs == 'group'", { $setLocal: 'signingAs', value: 'group' }, 'A group I belong to'),
  ]),
  textStep(
    3,
    'group',
    'Group',
    { autocomplete: 'organization', maxlength: 160 },
    "trim(local.group) != ''",
    'Enter the group you sign for.',
  ),
  textStep(4, 'location', 'Location', { maxlength: 120, placeholder: 'A town, a region, or a place online' }),
  {
    type: 'Column',
    props: { gap: '18px', py: 'clamp(20px, 4cqi, 36px)' },
    children: [
      ...question('What you do', 'Choose any that fit.'),
      {
        type: 'Grid',
        props: { columns: 1, gap: '8px', mt: '6px', mdUpProps: { columns: 2 } },
        children: [
          {
            type: '$each',
            props: { items: $('local.topics'), as: 'topic' },
            children: [
              option(
                'topic.id in local.interests',
                { $toggleLocalIn: 'interests', value: $('topic.id') },
                $('topic.name'),
                undefined,
                'check',
              ),
            ],
          },
        ],
      },
      continueButton(advance(5), 'count(local.interests) == 0'),
    ],
  },
  {
    type: 'Column',
    props: { gap: '18px', py: 'clamp(20px, 4cqi, 36px)' },
    children: [
      ...question('Confirm the declaration'),
      option(
        'local.consent',
        { $toggleLocal: 'consent' },
        'I have read the declaration and support its five principles, and I will try to put them into practice in the spaces I keep.',
        undefined,
        'check',
      ),
      errorLine,
      {
        type: 'we-button',
        props: {
          variant: 'solid',
          width: '100%',
          minHeight: '74px',
          px: '18px',
          r: '0',
          ax: 'between',
          onClick: {
            $if: {
              condition: $('local.consent'),
              then: [
                {
                  $invoke: 'record.create',
                  args: [
                    'Signature',
                    {
                      name: $('trim(local.name)'),
                      listed: $('local.listed'),
                      signingAs: $("local.listed ? local.signingAs : 'person'"),
                      group: $("local.listed && local.signingAs == 'group' ? trim(local.group) : ''"),
                      location: $('trim(local.location)'),
                      interests: $('local.interests'),
                    },
                  ],
                },
                { $setLocal: 'error', value: '' },
                { $setLocal: 'step', value: 7 },
              ],
              else: [{ $setLocal: 'error', value: 'Confirm that you support the declaration.' }],
            },
          },
        },
        children: [
          text(['Sign the declaration'], { tag: 'span', fontSize: BODY, color: 'inherit' }),
          { type: 'we-icon', props: { name: 'arrow-up-right', size: '16px', color: 'on-accent' } },
        ],
      },
    ],
  },
];

/** What a signature says, once it is made: the same rows, from the record. */
const signedRows: SchemaNode = {
  type: '$each',
  props: { items: $(`slice(${MINE_ALL}, 0, 1)`), as: 'mine' },
  children: [
    {
      type: 'Column',
      children: [
        text(['Signed. Thank you for keeping the web in common.'], { fontSize: '13px', mb: '6px', color: 'inherit' }),
        {
          type: 'Column',
          props: { borderTop: OUTLINE },
          children: [
            ['Your name', 'mine.name'],
            ['Visibility', "mine.listed ? 'On the list' : 'Private signature'"],
            ['Signing as', "mine.signingAs == 'group' && mine.group != '' ? mine.group : 'Myself'"],
            ['Location', "mine.location != '' ? mine.location : 'Not given'"],
            ['What you do', `count(mine.interests) > 0 ? join(mine.interests.map(t, t.name), ', ') : 'Not given'`],
          ].map(([row, answer]) => ({
            type: 'Row',
            props: {
              minHeight: '48px',
              py: '12px',
              gap: 'clamp(10px, 2cqi, 22px)',
              ay: 'baseline',
              borderBottom: OUTLINE,
            },
            children: [
              text([row], {
                tag: 'span',
                flex: '1',
                fontFamily: 'var(--we-font-mono)',
                fontSize: '11px',
                color: 'inherit',
              }),
              text([$(answer)], { tag: 'span', flex: '1.5', minWidth: '0', fontSize: BODY, color: 'inherit' }),
            ],
          })),
        },
      ],
    },
  ],
};

/** The form, in the declaration's right-hand column. */
export const signFlow: SchemaNode = {
  type: 'Column',
  props: { id: SIGN_ID, width: 'min(100%, 36rem)', alignSelf: 'end', color: 'inherit', mt: '54px' },
  $localState: SIGN_LOCALS,
  children: [
    {
      type: '$if',
      props: {
        condition: $(SIGNED),
        then: signedRows,
        else: {
          type: 'Column',
          props: { borderTop: OUTLINE },
          children: [
            ...STEPS.map(summaryRow),
            ...steps.map((step, n) => ({ type: '$if', props: { condition: $(`local.step == ${n}`), then: step } })),
          ],
        },
      },
    },
    text(['Your signature is a record in this space, shown as you chose.'], {
      fontSize: '13px',
      mt: '16px',
      color: 'inherit',
    }),
  ],
};

/** A signatory's interests as small coloured marks. */
const interestMarks = (of: string): SchemaNode => ({
  type: 'Row',
  props: { gap: '6px 14px', wrap: true },
  children: [
    {
      type: '$each',
      props: { items: $(`${of}.interests`), as: 'topic' },
      children: [
        {
          type: 'Row',
          props: { gap: '6px', ay: 'center' },
          children: [
            {
              type: 'Column',
              props: { width: '7px', height: '7px', r: 'full', bg: $('topic.color'), flexShrink: '0' },
            },
            label([$('topic.name')], { color: 'inherit' }),
          ],
        },
      ],
    },
  ],
});

/** Who has signed: a count of everybody, then the ones who asked to be listed. */
export const signatories: SchemaNode = {
  type: 'Column',
  props: { width: MEASURE, alignSelf: 'end', mt: 'clamp(56px, 10vh, 110px)', mdUpProps: { width: 'min(100%, 36rem)' } },
  children: [
    {
      type: 'Row',
      props: { ax: 'between', ay: 'baseline', gap: '12px', pb: '14px', borderBottom: RULE },
      children: [
        text(['Signatories'], {
          tag: 'h3',
          fontSize: SERIES,
          fontWeight: '400',
          lineHeight: '1.12',
          letterSpacing: '-0.025em',
          color: 'inherit',
        }),
        label([$('`${count(local.signatures)} signed`')]),
      ],
    },
    {
      type: '$each',
      props: { items: $('local.signatures.filter(s, s.listed)'), as: 'signatory' },
      children: [
        {
          type: 'Column',
          props: { gap: '8px', py: '14px', borderBottom: RULE },
          children: [
            {
              type: 'Row',
              props: { ax: 'between', ay: 'baseline', gap: '12px', wrap: true },
              children: [
                text([$(listedName('signatory'))], { tag: 'span', fontSize: BODY, color: 'inherit' }),
                label([$("signatory.location != '' ? signatory.location : ''")]),
              ],
            },
            interestMarks('signatory'),
          ],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: $('count(local.signatures.filter(s, !s.listed)) > 0'),
        then: label([$('`and ${count(local.signatures.filter(s, !s.listed))} more who signed privately`')], {
          mt: '14px',
        }),
      },
    },
  ],
};

export { prose };
