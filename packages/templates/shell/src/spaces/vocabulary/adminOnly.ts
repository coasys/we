import type { SchemaNode } from '@we/schema-shared';
import { confirmModal } from '@we/template-kit';

/**
 * Whether the viewer may change the space's words: they administer the space the row is about.
 * `space.canAdminister`, the same answer "Add signal type" and "Add topic" were already given, rather
 * than `spaceSettings.canAdministerCurrentSpace`, which answers for the space on screen.
 */
export const ADMINISTERS = 'space.canAdminister';

/** A control offered only to whoever administers the space. The store judges the write again. */
export const adminOnly = (node: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: { $: ADMINISTERS }, then: node },
});

/**
 * A row's delete for whoever administers the space, behind a question that names what goes and says
 * what is left of what pointed at it.
 */
export function deleteAsked(options: {
  /** What the button and the question call it: "Delete this topic". */
  label: string;
  /** The question's title, as an expression: `'Delete “' + topic.name + '”?'`. */
  title: string;
  /** What deleting leaves of what used it. */
  body: string;
  confirm: Record<string, unknown>;
}): SchemaNode {
  return adminOnly({
    type: 'Row',
    $localState: { deleteOpen: { type: 'boolean', initial: false }, deleting: { type: 'boolean', initial: false } },
    children: [
      {
        type: 'we-button',
        props: {
          size: 'xs',
          variant: 'ghost',
          color: 'danger-text',
          label: options.label,
          onClick: { $setLocal: 'deleteOpen', value: true },
        },
        children: [{ type: 'we-icon', props: { name: 'trash' } }],
      },
      confirmModal({
        open: { $: 'local.deleteOpen' },
        close: { $setLocal: 'deleteOpen', value: false },
        title: { $: options.title },
        body: options.body,
        confirmLabel: 'Delete',
        busyLocal: 'deleting',
        confirm: options.confirm,
      }),
    ],
  });
}
