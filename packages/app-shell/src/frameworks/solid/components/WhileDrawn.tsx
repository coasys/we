/**
 * Runs one handler as it is mounted and another as it is disposed, and draws nothing: how a schema
 * holds something open (a store's watch) for as long as a part of it exists, whatever takes it away —
 * a press, a breakpoint, a closing panel.
 *
 * Mounted is not visible. A folded or covered panel keeps its content mounted, so nothing here runs
 * as it goes out of sight; whoever works only for somebody looking has to check that separately (see
 * "Hidden is not unmounted" in `docs/architecture/chrome-and-panels.md`).
 *
 * Only in the chrome registry. Its handlers run with nobody having pressed anything, so the actions
 * they name are `ambient` ones, and a template that is not WE's own has no way to place it.
 */
import { onCleanup, onMount } from 'solid-js';

export interface WhileDrawnProps {
  onDrawn?: () => void;
  onGone?: () => void;
}

export default function WhileDrawn(props: WhileDrawnProps) {
  onMount(() => props.onDrawn?.());
  onCleanup(() => props.onGone?.());
  return null;
}
