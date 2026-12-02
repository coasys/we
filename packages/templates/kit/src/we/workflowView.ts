/**
 * One workflow, as the `workflows` contract draws it, and a record's moves through it.
 *
 * The contract holds every workflow the space has not put away, by name, so which one a page shows is
 * the page's own state — usually a local mirrored in the address (`local.flow`), which a link from a
 * card or a row elsewhere sets. Each helper answers an expression to read, with `name` and `record`
 * themselves expressions.
 */

/** The workflow `name` names: its definition, its steps and the records going through it. Absent until read. */
export const WORKFLOW = (name: string): string => `workflows.details[${name}]`;

/**
 * The same workflow laid out as lanes, for drawing — `workflowLanes` (the `requirements` catalog) over
 * its definition and its steps' words: `.lanes`, `.exceptions`, `.fits`, `.rule`.
 */
export const WORKFLOW_LANES = (name: string): string =>
  `workflowLanes({ definition: ${WORKFLOW(name)}.definition, steps: ${WORKFLOW(name)}.steps })`;

/**
 * The moves `record` has made in the workflow `name` names, oldest first — absent until
 * `workflows.loadMoves` has been asked for them.
 */
export const WORKFLOW_MOVES = (name: string, record: string): string => `workflows.moves[${name}][${record}]`;
