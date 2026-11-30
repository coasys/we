/**
 * Store members outside every contract that already have a neutral equivalent, and what that is.
 *
 * Each is WE-host-only like every other member outside a contract, and the validator says so; for
 * these it also names what to write instead — a host value (`me`, `currentDataset`), a record read,
 * `record.*`, or a declared operation (`ops.core.<name>`), which every host provides.
 *
 * **An equivalent does everything the member does.** The same writes, and the same work the host does
 * after them, at the same time. The host's work around an operation — what only the host knows before
 * it runs, what it does once it lands — is registered against the operation and runs whoever invokes
 * it, so an action whose whole job that was is not a member at all: Settings, the vocabularies and a
 * template's key invoke the space's settings and vocabulary operations directly. A store action with
 * an operation of the same name that remains is not an equivalent yet, because the action does more
 * than the operation:
 *
 * - it supplies what only the host knows about the call itself — a connection's derived key
 *   (`rekeyConnection`), a field's kind (`updateRecordField`);
 * - it does follow-on work that is not the operation's — the canvas's undo history (`deleteRecords`);
 * - or it takes what a template holds rather than what the operation takes;
 * - or a read the operation's replacement answers later or in another order: the space's root
 *   collection, which the store seeds at first paint, and the task states and kinds of involvement,
 *   which the store orders and normalises and a `$query` does not.
 *
 * Those make their way here when the operation or the contract keeps the rule, not before, so the
 * validator never points at something that drops behaviour. A member leaves this list when templates
 * stop using it and it leaves the surface.
 *
 * An operation takes its params as one object where the store action took positional arguments, so
 * moving a call is a rewrite of its `args`, not a rename.
 */
export const HOST_ONLY_EQUIVALENTS: Readonly<Record<string, string>> = {
  // Host values every template has.
  'datasetStore.currentDataset': 'currentDataset',

  // Writes that are declared operations, and nothing more.
  'spaceStore.setWorkflowArchived': 'ops.core.setWorkflowArchived',
};
