import { buildLayoutStyles, surfaceStyles } from '@we/schema-shared';
import { For, untrack } from 'solid-js';

import { createSurface } from './createSurface';
import type { RendererOutput, SchemaNode } from './types';

/**
 * How a surface fills what it was given.
 *
 * Three of the four host sites replace a `Column`, so this reproduces one. A template places and
 * sizes it with the design-system props a `Column` takes (`flex`, `width`, `gap`, `p`…), and `styles`
 * is merged over the lot.
 */
const FILL: Record<string, string> = {
  display: 'flex',
  'flex-direction': 'column',
  width: '100%',
  height: '100%',
  'min-width': '0',
  'min-height': '0',
};

/**
 * `$surface` — a box the content inside it can measure itself against.
 *
 * One box, plus a sentinel that takes up no room. An element cannot query itself — `@container`
 * matches descendants of a container, never the container — so the tier has to land on something
 * inside, and that something is a zero-size out-of-flow div rather than a `display: contents`
 * wrapper, which Firefox declines to evaluate container queries for at all. Children render
 * directly in the surface, so dropping one of these into a tree rearranges nothing.
 *
 * The tier is decided by CSS and read back rather than computed here; see `createSurface` and
 * `@we/design-utils`' surface module for why that distinction matters at the boundaries.
 *
 * Nesting is meaningful and needs nothing special: the container is named, so an inner surface
 * shadows an outer one for the CSS rules `*UpProps` compiles to, and `as` names the context key so
 * a template can still address both.
 */
export function SurfaceRenderer(props: {
  node: SchemaNode;
  context: Record<string, unknown>;
  renderNode: (node: SchemaNode, context: Record<string, unknown>) => RendererOutput;
}): RendererOutput {
  // A mounted node and its context are fixed for the renderer's life; see `renderChildren`.
  const as = untrack(() => props.node.props?.as);
  const asKey = typeof as === 'string' ? as : 'surface';
  const { surface, outerRef, tierRef, outerAttrs, tierAttrs } = createSurface();

  const childContext = { ...untrack(() => props.context), [asKey]: surface };
  // Its design-system props as a Column draws them: literal values only, as the rest of its props are
  // read once (a surface is not re-laid-out by data).
  const own = untrack(() => props.node.props ?? {}) as Record<string, unknown>;
  const dsProps = Object.fromEntries(
    Object.entries(own).filter(
      ([key, value]) => key !== 'as' && key !== 'styles' && (typeof value !== 'object' || value === null),
    ),
  );
  const style = {
    ...FILL,
    ...(Object.keys(dsProps).length ? buildLayoutStyles(dsProps, 'column') : {}),
    ...surfaceStyles(),
    ...((untrack(() => props.node.props?.styles) as Record<string, string>) ?? {}),
  };

  return (
    <div {...outerAttrs} style={style} ref={outerRef}>
      <div {...tierAttrs} ref={tierRef} />
      <For each={props.node.children as SchemaNode[] | undefined}>
        {(child) => props.renderNode(child, childContext)}
      </For>
    </div>
  );
}
