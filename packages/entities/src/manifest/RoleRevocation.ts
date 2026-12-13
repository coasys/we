import type { CoreEntityDef } from './defs';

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
export const RoleRevocation: CoreEntityDef = {
  base: 'Ad4mModel',
  entity: {
    flag: { predicate: 'we://flag', value: 'we://role_revocation' },
    appendOnly: true,
    properties: {
      /** The {@link RoleGrant} taken back, by its id. */
      grant: { type: 'string', predicate: 'we://revoked_grant', required: true, default: '' },
    },
    relations: {},
  },
};
