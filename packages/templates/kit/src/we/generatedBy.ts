/**
 * The run that made a record, as an expression: its id, or no value for what a person made.
 *
 * A record's `generatedBy` is a relation to the run that wrote it — a transcribed line, a record an
 * extraction pass or an agent made, a reply in the editor's chat. A query that includes it hands over
 * the run as a record; one that does not hands over its id. This reads either, so a fragment need
 * not know which the query it sits under asked for, and it is a plain field read: nothing the host
 * has to lend.
 *
 * Parenthesised, so it can stand inside `||`, `&&` or a condition as one operand.
 */
export const GENERATED_BY = (record: string): string => `(${record}.generatedBy.id ?? ${record}.generatedBy)`;
