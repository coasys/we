/**
 * GENERATED from src/manifest/Role.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/backend-ad4m generate:classes` after changing it.
 */
import { Ad4mModel, Flag, Model, Property } from '@coasys/ad4m';

/**
 * A standing a person can hold across a whole space — admin, moderator, steward, muted.
 *
 * The word {@link InvolvementType} keeps clear of on purpose: an involvement is a part in *one*
 * record (reviewing this task, going to that event), a role is a part in the space itself. Who holds
 * one is a {@link RoleGrant}.
 *
 * ## Named by the community, found by the slug
 *
 * The same split `TaskState` and `InvolvementType` make. `name` is the community's word and can be
 * edited; `slug` is what a grant holds and what a rule names, so a renamed role keeps every grant and
 * every rule that refers to it. Renaming a slug would orphan both, so the slug is not editable.
 *
 * `admin` is the one role the host writes itself, when a space is made: somebody has to administer a
 * shared space, and its creator is that somebody until they say otherwise. Every other role is the
 * community's — a starter can ship the usual ones as ordinary records.
 *
 * The space's `muted` role, where a starter writes one, is not {@link MutedAgent}: a mute somebody
 * keeps for themselves stays theirs and private, and the role is the community's.
 *
 * ## Its look
 *
 * An icon and a colour, as the other vocabulary entities have, so a role reads the same on every
 * member who holds it. Both optional: a role nobody gave one is drawn plainly.
 *
 * ## Why the plain base rather than `WeNode`
 *
 * Vocabulary, like the other vocabulary entities: nobody comments on the existence of "moderator".
 */
@Model({ name: 'Role', namespace: 'we://' })
export class Role extends Ad4mModel {
  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://Role' })
  flag: string = '';

  /** What grants and rules name it by — `moderator`. Lower kebab case, derived from the name, fixed once made. */
  @Property({ through: 'we://slug' })
  slug: string = '';

  /** The community's word for it, as a person reads it. */
  @Property({ through: 'we://name', required: true })
  name: string = '';

  /** What holding it means here — the line a member reads before granting it. */
  @Property({ through: 'we://description' })
  description: string = '';

  /**
   * The glyph a role is drawn with, on a member's pill and its own card: a crown, a shield. Empty
   * means the host's choice (a crown for `admin`, a shield for the rest).
   */
  @Property({ through: 'we://icon' })
  icon: string = '';

  /**
   * Its colour, a palette hue (`teal`) the theme draws as a tint and a text colour, so the roles
   * a member holds can be told apart at a glance. Empty means neutral.
   */
  @Property({ through: 'we://color' })
  color: string = '';
}
