/**
 * A template with keepAlive routes, drawn through the bag a space template is really handed.
 *
 * Mounted as `TemplateProvider` mounts one: the routes built by `buildRoutes` from the space-tier
 * bag over a real route store, under the space prefix, with the root layout lending the router to
 * the store. The bag is the point. Route tests that hand the renderer a hand-made `{ navigation,
 * routeStore }` pass whichever name the code reads, which is how a keepAlive route reading
 * `routeStore.segments` — gone from the bag once the address became the navigation contract's —
 * threw in every space showing the globe, and no test saw it.
 */
import { buildTemplateBag, SPACE_TIER } from '@shared/registries/templateSurface';
import { buildRoutes } from '@solid/utils/buildRoutes';
import { Route, Router, useLocation, useNavigate } from '@solidjs/router';
import { render, waitFor } from '@solidjs/testing-library';
import { solidReactivity } from '@we/reactivity-solid';
import { SPACE_ROUTE_DEPTH, SPACE_ROUTE_PATH } from '@we/schema-shared';
import { RenderSchema } from '@we/schema-solid';
import { createEffect, onCleanup, type ParentProps } from 'solid-js';
import { beforeEach, describe, expect, it } from 'vitest';

import { createBrowserPlatform } from '../src/shared/platform/browser';
import { createRouteStore, type RouteStore } from '../src/shared/stores/RouteStore';

const section = (id: string) => ({ type: 'div', props: { id }, children: [id] });

/** A space's sections: two ordinary ones and one kept alive, the way the globe view is. */
const routes = [
  { path: '/cards', ...section('cards') },
  { path: '/boards', ...section('boards') },
  { path: '/globe', keepAlive: true, ...section('globe') },
];

function mount(): RouteStore {
  const routeStore = createRouteStore({ reactivity: solidReactivity, platform: createBrowserPlatform() });
  const bag = buildTemplateBag({ routeStore } as never, { grants: SPACE_TIER }) as never;
  function Layout(props: ParentProps) {
    const navigate = useNavigate();
    const location = useLocation();
    onCleanup(routeStore.setNavigateFunction(navigate));
    createEffect(() => routeStore.setCurrentPath(location.pathname, location.search));
    return (
      <RenderSchema
        node={{ type: 'div', children: [{ type: '$routes' }] }}
        stores={bag}
        registry={{}}
        context={{ $nav: { baseDepth: SPACE_ROUTE_DEPTH } }}
        children={props.children as never}
      />
    );
  }
  render(() => (
    <Router root={Layout}>
      {buildRoutes(bag, [{ path: SPACE_ROUTE_PATH, type: 'div', children: [{ type: '$routes' }], routes } as never])}
      <Route path="*" component={() => null} />
    </Router>
  ));
  return routeStore;
}

/** Whether the element is drawn: present, and inside no box hidden with `display: none`. */
const visible = (id: string) => {
  const el = document.getElementById(id);
  return !!el && !el.closest('[style*="display: none"]');
};

beforeEach(() => window.history.replaceState(null, '', '/space/abc/cards'));

describe('a template with keepAlive routes', () => {
  it('draws the section the address names, and keeps the kept-alive one hidden until it is chosen', async () => {
    const routeStore = mount();
    await waitFor(() => expect(document.getElementById('cards')).not.toBeNull());
    // Kept alive: mounted from the start, hidden while another section is on screen.
    expect(document.getElementById('globe')).not.toBeNull();
    expect(visible('globe')).toBe(false);

    routeStore.navigate('/space/abc/globe');
    await waitFor(() => expect(visible('globe')).toBe(true));
    expect(document.getElementById('cards')).toBeNull();

    routeStore.navigate('/space/abc/boards');
    await waitFor(() => expect(document.getElementById('boards')).not.toBeNull());
    expect(visible('globe')).toBe(false);
  });
});
