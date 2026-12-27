import { confirmModal, discardGuard } from '@we/schema-kit';
import type { SchemaNode } from '@we/schema-shared';

import { RECORD_TYPE_WORD } from './brand.ts';
import { recordTypeWizard } from './recordTypeWizard.ts';

/**
 * Editing a space's models: the wizard that creates and edits one, the editor of its interpretation
 * hints, and the two questions the wizard asks before throwing work away. The host mounts
 * `modelEditorModals` once, as chrome; the settings' Models section and a template's own page open
 * them through `shell.openRecordTypeEditor` and `shell.openRecordTypeHints`.
 *
 * All form state lives in `shapeStore` rather than `$localState`: the wizard's rows are
 * structured, interdependent and validated as a whole (the `modelAdminStore.aiForm` precedent), and
 * the LLM flow fills the same draft — both frontends share one review path.
 */

/*
  Closing the hint editor asks first, when there is something to lose.

  It was the one draft surface in the app with no guard: a backdrop click or Escape threw away every
  hint somebody had written, silently, while the wizard beside it asked. `hintEditorDirty` compares
  against the state the editor opened in rather than testing for content — every row opens pre-filled
  with the declared hint, so "holds something" is true of an editor nobody has touched.
*/
const hintGuard = discardGuard({
  dirty: { $: 'weApp.recordTypes.hintEditorDirty' },
  close: { $invoke: 'weApp.recordTypes.closeHintEditor' },
  title: 'Discard these hints?',
  body: 'The hints you have written will be lost. They have not been saved to this space.',
  keepLabel: 'Keep editing',
});

/** Per-space hint tuning for one entity. Mounted while `shapeStore.hintEditor` is non-null. */
const hintEditorModal: SchemaNode = {
  type: 'we-modal',
  // Title and actions slotted: a model with many properties scrolls its hint rows, never the
  // heading that says whose hints these are or the buttons that save them. `lg` for the same
  // reason as the wizard — a hint row is a label over a full-width field.
  props: { size: 'lg', close: hintGuard.close },
  $localState: hintGuard.localState,
  children: [
    {
      type: 'Row',
      slot: 'header',
      props: { gap: 'related', ay: 'center', ax: 'between' },
      children: [
        {
          type: 'we-text',
          props: { variant: 'heading-sm' },
          children: [{ $: '`AI hints — ${weApp.recordTypes.hintEditor.entity}`' }],
        },
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.recordTypes.hintEditor.customized' },
            then: { type: 'we-badge', props: { tone: 'accent' }, children: ['Customized for this space'] },
            else: { type: 'we-badge', props: {}, children: ['Using defaults'] },
          },
        },
      ],
    },
    {
      type: 'Column',
      props: { gap: 'group' },
      children: [
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-faint' },
          children: [
            'These hints steer AI interpretation in this space. Once customized, they stay as this community set them — updates to the defaults no longer apply until you reset.',
          ],
        },
        {
          type: 'we-form-field',
          props: { label: 'What counts as one of these' },
          children: [
            {
              type: 'we-textarea',
              props: {
                rows: 3,
                value: { $: 'weApp.recordTypes.hintEditor.classHint' },
                onInput: { $invoke: 'weApp.recordTypes.setHintDraft', args: ['class', { $: 'arg.detail' }] },
              },
            },
          ],
        },
        {
          type: '$each',
          props: { items: { $: 'weApp.recordTypes.hintEditor.rows' }, as: 'row' },
          children: [
            {
              type: 'we-form-field',
              props: { label: { $: 'row.name' } },
              children: [
                {
                  type: 'we-textarea',
                  props: {
                    rows: 2,
                    placeholder: 'No hint — the AI sees only the field name and type',
                    value: { $: 'row.hint' },
                    onInput: {
                      $invoke: 'weApp.recordTypes.setHintDraft',
                      args: [{ $: 'row.name' }, { $: 'arg.detail' }],
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    },
    {
      type: 'Row',
      slot: 'footer',
      props: { ax: 'between', gap: 'related', ay: 'center' },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.recordTypes.hintEditor.customized' },
            then: {
              type: 'we-button',
              props: {
                variant: 'ghost',
                loading: { $: 'weApp.recordTypes.hintBusy' },
                onClick: { $invoke: 'weApp.recordTypes.resetHintEditor' },
              },
              children: [
                { type: 'we-icon', props: { name: 'arrows-clockwise' } },
                { type: 'we-text', children: ['Reset to defaults'] },
              ],
            },
            else: { type: 'div' },
          },
        },
        {
          type: 'Row',
          props: { gap: 'related' },
          children: [
            {
              type: 'we-button',
              // Through the guard as well, so there is one way out of this modal rather than two
              // that disagree about whether the work matters.
              props: { variant: 'ghost', onClick: hintGuard.close },
              children: ['Cancel'],
            },
            {
              type: 'we-button',
              props: {
                variant: 'solid',
                loading: { $: 'weApp.recordTypes.hintBusy' },
                disabled: { $: 'weApp.recordTypes.hintBusy' },
                onClick: { $invoke: 'weApp.recordTypes.saveHintEditor' },
              },
              children: ['Save for this space'],
            },
          ],
        },
      ],
    },
    // Inside the modal, because the flag it reads is declared here — and because a question about
    // this modal belongs in front of it.
    hintGuard.node,
  ],
};

/**
 * "Discard this?" — the guard on closing the wizard.
 *
 * Mounted beside the wizard rather than inside it, so it survives the modal it is asking about and
 * is not itself dismissed by the backdrop click that raised the question.
 */
const discardConfirmModal: SchemaNode = confirmModal({
  open: { $: 'weApp.recordTypes.confirmDiscard' },
  close: { $invoke: 'weApp.recordTypes.cancelDiscard' },
  title: { $: `'Discard this ' + ${RECORD_TYPE_WORD} + '?'` },
  body: 'What you have filled in will be lost. Nothing has been saved to the space yet.',
  cancelLabel: 'Keep editing',
  confirmLabel: 'Discard',
  confirm: { $invoke: 'weApp.recordTypes.cancelWizard' },
});

/**
 * "Replace these?" — the guard on regenerating over fields somebody wrote.
 *
 * Only raised for that case: a generation the author has not touched re-runs on the click, since a
 * dialog asking to discard a proposal nobody wrote is a dialog that teaches people to dismiss
 * dialogs. Beside the wizard rather than inside it, like the discard confirmation.
 */
const replaceFieldsConfirmModal: SchemaNode = confirmModal({
  open: { $: 'weApp.recordTypes.confirmReplaceFields' },
  close: { $invoke: 'weApp.recordTypes.cancelReplaceFields' },
  title: 'Replace the fields below?',
  body: 'Generating starts the field list again from the name, description and AI hint. The fields you have written will be replaced.',
  cancelLabel: 'Keep them',
  confirmLabel: 'Replace',
  confirm: { $invoke: 'weApp.recordTypes.generateFields' },
});

/** The modals `shapeStore` opens. The host mounts them once. */
export const modelEditorModals: SchemaNode[] = [
  { type: '$if', props: { condition: { $: 'weApp.recordTypes.draft' }, then: recordTypeWizard } },
  { type: '$if', props: { condition: { $: 'weApp.recordTypes.hintEditor' }, then: hintEditorModal } },
  discardConfirmModal,
  replaceFieldsConfirmModal,
];
