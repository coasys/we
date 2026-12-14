import type { SchemaNode } from '@we/schema-shared';
import { modelEditorModals } from '@we/template-kit';

/**
 * The template kit's model editor as the host mounts it: once, over everything, opened through
 * `shell.openRecordTypeEditor` and `shell.openRecordTypeHints` by the settings' Models section and by any
 * template that offers to edit a model.
 */
export const modelEditorMount: SchemaNode = {
  type: 'Column',
  props: { styles: { display: 'contents' } },
  children: modelEditorModals,
};
