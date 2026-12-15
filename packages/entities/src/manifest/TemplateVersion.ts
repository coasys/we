import type { CoreEntityDef } from './defs';

/**
 * One saved version of a view template: the log of how a view became what it is.
 *
 * A `Template` record holds only the latest schema, and its `version` counter says how many saves
 * there were, not what they held. This record keeps what each held, so a view can be read back at
 * any point and put back. One is written on every save of a view, including the save that makes a
 * copy of a built-in view — that first one is where the copy started.
 *
 * Kept in the dataset the template is in: a view of the space is logged in the space, where every
 * member can read the log; a view of one agent's own is logged in their library. **Who and when**
 * are `author` and `createdAt`, which every record carries, so they are not stored twice.
 *
 * Append only. A restore is a new save and so a new version; nothing here is ever rewritten.
 */
export const TemplateVersion: CoreEntityDef = {
  base: 'Ad4mModel',
  entity: {
    flag: { predicate: 'we://flag', value: 'we://template_version' },
    properties: {
      /** The id of the template this is a version of: its `slug`, which is what a template is addressed by. */
      template: { type: 'string', predicate: 'we://version_of_template', default: '' },
      /** The template's `version` counter as this save set it. */
      version: { type: 'number', predicate: 'we://version_number', default: 1 },
      /** The template as saved, as a file, the way `Template.schema` is. Read with `decodeTemplateFile`. */
      schema: { type: 'string', predicate: 'we://version_schema', format: 'file', default: null },
    },
    relations: {},
  },
};
