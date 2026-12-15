/**
 * `$page` — a template's routes drawn at a path, under an address of their own.
 *
 * The page's `navigation` is its own: the params and segments of its address, and `navigate` and
 * `setParam` that move it and nothing else. The window's address stays where it was, and
 * `navigation.spacePath` is the space's from inside the page.
 */
import { provideTemplatePages } from '@shared/registries/templateBag';
import { buildTemplateBag, SPACE_TIER } from '@shared/registries/templateSurface';
import type { ShellRouteStore } from '@shared/stores/ShellRouteStore';
import { render, waitFor } from '@solidjs/testing-library';
import { type RouteSchema, SPACE_ROUTE_PATH } from '@we/schema-shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { pageAddress, PageOutlet } from '../src/frameworks/solid/components/PageOutlet';

/** A page that says, in attributes, what its `navigation` reads. */
const reading = (id: string) => ({
  type: 'div',
  props: {
    id,
    'data-segment': { $: "navigation.templateSegments[0] ?? ''" },
    'data-flow': { $: "navigation.params.flow ?? ''" },
    'data-card': { $: "navigation.params.card ?? ''" },
    'data-space': { $: 'navigation.spacePath' },
  },
});

const routes = [
  {
    path: SPACE_ROUTE_PATH,
    children: [{ type: '$routes' }],
    routes: [
      { path: '/calls', ...reading('calls') },
      { path: '/workflows', ...reading('flows') },
      { path: '/people', ...reading('people') },
    ],
  },
] as unknown as RouteSchema[];

describe('pageAddress', () => {
  it('is the path, with the query’s entries after it', () => {
    expect(pageAddress('/space/abc/calls', undefined)).toBe('/space/abc/calls');
    expect(pageAddress('/space/abc/workflows', { flow: 'review', card: '' })).toBe('/space/abc/workflows?flow=review');
    // An id with characters of its own is encoded, not pasted.
    expect(pageAddress('/space/abc/workflows', { flow: 'a&b=c' })).toBe('/space/abc/workflows?flow=a%26b%3Dc');
    expect(pageAddress(undefined, undefined)).toBe('/');
  });
});

describe('$page', () => {
  let takeBack: (() => void) | undefined;
  let scoped: ShellRouteStore | undefined;
  const release = vi.fn();
  const lend = () => {
    takeBack = provideTemplatePages({
      routes: () => routes,
      bag: (routeStore) => {
        scoped = routeStore as unknown as ShellRouteStore;
        return buildTemplateBag({ routeStore, spaceStore: { spacePath: '/space/abc' } } as never, {
          grants: SPACE_TIER,
        }) as never;
      },
      release,
    });
  };
  const attr = (id: string, name: string) => document.getElementById(id)?.getAttribute(name);
  const shows = (id: string) =>
    waitFor(() => {
      expect(document.getElementById(id)).not.toBeNull();
    });

  beforeEach(() => {
    window.history.replaceState(null, '', '/space/abc/people');
    release.mockClear();
    lend();
  });
  afterEach(() => {
    takeBack?.();
    scoped = undefined;
  });

  it('draws the route at its path, reading the address it opened at', async () => {
    render(() => <PageOutlet path="/space/abc/workflows" query={{ flow: 'review' }} />);
    await shows('flows');
    expect(attr('flows', 'data-segment')).toBe('workflows');
    expect(attr('flows', 'data-flow')).toBe('review');
    // The space's path, as the main view reads it.
    expect(attr('flows', 'data-space')).toBe('/space/abc');
  });

  it('moves on its own: navigate and setParam change the page, not the window', async () => {
    render(() => <PageOutlet path="/space/abc/calls" />);
    await shows('calls');

    scoped!.navigate('/space/abc/workflows', { query: { flow: 'review' } });
    await shows('flows');
    expect(attr('flows', 'data-flow')).toBe('review');

    scoped!.setParam('card', 'r1');
    await waitFor(() => expect(attr('flows', 'data-card')).toBe('r1'));

    // The window's own address, and so the main view, was never touched.
    expect(window.location.pathname).toBe('/space/abc/people');
    expect(window.location.search).toBe('');
  });

  it('keeps two pages apart, each with its own address', async () => {
    render(() => (
      <>
        <div id="one">
          <PageOutlet path="/space/abc/calls" />
        </div>
        <div id="two">
          <PageOutlet path="/space/abc/workflows" query={{ flow: 'x' }} />
        </div>
      </>
    ));
    await waitFor(() => {
      expect(document.querySelector('#one #calls')).not.toBeNull();
      expect(document.querySelector('#two #flows')).not.toBeNull();
    });
    expect(document.querySelector('#two #flows')?.getAttribute('data-flow')).toBe('x');
    expect(document.querySelector('#one #calls')?.getAttribute('data-flow')).toBe('');
  });

  it('gives back what the template lent it when it goes', async () => {
    const view = render(() => <PageOutlet path="/space/abc/calls" />);
    await shows('calls');
    expect(release).not.toHaveBeenCalled();
    view.unmount();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('draws nothing where no template is mounted', () => {
    takeBack?.();
    takeBack = undefined;
    const view = render(() => <PageOutlet path="/space/abc/calls" />);
    expect(view.container.innerHTML).toBe('');
  });
});
