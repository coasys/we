/**
 * GENERATED from src/manifest/TemplateVersion.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/backend-ad4m generate:classes` after changing it.
 */
import { Ad4mModel, Flag, Model, Property } from '@coasys/ad4m';
import { FILE_STORAGE_LANGUAGE } from '@we/entities';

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
@Model({ name: 'TemplateVersion', namespace: 'we://' })
export class TemplateVersion extends Ad4mModel {
  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://TemplateVersion' })
  flag: string = '';

  /** The id of the template this is a version of: its `slug`, which is what a template is addressed by. */
  @Property({ through: 'we://version_of_template' })
  template: string = '';

  /** The template's `version` counter as this save set it. */
  @Property({ through: 'we://version_number', datatype: 'http://www.w3.org/2001/XMLSchema#decimal' })
  version: number = 1;

  /** The template as saved, as a file, the way `Template.schema` is. Read with `decodeTemplateFile`. */
  @Property({ through: 'we://version_schema', resolveLanguage: FILE_STORAGE_LANGUAGE })
  schema: string | null = null;
}
