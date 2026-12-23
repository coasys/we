/**
 * Coasys calm: the Coasys app with one bar across the top, and a space drawn as its canvas.
 *
 * The same app as `coasys` in everything that makes it Coasys — its name and mark, its sign-in and
 * first-run screens, what a call is read into, how topics and action items move — and different
 * where the calm design is: the chrome is one bar (`app.ts`), settings is a page of its own
 * (`settings.ts`), and a space is its canvas with panels over it (`space/`). It carries Glow in
 * both of its looks (`themes.ts`), dark first.
 *
 * Built beside `coasys` and `coasys-next` into one deployment, and chosen in the app picker; neither
 * of them is changed by it. Its record types are Coasys's own under Coasys's names, so a space set up
 * by any of the three holds one `ActionItem`, not two.
 */
import { bundleNamespace } from '@we/schema-shared';

import type { Cartridge } from '../cartridge.ts';
import { coasysBrand } from '../coasys/brand.ts';
import { coasys } from '../coasys/index.ts';
import { coasysCalmApp } from './app.ts';
import { newSpaceSheet } from './newSpace.ts';
import { coasysCalmSettings } from './settings.ts';
import { cardDisplay } from './space/cardDisplay.ts';
import { coasysCalmSpace } from './space/template.ts';
import { coasysGlowDark, coasysGlowLight } from './themes.ts';

/** What the calm design calls each kind on a card and in a list: the short word, where the class name is long. */
const LABELS: Record<string, string> = { DiscussionTopic: 'Topic', ActionItem: 'Action item' };

/**
 * Coasys's record types under the `coasys` bundle's namespace, relabelled. Without the namespace each
 * would be named under this bundle's, and a space Coasys had set up would refuse this app's
 * `ActionItem` as a second, different kind of record of the same name.
 */
const sharedShapes: Cartridge['shapes'] = coasys.shapes.map((shape) => ({
  ...shape,
  manifest: {
    ...shape.manifest,
    namespace: bundleNamespace(coasys.id),
    entities: Object.fromEntries(
      Object.entries(shape.manifest.entities).map(([name, entity]) => {
        const own = (entity as { display?: object }).display;
        const display = cardDisplay(name, LABELS[name] ? { ...(own ?? {}), label: LABELS[name] } : own);
        return [name, display ? { ...(entity as Record<string, unknown>), display } : entity];
      }),
    ),
  },
}));

export const coasysCalm: Cartridge = {
  id: 'coasys-calm',
  name: 'Discussions (calm)',
  description: 'Your community’s conversations, calls and the work that comes out of them, on one canvas.',
  app: coasysCalmApp,
  spaceTemplate: coasysCalmSpace,
  views: [],
  // Settings is the bar's own; the About page and the spec map are Coasys's, as they are.
  pages: [...(coasys.pages ?? []), coasysCalmSettings],
  // Glow, dark: what a new space and the app wear until somebody chooses; light is in Appearance.
  theme: coasysGlowDark,
  themes: [coasysGlowLight],
  brand: coasysBrand,
  bootScreen: coasys.bootScreen,
  // The space's settings, kept by name as Coasys keeps them; its create-space form is the two-card sheet.
  spacePanel: coasys.spacePanel,
  createSpace: newSpaceSheet,
  base: coasys.base,
  shapes: sharedShapes,
  workflows: coasys.workflows,
  modules: coasys.modules,
  // A space started from another template keeps it here; the rest are drawn the calm way.
  display: 'default',
  // A space started here opens in the calm Glow, which this bundle brings, not in `coasys`'s.
  starters: coasys.starters?.map((starter) => ({
    ...starter,
    id: 'coasys-calm-default',
    name: 'Coasys calm',
    settings: { ...starter.settings, defaultThemeId: coasysGlowDark.id },
  })),
  sample: { ...coasys.sample, route: '/space/preview-coasys-calm' },
};
