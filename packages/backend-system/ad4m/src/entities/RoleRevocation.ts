/**
 * GENERATED from src/manifest/RoleRevocation.ts — do not edit here.
 *
 * The manifest module is the source of truth: its schema, hints and prose. Rebuild with
 * `pnpm --filter @we/backend-ad4m generate:classes` after changing it.
 */
import { Ad4mModel, Flag, Model, Property } from '@coasys/ad4m';

/**
 * A {@link RoleGrant} taken back.
 *
 * Its own record rather than a field on the grant, so that taking a role away adds to the space's
 * history instead of rewriting it. Both records are append-only: once written, neither is edited or
 * deleted, so nobody's later write can erase a revocation and give the role back. Who took the role
 * away and when come from the base: its author and its creation time. A grant was held from when it
 * was made until the earliest revocation naming it; a second revocation of the same grant changes
 * nothing.
 *
 * Taking a role away is the governance action `RoleRevocation.create`, kept to admins in every preset
 * and reached by no wildcard, as handing one out is.
 *
 * ## Why the plain base rather than `WeNode`
 *
 * {@link RoleGrant}'s answer: a claim about a grant, with its attribution on the base.
 */
@Model({ name: 'RoleRevocation', namespace: 'we://' })
export class RoleRevocation extends Ad4mModel {
  /** Append-only: once written, a record of this type is never edited or deleted. */
  static readonly appendOnly = true;

  @Flag({ through: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', value: 'we://RoleRevocation' })
  flag: string = '';

  /** The {@link RoleGrant} taken back, by its id. */
  @Property({ through: 'we://revoked_grant', required: true })
  grant: string = '';
}
