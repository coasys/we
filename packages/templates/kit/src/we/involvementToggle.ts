/**
 * Putting somebody on a record, or taking them off — the handler every "who is on this" control runs.
 *
 * Two operations, chosen by who it is. The viewer's own part goes through `core.setOwnInvolvement`,
 * which only ever takes back what the viewer gave, so it is never asked about: "I'm on it" and "I'm off
 * it" are most of what anybody presses. Anybody else's goes through `core.setInvolvement`, which can
 * take away a part another member gave them, so the host confirms it first.
 *
 * Each argument is an expression, read when the handler fires: `agent` and `on` usually read `arg`,
 * the menu entry pressed. The viewer is any DID that is them, so the entry for a person on two
 * devices is their own whichever DID it carries.
 */
export function involvementToggle(node: string, agent: string, kind: string, on: string): Record<string, unknown> {
  return {
    $if: {
      condition: { $: `${agent} in identity.ownDids` },
      then: {
        $invoke: 'ops.core.setOwnInvolvement',
        args: [{ $: `{ node: ${node}, kind: ${kind}, on: ${on} }` }],
      },
      else: {
        $invoke: 'ops.core.setInvolvement',
        args: [{ $: `{ node: ${node}, agent: ${agent}, kind: ${kind}, on: ${on} }` }],
      },
    },
  };
}
