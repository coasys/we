import { render } from '@solidjs/testing-library';
import type { SchemaNode } from '@we/schema-shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RenderSchema } from '../src/SchemaRenderer';
import type { ComponentRegistry } from '../src/types';

/** A stand-in for the browser's observer: the test says when each target is on the line. */
const observers: { target: Element; callback: IntersectionObserverCallback; options?: IntersectionObserverInit }[] = [];
class FakeObserver {
  constructor(
    private callback: IntersectionObserverCallback,
    private options?: IntersectionObserverInit,
  ) {}
  observe(target: Element) {
    observers.push({ target, callback: this.callback, options: this.options });
  }
  disconnect() {
    for (let i = observers.length - 1; i >= 0; i--) if (observers[i].callback === this.callback) observers.splice(i, 1);
  }
}
const cross = (target: Element, isIntersecting: boolean) => {
  for (const o of observers.filter((x) => x.target === target))
    o.callback([{ isIntersecting, target } as IntersectionObserverEntry], {} as IntersectionObserver);
};

const registry: ComponentRegistry = {
  Section: (props: { children?: unknown; 'data-name'?: string }) => (
    <section data-name={props['data-name']}>{props.children as never}</section>
  ),
};

describe('onInView / onOutOfView', () => {
  beforeEach(() => vi.stubGlobal('IntersectionObserver', FakeObserver));
  afterEach(() => {
    vi.unstubAllGlobals();
    observers.length = 0;
  });

  it('tells a node when it reaches the reading line and when it leaves, once each', () => {
    const seen: string[] = [];
    const stores = { page: { mark: (what: string) => seen.push(what) } };
    const node: SchemaNode = {
      type: 'Section',
      props: {
        'data-name': 'networks',
        onInView: { $invoke: 'page.mark', args: ['in'] },
        onOutOfView: { $invoke: 'page.mark', args: ['out'] },
      },
    };
    const { container } = render(() => <RenderSchema node={node} stores={stores} registry={registry} />);
    const section = container.querySelector('section')!;
    expect(observers.map((o) => o.target)).toEqual([section]);
    // A line two-fifths of the way down the viewport.
    expect(observers[0].options?.rootMargin).toBe('-40% 0px -59.8% 0px');

    cross(section, false); // starts off the line: nothing to say
    cross(section, true);
    cross(section, true); // still on it
    cross(section, false);
    expect(seen).toEqual(['in', 'out']);
  });

  it('watches nothing for a node that asks for neither', () => {
    render(() => <RenderSchema node={{ type: 'Section', props: {} }} stores={{}} registry={registry} />);
    expect(observers).toEqual([]);
  });

  it('stops watching when the node goes', () => {
    const node: SchemaNode = { type: 'Section', props: { onInView: { $invoke: 'page.mark', args: ['in'] } } };
    const { unmount } = render(() => (
      <RenderSchema node={node} stores={{ page: { mark: () => {} } }} registry={registry} />
    ));
    expect(observers).toHaveLength(1);
    unmount();
    expect(observers).toHaveLength(0);
  });
});
