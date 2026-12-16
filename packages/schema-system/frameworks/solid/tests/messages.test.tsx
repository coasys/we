/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * A template's `meta.messages` reach `t()` through the pass that draws its root, lexically: a pass
 * drawn inside it with the same bag (a route body, a panel) reads the same tables, and a pass with
 * another author's bag reads none. See `docs/spec/template/messages.md`.
 */
import { render } from '@solidjs/testing-library';
import type { SchemaNode } from '@we/schema-shared';
import { type MessageScope, translate } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { RenderSchema } from '../src/SchemaRenderer';
import type { ComponentRegistry } from '../src/types';

const bagOf = () => ({
  $sources: {
    t: (options: unknown, site?: { messages?: MessageScope }) => translate(options, site?.messages, ['cy']),
  },
});

const said = (key: string): SchemaNode => ({ type: 'Line', children: [{ $: `t({ key: '${key}' })` }] as any });

const template = (children: SchemaNode[]): SchemaNode =>
  ({
    meta: {
      name: 'T',
      description: '',
      icon: '',
      language: 'en',
      messages: { en: { hello: 'Hello', bye: 'Bye' }, cy: { hello: 'Helo' } },
    },
    type: 'Stack',
    children,
  }) as any;

describe('a template’s messages', () => {
  it('are read by t() in the template, in the viewer’s language, falling back to the template’s own', () => {
    const registry: ComponentRegistry = {
      Stack: (p: any) => <div>{p.children}</div>,
      Line: (p: any) => <p>{p.children}</p>,
    };
    const { container } = render(
      () => RenderSchema({ node: template([said('hello'), said('bye')]), stores: bagOf() as any, registry }) as any,
    );
    expect([...container.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['Helo', 'Bye']);
  });

  it('reach a pass drawn inside with the same bag, and not one drawn with another', () => {
    const bag = bagOf();
    const stranger = bagOf();
    const registry: ComponentRegistry = {
      Stack: (p: any) => <div>{p.children}</div>,
      Line: (p: any) => <p>{p.children}</p>,
      // A host component drawing a pass of its own, as a route outlet or a panel body does.
      Inner: (p: any) =>
        RenderSchema({ node: said('hello'), stores: (p.own ? bag : stranger) as any, registry }) as any,
    };
    const { container } = render(
      () =>
        RenderSchema({
          node: template([
            { type: 'Inner', props: { own: true } } as any,
            { type: 'Inner', props: { own: false } } as any,
          ]),
          stores: bag as any,
          registry,
        }) as any,
    );
    expect([...container.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['Helo', 'hello']);
  });
});
