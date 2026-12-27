/**
 * Signing in at the steps depth: the host's described step (`session.signIn`), drawn in the template's
 * own style and answered through `session.submitSignIn`. See `docs/spec/host-contracts/session.md`.
 *
 * The rows are a record form's, so they are drawn with the record form's own row (`fieldRow`), and a
 * `credential` row is the host's password field (`CredentialField`), placed with the row's purpose:
 * what is typed into it reaches the host and nothing else, so `values` never carry it. A step the host
 * cannot describe as fields names a host part (`part`), placed below the rest.
 *
 * A template wanting sign-in to look like itself places this, styles what is around it, and needs
 * nothing of how the host signs in: a password, a passkey or a provider are each described the same way.
 */
import type { LocalStateField, SchemaNode } from '@we/schema-shared';

import { fieldRow } from './heldRecordForm.ts';

const STEP = 'session.signIn';
const VALUES = 'signInValues';
const ERROR = 'signInError';

/** The locals the fragment keeps: the values typed so far, and why the last answer was refused. */
export function signInStepLocals(): Record<string, LocalStateField> {
  return {
    [VALUES]: { type: 'object', initial: { $: '{}' } },
    [ERROR]: { type: 'string', initial: '' },
  };
}

export interface SignInStepsOptions {
  /** Drawn above the step: a mark, the app's name. */
  header?: SchemaNode;
}

/** The current sign-in step, described by the host and drawn here. */
export function signInSteps(opts: SignInStepsOptions = {}): SchemaNode {
  const answer = (action: string) => ({
    $invoke: 'session.submitSignIn',
    args: [{ $: action }, { $: `local.${VALUES}` }],
    onSuccess: [{ $resetLocal: ERROR }, { $resetLocal: VALUES }],
    onRefused: [{ $setLocal: ERROR, value: { $: 'result.message ?? result.why' } }],
  });
  return {
    type: 'Column',
    $localState: signInStepLocals(),
    props: { gap: 'group', width: '100%', maxWidth: '24rem' },
    children: [
      ...(opts.header ? [opts.header] : []),
      { type: 'we-text', props: { variant: 'heading-sm' }, children: [{ $: `${STEP}.title` }] },
      {
        type: '$if',
        props: {
          condition: { $: `${STEP}.message` },
          then: { type: 'we-text', props: { color: 'text-muted' }, children: [{ $: `${STEP}.message` }] },
        },
      },
      {
        type: '$each',
        props: { items: { $: `${STEP}.fields` }, as: 'row' },
        children: [
          {
            type: '$if',
            props: {
              condition: { $: "row.control == 'credential'" },
              then: {
                type: 'we-form-field',
                props: { label: { $: 'row.label' }, required: { $: 'row.required' }, width: '100%' },
                children: [
                  {
                    type: 'CredentialField',
                    props: {
                      purpose: { $: 'row.purpose' },
                      onSubmit: answer(`find(${STEP}.actions, { primary: true }).id`),
                    },
                  },
                ],
              },
              else: fieldRow(VALUES),
            },
          },
        ],
      },
      {
        type: '$if',
        props: {
          condition: { $: `${STEP}.error || local.${ERROR}` },
          then: {
            type: 'we-text',
            props: { color: 'danger-text' },
            children: [{ $: `${STEP}.error || local.${ERROR}` }],
          },
        },
      },
      {
        type: '$if',
        props: {
          condition: { $: `${STEP}.part` },
          then: { type: '$part', props: { id: { $: `${STEP}.part` } } },
        },
      },
      {
        type: 'Row',
        props: { gap: 'related', ax: 'end' },
        children: [
          {
            type: '$each',
            props: { items: { $: `${STEP}.actions` }, as: 'action' },
            children: [
              {
                type: 'we-button',
                props: {
                  variant: { $: "action.primary ? 'solid' : 'ghost'" },
                  loading: { $: `${STEP}.busy && action.primary` },
                  disabled: { $: `${STEP}.busy` },
                  onClick: answer('action.id'),
                },
                children: [{ $: 'action.label' }],
              },
            ],
          },
        ],
      },
    ],
  };
}
