/**
 * The part a preview draws (`TemplatePreview`): one node of a template, carrying what that template
 * asks for at its root that the page on screen does not.
 */
import { findNodeById, type SchemaNode } from '@we/schema-shared';

type Fields = Record<string, unknown>;

/**
 * The part to draw, carrying what the template asks for at its root that the page does not: a query
 * the page lacks or asks differently, and local state it does not hold (never one kept between visits
 * or in the address, which the preview has no business writing).
 */
export function previewPart(
  template: SchemaNode,
  nodeId: string | undefined,
  page: SchemaNode | undefined,
): SchemaNode | undefined {
  // No node named: the whole of it, as it is.
  const found = nodeId === undefined ? { node: template } : findNodeById(template, nodeId);
  if (!found) return undefined;
  const node = found.node;
  const root = template as SchemaNode & { $queries?: Fields; $localState?: Fields };
  const onPage = (page ?? {}) as { $queries?: Fields; $localState?: Fields };
  const queries = Object.fromEntries(
    Object.entries(root.$queries ?? {}).filter(
      ([name, query]) => JSON.stringify(onPage.$queries?.[name]) !== JSON.stringify(query),
    ),
  );
  const state = Object.fromEntries(
    Object.entries(root.$localState ?? {})
      .filter(([name]) => !(name in (onPage.$localState ?? {})))
      .filter(([, field]) => !(field && typeof field === 'object' && ('persist' in field || 'syncParam' in field))),
  );
  if (node === template || (!Object.keys(queries).length && !Object.keys(state).length)) return node;
  const own = node as SchemaNode & { $queries?: Fields; $localState?: Fields };
  return {
    ...node,
    ...(Object.keys(queries).length ? { $queries: { ...queries, ...own.$queries } } : {}),
    ...(Object.keys(state).length ? { $localState: { ...state, ...own.$localState } } : {}),
  };
}
