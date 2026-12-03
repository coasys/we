/**
 * The `collapse` badge a canvas names while its view collapses cards — see `canvasView` in
 * `@we/graph-expanders` and `CANVAS_VIEW_STYLE` in the template kit.
 *
 * "+N" on a collapsed card, N the cards it hides; a quiet caret on an open card that holds others.
 * Pressing either reports the node's `collapse` action, which the template turns into the address's
 * `collapsed` list. Nothing is drawn on a card that holds nothing.
 */
import type { GraphNode } from '@we/graph-protocol';
import { Show } from 'solid-js';

/** What the badge says: the label, its accessible name, or nothing on a card that holds nothing. */
export function collapseBadgeText(data: Record<string, unknown> | undefined): { text: string; title: string } | null {
  const children = Number(data?.childCount ?? 0);
  const hidden = Number(data?.hiddenCount ?? 0);
  if (data?.collapsed === true || hidden > 0) {
    return { text: `+${hidden}`, title: `Show the ${hidden} card${hidden === 1 ? '' : 's'} inside` };
  }
  if (children > 0) return { text: '–', title: `Collapse the ${children} card${children === 1 ? '' : 's'} inside` };
  return null;
}

export function CollapseBadge(props: { node: GraphNode; act?: (action: string, value?: unknown) => void }) {
  const said = () => collapseBadgeText(props.node.data as Record<string, unknown> | undefined);
  return (
    <Show when={said()}>
      {(it) => (
        <we-button
          class="collapse-badge"
          size="xs"
          variant="subtle"
          label={it().title}
          title={it().title}
          onClick={(event: MouseEvent) => {
            event.stopPropagation();
            props.act?.('collapse');
          }}
        >
          {it().text}
        </we-button>
      )}
    </Show>
  );
}
