/**
 * Whose a perspective is, as far as this client shows it.
 *
 * On a node that hosts other people, the executor lists every perspective to the operator: its own
 * and each hosted user's. Shown as datasets, a hosted user's neighbourhood would sit in the
 * operator's spaces as if it were theirs. Until the executor scopes `perspective.all` to the caller,
 * the client keeps to the perspectives that are the agent's own: those with no owners (a single-user
 * node, or one made before owners were recorded) and those whose owners name this agent.
 *
 * With no DID to compare against (the agent could not be read), nothing is hidden: the list is what
 * it was before this filter, rather than empty.
 */
export function isOwnPerspective(owners: readonly string[] | null | undefined, ownDid: string | null): boolean {
  if (!ownDid) return true;
  if (!owners || owners.length === 0) return true;
  return owners.includes(ownDid);
}
