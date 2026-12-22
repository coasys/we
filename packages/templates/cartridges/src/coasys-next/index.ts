/**
 * Coasys, redesigned: the Coasys app on WE's own chrome, beside the Coasys app as it is.
 *
 * The same app as `coasys` in everything that makes it Coasys — its name and mark, its sign-in and
 * first-run screens, its themes, what a call is read into and how topics and action items move — and
 * different where the redesign is. Its chrome is WE's own app, and it pins no settings panel or
 * create-space dialog of its own, so WE's rail, WE's space panel and WE's dialog come through; a space's settings, Social DNA and look live in that panel,
 * where Coasys calls How it works "Social DNA" (`brand.words`). The space itself is the redesign's
 * (`space/template.ts`).
 *
 * Both are built into one deployment, `coasys` first so it stays the default, and somebody moves
 * between them in the app picker. The old one is not changed by this one.
 *
 * Its record types are Coasys's own, under Coasys's names: a space set up by either app holds one
 * `ActionItem`, not two, and either app reads it.
 */
import { bundleNamespace } from '@we/schema-shared';
import { weApp } from '@we/template-shell/app';

import type { Cartridge } from '../cartridge.ts';
import { coasysBrand } from '../coasys/brand.ts';
import { coasys } from '../coasys/index.ts';
import { coasysNextSpace } from './space/template.ts';
import { coasysNextTheme, glowNextTheme } from './themes.ts';

/**
 * Coasys's record types, named under the `coasys` bundle's namespace. Without it each would be named
 * under this bundle's, and a space Coasys had set up would refuse this app's `ActionItem` as a second,
 * different kind of record of the same name.
 */
/**
 * The chrome: WE's own app — its rail, its panels, its create-space dialog — under Coasys's name. An
 * app is what somebody chooses in the app picker, and what brings a bundle's brand and its way of
 * showing spaces with it, so the redesign carries WE's rather than none.
 */
const coasysNextApp = {
  ...weApp,
  id: 'coasys-next-app',
  meta: {
    ...weApp.meta,
    name: 'Coasys (new)',
    description: 'Coasys on WE’s own rail and panels, with the redesigned space.',
  },
  // WE's sidebar, with the DNA mark on the way to a space's settings, as the space's own card has it.
  children: (weApp.children ?? []).map((child) =>
    typeof child === 'object' && 'type' in child && child.type === '$part' && child.props?.id === 'host.sidebar'
      ? { ...child, props: { ...child.props, inputs: { spaceSettingsIcon: 'dna' } } }
      : child,
  ),
};

/** What the redesign calls each kind on a card and in a list: the short word, where the class name is long. */
const LABELS: Record<string, string> = { DiscussionTopic: 'Topic', ActionItem: 'Action' };

const sharedShapes: Cartridge['shapes'] = coasys.shapes.map((shape) => ({
  ...shape,
  manifest: {
    ...shape.manifest,
    namespace: bundleNamespace(coasys.id),
    entities: Object.fromEntries(
      Object.entries(shape.manifest.entities).map(([name, entity]) => [
        name,
        LABELS[name]
          ? {
              ...(entity as Record<string, unknown>),
              display: { ...((entity as { display?: object }).display ?? {}), label: LABELS[name] },
            }
          : entity,
      ]),
    ),
  },
}));

export const coasysNext: Cartridge = {
  id: 'coasys-next',
  name: 'Discussions (new)',
  description: 'Your community’s conversations, calls and the work that comes out of them — redesigned.',
  app: coasysNextApp,
  spaceTemplate: coasysNextSpace,
  views: [],
  pages: coasys.pages,
  theme: glowNextTheme,
  themes: [coasysNextTheme],
  // Coasys's words, and what the redesign calls a record type: a shape, as Coasys's DNA always has.
  brand: { ...coasysBrand, words: { ...coasysBrand.words, recordType: 'shape', recordTypes: 'Shapes' } },
  bootScreen: coasys.bootScreen,
  base: coasys.base,
  shapes: sharedShapes,
  workflows: coasys.workflows,
  modules: coasys.modules,
  // A space started from another template keeps it here; the rest are drawn the Coasys way.
  display: 'default',
  starters: coasys.starters?.map((starter) => ({
    ...starter,
    id: 'coasys-next-default',
    name: 'Coasys',
    // Project management is offered under Also add, unticked: a space opts into it.
  })),
  sample: { ...coasys.sample, route: '/space/preview-coasys-next/canvas' },
};
