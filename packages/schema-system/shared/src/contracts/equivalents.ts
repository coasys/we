/**
 * Store members outside every contract that already have a neutral equivalent, and what that is.
 *
 * Each is WE-host-only like every other member outside a contract, and the validator says so; for
 * these it also names what to write instead — a host value (`me`, `currentDataset`), a record read,
 * `record.*`, or a declared operation (`ops.core.<name>`), which every host provides.
 *
 * **An equivalent does everything the member does.** The same writes, and the same work the host does
 * after them, at the same time. Most store actions with an operation of the same name are not
 * equivalents yet, because the action does more than the operation:
 *
 * - it asks first — `moveCardToColumn` and `addTaskToColumn` ask the task workflow for agreement and
 *   write only once it is given, where `ops.core.moveCard` writes at once;
 * - it supplies what only the host knows — the modules and sections a space has before it decides
 *   (`setModuleEnabled`, `setViewEnabled`, `reorderViews`), a connection's derived key
 *   (`rekeyConnection`), a field's kind (`updateRecordField`);
 * - it does the host's follow-on work — the spaces list for a space not on screen
 *   (`updateSpaceMeta`, `setSpaceModuleSetting`), the listing in the discovery space
 *   (`updateSpaceMeta`), the space's own board gaining a column and interpretation learning the new
 *   state (`createTaskState`), reading again a vocabulary nothing follows live (the task-state and
 *   involvement-kind admin), the canvas's undo history (`deleteRecords`);
 * - or it is not destructive where its operation is — `setInvolvement`'s untick, `removeBoardColumn` —
 *   or takes what a template holds rather than what the operation takes (`createPost`, the composer's
 *   document), or reaches a board no anchor names (`openBoardFor`);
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
