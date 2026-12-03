/**
 * A page drawn for one record is drawn afresh for the next.
 *
 * The host's record page lives at one route, `/record/:entity?id=…`, so moving from one call to
 * another changes only the query, and the router keeps the route's component. Everything in it —
 * its `$localState`, the module parts placed on it — went on holding what it held for the last
 * record: text typed into one call's transcript box was still there on the next call's page, and
 * sending it posted it into the second call. The page is keyed by the record it names instead.
 *
 * Only by the record. Another parameter changing on the same record — the canvas switch, a tab —
 * is the same page, and its state stays.
 */
import { buildTemplateBag, SPACE_TIER } from '@shared/registries/templateSurface';
import { buildRoutes, recordRoute } from '@solid/utils/buildRoutes';
import { Route, Router, useLocation, useNavigate } from '@solidjs/router';
import { fireEvent, render, waitFor } from '@solidjs/testing-library';
import { solidReactivity } from '@we/reactivity-solid';
import { type SchemaNode, SPACE_ROUTE_DEPTH, SPACE_ROUTE_PATH } from '@we/schema-shared';
import { RenderSchema } from '@we/schema-solid';
import { createEffect, onCleanup, type ParentProps } from 'solid-js';
import { beforeEach, describe, expect, it } from 'vitest';

import { createBrowserPlatform } from '../src/shared/platform/browser';
import { createRouteStore } from '../src/shared/stores/RouteStore';

/** A record page holding a draft: a button that types into it, and the draft as text. */
const recordBody: SchemaNode = {
  type: 'div',
  $localState: { draft: { type: 'string', initial: '' } },
  children: [
    { type: 'button', props: { id: 'type', onClick: { $setLocal: 'draft', value: 'typed' } }, children: ['type'] },
    { type: 'span', props: { id: 'draft' }, children: [{ $: "local.draft == '' ? 'empty' : local.draft" }] },
  ],
};

function mount() {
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
  // The route as the host registers it, drawn with a body of the test's own.
  const record = recordRoute(recordBody);
  render(() => (
    <Router root={Layout}>
      {buildRoutes(bag, [
        { path: SPACE_ROUTE_PATH, type: 'div', children: [{ type: '$routes' }], routes: [record] } as never,
      ])}
      <Route path="*" component={() => null} />
    </Router>
  ));
}

const go = (url: string) => {
  window.history.pushState(null, '', url);
  window.dispatchEvent(new PopStateEvent('popstate'));
};
const draft = () => document.getElementById('draft')?.textContent;
const type = async () => {
  await waitFor(() => expect(document.getElementById('type')).not.toBeNull());
  fireEvent.click(document.getElementById('type')!);
  await waitFor(() => expect(draft()).toBe('typed'));
};

beforeEach(() => window.history.replaceState(null, '', '/space/abc/record/CollectionBlock?id=one'));

describe('a record page', () => {
  it('starts empty for the next record', async () => {
    mount();
    await type();
    go('/space/abc/record/CollectionBlock?id=two');
    await waitFor(() => expect(draft()).toBe('empty'));
  });

  it('starts empty for a record of another type', async () => {
    mount();
    await type();
    go('/space/abc/record/TaskBlock?id=one');
    await waitFor(() => expect(draft()).toBe('empty'));
  });

  it('keeps its state while the same record is on screen', async () => {
    mount();
    await type();
    go('/space/abc/record/CollectionBlock?id=one&view=canvas');
    // Given the address time to be heard, the draft is still the record's.
    await new Promise((r) => setTimeout(r, 50));
    expect(draft()).toBe('typed');
  });
});
