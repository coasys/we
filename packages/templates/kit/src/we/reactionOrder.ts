/**
 * The order a record's reaction types are drawn in, held still while somebody is pressing on them.
 *
 * `signalTypesByUse` orders types by how many people used each, so drawn from use alone the row
 * somebody just pressed moves under their cursor: take a reaction back and its type slides down the
 * list before the pointer has left it. The host holds an order for that (`viewState.reactionOrders`),
 * per record, until the address changes; the two halves here are what a template does with it.
 *
 * - {@link REACTIONS_BY_USE} is the call the row draws, with the held order passed back as `order`.
 *   Before any press there is none, and the order follows use live.
 * - {@link holdThenReact} is the press: hold the order the row is drawn in now, then run the
 *   reaction's own handler. Holding first keeps the pressed type where it is when its count moves.
 */
/** A handler, as a prop holds one: an `$invoke`, an `$if` choosing one, a `$setLocal`. */
type Handler = Record<string, unknown>;

/** The order held for a record, by its id expression: type ids, or no value before any press. */
export const REACTION_ORDER = (recordId: string): string => `viewState.reactionOrders[${recordId}]`;

/**
 * `signalTypesByUse` over a record's reactions, keeping the order held for it. `types`, `signals`
 * and `muted` are expressions; `limit` keeps the first N of the order.
 */
export function REACTIONS_BY_USE(opts: {
  recordId: string;
  types: string;
  signals: string;
  muted: string;
  limit?: number;
}): string {
  return `signalTypesByUse({ types: ${opts.types}, signals: ${opts.signals}, muted: ${opts.muted}${
    opts.limit === undefined ? '' : `, limit: ${opts.limit}`
  }, order: ${REACTION_ORDER(opts.recordId)} })`;
}

/**
 * A reaction's press: hold the order the record's types are drawn in, whole (no `limit`, so a type
 * shown later keeps its place too), then `react` — `ops.core.upsertSignal` or the handler choosing it.
 */
export function holdThenReact(
  opts: { recordId: string; types: string; signals: string; muted: string },
  react: Handler,
): Handler[] {
  return [
    {
      $invoke: 'viewState.holdReactionOrder',
      args: [{ $: opts.recordId }, { $: `${REACTIONS_BY_USE(opts)}.map(t, t.id)` }],
    },
    react,
  ];
}
