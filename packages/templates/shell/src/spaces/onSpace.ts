/**
 * A write to the space a row configures, through its operation: the row's own record is the
 * operation's subject, and the row's dataset where it runs — usually not the space on screen, which
 * only a surface holding every space may name. `params` is the rest of the operation's params, as
 * the inside of an object expression; it may read `event`, since it is the whole argument.
 */
export const onSpace = (operation: string, params: string, extra: Record<string, unknown> = {}) => ({
  $invoke: `ops.core.${operation}`,
  args: [{ $: `{ space: space.recordId, ${params} }` }, { $: '{ space: space.id }' }],
  ...extra,
});
