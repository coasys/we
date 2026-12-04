/**
 * A card for one definition — a flow, a model or a template — the `content: 'definition'` a graph's
 * style rules name. It draws what the `social-dna` seed put on the node: an icon, a name, a note, and
 * the rows (`data.rows`): a model's fields, each with what is worth knowing about it, or a flow's steps
 * as pills in order. A built-in that is only referred to (`data.builtIn`) is marked locked.
 *
 * The seed sizes each card from the same rows, so a line here keeps to the height it allows for.
 */
import { Column, Row } from '@we/components/solid';
import type { SocialDnaRow } from '@we/graph-expanders';
import type { GraphNode } from '@we/graph-protocol';
import { createMemo, For, Show } from 'solid-js';

/** The rows a node carries, or none where it carries nothing readable. */
function rowsOf(node: GraphNode): SocialDnaRow[] {
  const raw = node.data?.rows;
  return typeof raw === 'string' ? (JSON.parse(raw) as SocialDnaRow[]) : [];
}

export function DefinitionCard(props: { node: GraphNode }) {
  const rows = createMemo(() => rowsOf(props.node));
  const note = () => String(props.node.data?.note ?? '');

  return (
    <Column width="100%" gap="200">
      <Row gap="200" ay="center">
        <we-icon name={String(props.node.data?.icon ?? 'cube')} />
        <Column flex="1" minWidth="0">
          <we-text fontWeight="semibold" truncate>
            {props.node.label}
          </we-text>
          <Show when={note()}>
            <we-text color="text-muted" truncate>
              {note()}
            </we-text>
          </Show>
        </Column>
        <Show when={props.node.data?.builtIn}>
          <we-icon name="lock" size="xs" />
        </Show>
      </Row>
      <Show when={rows().length}>
        <Column width="100%" borderTop="1px solid border" pt="100">
          <For each={rows()}>
            {(row) =>
              'steps' in row ? (
                <Row wrap gap="100" ay="center">
                  <For each={row.steps}>
                    {(step) => (
                      <Row gap="100" ay="center" height="34px">
                        <we-badge size="sm" tone={step.final ? 'success' : 'warning'}>
                          {step.label}
                        </we-badge>
                        <Show when={step.next}>
                          <we-icon name="arrow-right" size="xs" />
                        </Show>
                      </Row>
                    )}
                  </For>
                </Row>
              ) : 'more' in row ? (
                <Row ay="center" height="26px">
                  <we-text color="text-muted">+{row.more} more</we-text>
                </Row>
              ) : (
                <Row ax="between" ay="center" gap="200" height="26px">
                  <we-text color={row.driven ? 'warning-text' : undefined} truncate>
                    {row.field}
                  </we-text>
                  <Show when={row.badge}>
                    <we-badge size="xs" tone={row.driven ? 'warning' : undefined}>
                      {row.badge}
                    </we-badge>
                  </Show>
                </Row>
              )
            }
          </For>
        </Column>
      </Show>
    </Column>
  );
}
