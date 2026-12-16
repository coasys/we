/**
 * GENERATED from src/manifest/RoleGrant.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/backend-ad4m generate:classes` after changing it.
 */
import { Ad4mModel, Flag, Model, Property } from '@coasys/ad4m';

/**
 * One person holding one {@link Role} in this space.
 *
 * A record rather than a list on the role, for {@link Involvement}'s reason: a grant is attributed and
 * dated — "Ana made Ben a moderator on Tuesday" is most of what it is worth — and two admins granting
 * two people at once are two independent writes rather than a read-modify-write of one list. Who
 * granted it and when come from the base: its author and its creation time.
 *
 * ## A person, not a key
 *
 * `agent` names the person the role is granted to, and it is compared as a person: a grant covers
 * every device somebody speaks from, including ones they add later, and a device somebody has revoked
 * stops speaking for them. Where a backend cannot tell a person from the key that signs for them, the
 * two are the same — see `PersonPort` in `@we/backend-shared`.
 *
 * ## Taking a role away
 *
 * By a {@link RoleRevocation} naming the grant, never by changing or deleting the grant. Both are
 * append-only: once written, neither is edited or removed. The space's policy is judged by who held
 * which role when each version of it was written — a version an admin wrote stays in force after
 * they step down — and that history is the grants and revocations as they were written. A grant was
 * held from when it was made until the earliest revocation naming it.
 *
 * A field on the grant marking it revoked was what this replaced, and it could be erased: setting the
 * field takes away the value it held, so a second write of it (anybody's) took the admin's revoke
 * with it, and the grant counted as held again.
 *
 * ## Why the plain base rather than `WeNode`
 *
 * `Involvement`'s answer: a claim about a pair, one of many per role, with its attribution on the
 * base. A conversation about why somebody is a moderator belongs somewhere people can find it, not
 * on the grant.
 */
@Model({ name: 'RoleGrant', namespace: 'we://' })
export class RoleGrant extends Ad4mModel {
  /** Append-only: once written, a record of this type is never edited or deleted. */
  static readonly appendOnly = true;

  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://RoleGrant' })
  flag: string = '';

  /** The {@link Role.slug} granted. An unknown slug is a grant of a role the space does not describe, shown by its slug. */
  @Property({ through: 'we://granted_role', required: true })
  role: string = '';

  /** The person it is granted to, as their identifier. Profiles resolve separately, as every DID in WE does. */
  @Property({ through: 'we://granted_to', required: true })
  agent: string = '';
}
