/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * A compacted template renders exactly what it rendered before it was compacted.
 *
 * `compactDefinitions` lifts a repeated shape into `$defs` and leaves a `$ref` behind; the point
 * of the exercise is that nothing downstream can tell. The unit tests next to the pass assert the
 * tree round-trips, which is necessary and not sufficient — it says the data is recoverable, not
 * that the renderer recovers it. This renders both forms and compares the DOM.
 *
 * It matters that the comparison is against the SAME tree rather than against expected markup: a
 * test written as "the compacted one produces this HTML" would pass just as happily if compaction
 * and the renderer were wrong in the same direction.
 */
import { render } from '@solidjs/testing-library';
import type { SchemaNode } from '@we/schema-shared';
import { compactDefinitions } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { RenderSchema } from '../src/SchemaRenderer';
import type { ComponentRegistry } from '../src/types';

const Stack = (p: any) => <div class="stack">{p.children}</div>;
const registry: ComponentRegistry = { Stack };

const draw = (node: SchemaNode) => render(() => RenderSchema({ node, stores: {} as any, registry }) as any);

/**
 * What a tree draws, without the ids its wrappers carry: compaction gives a shape and its uses ids
 * the plain tree never had, and an id is which node it is, not what is drawn.
 */
const drawn = (node: SchemaNode) => draw(node).container.innerHTML.replace(/ data-we-node-id="[^"]*"/g, '');

/** Big enough to clear the hoisting threshold, so the fixtures exercise the real default. */
const panel = (title: string): SchemaNode => ({
  type: 'Stack',
  props: { gap: '300', p: '400', bg: 'surface', r: 'surface', width: '100%', minHeight: '40px' },
  children: [
    { type: 'Stack', props: { ay: 'center', gap: '200' }, children: [title] },
    { type: 'Stack', props: { color: 'text-muted', variant: 'footnote' }, children: ['A line of supporting text.'] },
  ],
});

describe('rendering a template that carries definitions', () => {
  it('draws what the uncompacted tree draws', () => {
    const plain: SchemaNode = { type: 'Stack', children: [panel('Same'), panel('Same'), panel('Same')] };
    const { schema, hoisted } = compactDefinitions(plain);
    expect(hoisted).toBe(1); // Otherwise the comparison below proves nothing.

    expect(drawn(schema)).toBe(drawn(plain));
  });

  it('draws definitions that reference other definitions', () => {
    const inner = panel('Shared');
    const group = (): SchemaNode => ({ type: 'Stack', props: { gap: '400' }, children: [inner, inner] });
    const plain: SchemaNode = { type: 'Stack', children: [group(), group()] };
    const { schema, hoisted } = compactDefinitions(plain);
    expect(hoisted).toBeGreaterThan(1);

    expect(drawn(schema)).toBe(drawn(plain));
  });

  it('draws a shape referenced from inside a control-flow branch', () => {
    // `$if` holds its branches in props rather than children, which is a different edge of the
    // walk — and the one a shell's bulk actually hangs off.
    const plain: SchemaNode = {
      type: 'Stack',
      children: [
        { type: '$if', props: { condition: { $: 'true' }, then: panel('Branch'), else: panel('Branch') } },
        panel('Branch'),
      ],
    };
    const { schema, hoisted } = compactDefinitions(plain);
    expect(hoisted).toBe(1);

    expect(drawn(schema)).toBe(drawn(plain));
  });
});

describe('the node a pass is given', () => {
  /*
    A host may hand a pass its node through a getter that builds it — a live copy of the template,
    with a store and an effect of its own. Read more than once, each read built another copy, and
    every one but the drawn one went on following the template for the life of the pass.
  */
  it('is read once', () => {
    let reads = 0;
    const node: SchemaNode = { type: 'Stack', children: ['Once'] };
    const { container } = render(
      () =>
        RenderSchema({
          get node() {
            reads += 1;
            return node;
          },
          stores: {} as any,
          registry,
        }) as any,
    );
    expect(container.textContent).toBe('Once');
    expect(reads).toBe(1);
  });
});
