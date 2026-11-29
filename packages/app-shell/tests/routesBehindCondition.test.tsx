/**
 * A template's routes drawn on one side of a condition — the Coasys shell's `$if` on `?view=canvas`,
 * whose page side is the `$routes` outlet.
 *
 * Leaving the page side unmounts the outlet; moving to another page while it is gone and then coming
 * back must draw the page the address names, not the one that was showing when it was hidden.
 */
import { buildTemplateBag, SPACE_TIER } from '@shared/registries/templateSurface';
import { buildRoutes } from '@solid/utils/buildRoutes';
import { Route, Router, useLocation, useNavigate } from '@solidjs/router';
import { render, waitFor } from '@solidjs/testing-library';
import { solidReactivity } from '@we/reactivity-solid';
import { type SchemaNode, SPACE_ROUTE_DEPTH, SPACE_ROUTE_PATH } from '@we/schema-shared';
import { RenderSchema } from '@we/schema-solid';
import { createEffect, onCleanup, type ParentProps, untrack } from 'solid-js';
import { beforeEach, describe, expect, it } from 'vitest';

import { createBrowserPlatform } from '../src/shared/platform/browser';
import { createRouteStore, type RouteStore } from '../src/shared/stores/RouteStore';

const page = (id: string): SchemaNode => ({ type: 'div', props: { id }, children: [id] });

const template: SchemaNode = {
  type: 'div',
  children: [
    {
      type: '$if',
      props: {
        condition: { $: "navigation.params.view == 'canvas'" },
        then: page('canvas'),
        else: { type: '$routes' },
      },
    },
  ],
  routes: [
    { path: '/', type: 'div', children: [page('home')] },
    { path: '/dna', type: 'div', children: [page('dna')] },
    { path: '/person', type: 'div', children: [page('person')] },
  ] as never,
};

function mount(): RouteStore {
  const routeStore = createRouteStore({ reactivity: solidReactivity, platform: createBrowserPlatform() });
  // The bag a space's template is drawn against, so `routeStore.params` reads as a template reads it.
  const bag = buildTemplateBag({ routeStore } as never, { grants: SPACE_TIER }) as never;
  function Layout(props: ParentProps) {
    const navigate = useNavigate();
    const location = useLocation();
    onCleanup(routeStore.setNavigateFunction(navigate));
    createEffect(() => routeStore.setCurrentPath(location.pathname, location.search));
    // Read once and kept, as the app's template layout does: the router builds a new outlet per read.
    let outlet: { value: unknown } | undefined;
    return RenderSchema({
      node: template,
      stores: bag,
      registry: {},
      context: { $nav: { baseDepth: SPACE_ROUTE_DEPTH } },
      get children() {
        outlet ??= { value: untrack(() => props.children) };
        return outlet.value as never;
      },
    });
  }
  render(() => (
    <Router root={Layout}>
      {buildRoutes(bag, [
        { path: SPACE_ROUTE_PATH, type: 'div', children: [{ type: '$routes' }], routes: template.routes } as never,
      ])}
      <Route path="*" component={() => null} />
    </Router>
  ));
  return routeStore;
}

const go = (url: string) => {
  window.history.pushState(null, '', url);
  window.dispatchEvent(new PopStateEvent('popstate'));
};
const shows = (id: string) =>
  waitFor(() => {
    expect(document.getElementById(id)).not.toBeNull();
  });
const gone = (id: string) =>
  waitFor(() => {
    expect(document.getElementById(id)).toBeNull();
  });

beforeEach(() => window.history.replaceState(null, '', '/space/abc/dna'));

describe('routes on one side of a condition', () => {
  it('draw the page the address names after the other side was shown', async () => {
    mount();
    await shows('dna');

    go('/space/abc/dna?view=canvas');
    await shows('canvas');
    go('/space/abc/person?view=canvas');
    await shows('canvas');

    go('/space/abc/person');
    await shows('person');
    await gone('dna');
  });

  it('follow the address while the page side is showing', async () => {
    mount();
    await shows('dna');
    go('/space/abc/person');
    await shows('person');
    await gone('dna');
  });
});
