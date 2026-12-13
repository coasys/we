/**
 * `surface` in a template's panel body — lent the way the bag is.
 *
 * A route reads the template's surface through `RouteSurface` because routes run under the layout's
 * owner. A panel body does not: `PanelHost` draws it beside the chrome, so `surface.tier` read as
 * undefined inside every panel — the same silent false the routes had before `buildRoutes` carried
 * the surface to them. `TemplateLayout` lends its surface over the module scope, and the body's
 * render context picks it up; the Coasys tree folds its own lane on a phone off this read.
 */
import { cleanup, render } from '@solidjs/testing-library';
import { solidReactivity } from '@we/reactivity-solid';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TemplatePanelBody } from '../src/frameworks/solid/components/TemplatePanelBody';
import { StoreRegistryContext } from '../src/frameworks/solid/stores/useStore';
import { createTestPlatform } from '../src/shared/platform/testPlatform';
import { provideTemplateBag, provideTemplateSurface } from '../src/shared/registries/templateBag';
import { setTemplatePanels } from '../src/shared/registries/templatePanels';
import { createHostPrompts } from '../src/shared/stores/prompts';
import { shellAndLayout } from './support/shellPorts';

let release: (() => void)[] = [];

beforeEach(() => {
  release = [provideTemplateBag({} as never)];
  setTemplatePanels(
    [
      {
        id: 'tree',
        title: 'Tree',
        home: 'tree',
        node: {
          type: 'span',
          props: { class: 'tree-body' },
          children: [{ $: "surface.tier ?? 'none'" }],
        },
      },
    ],
    'surface-test',
  );
});

afterEach(() => {
  cleanup();
  setTemplatePanels(undefined);
  release.forEach((done) => done());
  release = [];
});

/** The body of the `tree` panel, over the layout store it reads its instance from. */
function mountTree() {
  const Body = () => {
    const layoutStore = shellAndLayout(solidReactivity, {
      platform: createTestPlatform(),
      prompts: createHostPrompts(solidReactivity),
    });
    return (
      <StoreRegistryContext.Provider value={{ layoutStore }}>
        <TemplatePanelBody panelId="tree" />
      </StoreRegistryContext.Provider>
    );
  };
  return render(() => <Body />);
}

describe('a template panel body reading the surface', () => {
  it('sees the lent surface — the template’s own boundary, out of the layout’s owner reach', async () => {
    release.push(provideTemplateSurface({ width: 390, tier: 'base' }));
    const { container } = mountTree();
    await vi.waitFor(() => expect(container.querySelector('.tree-body')?.textContent).toBe('base'));
  });

  it('reads nothing where no template surface was lent', async () => {
    const { container } = mountTree();
    await vi.waitFor(() => expect(container.querySelector('.tree-body')?.textContent).toBe('none'));
  });
});
