/**
 * Runs one handler as it is drawn and another as it goes, and draws nothing: how a schema holds
 * something open (a store's watch) for exactly as long as a part of it is on screen, whatever took it
 * away — a press, a breakpoint, a closing panel.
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
