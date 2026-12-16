/**
 * Where each in-call control is allowed to appear — across everything this build ships, not one module.
 *
 * Josh's round on #487 named the homes, each of them the only one. Sharing your pointer has since
 * moved, because cursors are now on from arrival and the way to stop them must show outside a call:
 *
 * - **Sharing your pointer** is a switch on the module rail, in a call or out of one. Nowhere else —
 *   not the bar's row, not its More menu.
 * - **Taking the wheel** is a line in the call bar's More menu, which the live module reaches through
 *   the call's `call-menu` anchor. Nowhere else — not the bar's row, not another anchor, not the rail.
 * - **The route a call takes** is the relay line, one line of the call bar's More menu (quality
 *   is automatic and has no control). The bar once carried a broadcast glyph and a quality toggle, and
 *   later a settings gear and sheet; nothing outside that menu line may again.
 * - **Fake participants** exist only behind the Test people switch: with it off the section is
 *   not drawn at all, rather than drawn empty or disabled.
 *
 * Asked of every bundled module's contributions, and of every template, view and bundle built in,
 * because a module test can only see its own module: the regression this guards against is a second
 * home added somewhere that module never hears about.
 */
import { bundledModules } from '@shared/registries/bundledModules.generated';
import { bundledTemplates } from '@shared/registries/bundledTemplates.generated';
import { bundledViews } from '@shared/registries/bundledViews.generated';
import type { ModuleDefinition } from '@we/module-shared';
import { describe, expect, it } from 'vitest';

import coasysBundleText from '../../../bundles/coasys.bundle.json?raw';
import fieldGuideBundleText from '../../../bundles/field-guide.bundle.json?raw';
import toolLibraryBundleText from '../../../bundles/tool-library.bundle.json?raw';

const modules: ModuleDefinition[] = Object.values(bundledModules).map((factory) => factory({ components: {} }));

// Read as text: Vite's JSON plugin stops at about 128 levels, and a bundle's view tree can go deeper.
const coasysBundle = JSON.parse(coasysBundleText);
const fieldGuideBundle = JSON.parse(fieldGuideBundleText);
const toolLibraryBundle = JSON.parse(toolLibraryBundleText);

/** A copy of a tree with every subtree the predicate matches cut out. */
function without(node: unknown, cut: (record: Record<string, unknown>) => boolean): unknown {
  if (Array.isArray(node)) return node.map((item) => without(item, cut));
  if (!node || typeof node !== 'object') return node;
  const record = node as Record<string, unknown>;
  if (cut(record)) return null;
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, without(value, cut)]));
}

const conditionIs = (record: Record<string, unknown>, expression: string): boolean =>
  record.type === '$if' &&
  JSON.stringify((record.props as Record<string, unknown> | undefined)?.condition) ===
    JSON.stringify({ $: expression });

/** Every built-in template, view and bundle, as one list of named trees. */
const shippedTrees = (): [string, unknown][] => [
  ...Object.entries(bundledTemplates).map(([id, tree]): [string, unknown] => [`template ${id}`, tree]),
  ...Object.entries(bundledViews).map(([id, tree]): [string, unknown] => [`view ${id}`, tree]),
  ['bundle coasys', coasysBundle],
  ['bundle field-guide', fieldGuideBundle],
  ['bundle tool-library', toolLibraryBundle],
];

describe('sharing your pointer and taking the wheel', () => {
  const POINTER_OR_WHEEL = /toggleCursors|toggleWheel|takeWheel|Share your pointer|Take the wheel/;

  const POINTER = /toggleCursors|Share your pointer/;
  const WHEEL = /toggleWheel|takeWheel|Take the wheel/;

  it('offers the pointer from one rail launcher, and the wheel from none', () => {
    const homes = modules.flatMap((module) =>
      (module.contributes?.launchers ?? []).flatMap((launcher) => {
        const json = JSON.stringify(launcher);
        expect(json, `${module.manifest.id} launcher ${launcher.key} offers the wheel`).not.toMatch(WHEEL);
        return POINTER.test(json) ? [`${module.manifest.id} → ${launcher.key}`] : [];
      }),
    );
    expect(homes).toEqual(['live → cursors']);
  });

  it('reaches a call only through the More menu’s anchor: the wheel always, the pointer only where the rail does not offer it', () => {
    const slots = modules.flatMap((module) =>
      (module.contributes?.slots ?? [])
        .filter((slot) => POINTER_OR_WHEEL.test(JSON.stringify(slot.node)))
        .map((slot) => ({ home: `${module.manifest.id} → ${slot.anchor}`, json: JSON.stringify(slot.node) })),
    );
    expect(slots.map((slot) => slot.home)).toEqual(['live → call-menu', 'live → call-menu']);
    const wheel = slots.filter((slot) => WHEEL.test(slot.json));
    const pointer = slots.filter((slot) => POINTER.test(slot.json));
    expect(wheel).toHaveLength(1);
    expect(pointer).toHaveLength(1);
    expect(wheel[0].json).not.toMatch(POINTER);
    expect(pointer[0].json).toContain('!modules.live.cursorsOnRail');
  });

  it('is in no panel, and placed by no template, view or bundle', () => {
    for (const module of modules) {
      for (const panel of module.contributes?.panels ?? []) {
        expect(JSON.stringify(panel.node ?? null), `${module.manifest.id} panel ${panel.name}`).not.toMatch(
          POINTER_OR_WHEEL,
        );
      }
    }
    for (const [name, tree] of shippedTrees()) {
      const json = JSON.stringify(tree);
      expect(json, name).not.toMatch(POINTER_OR_WHEEL);
      expect(json, `${name} places the live module's buttons as parts`).not.toMatch(/live\.(cursorToggle|wheelButton)/);
    }
  });
});

describe('the route a call takes', () => {
  const ROUTE_OR_QUALITY = /modules\.call\.(topology|switchTopology)/;
  /** The route's one home is the More menu: the `we-menu` that holds the relay line. */
  const isRouteMenu = (record: Record<string, unknown>): boolean =>
    record.type === 'we-menu' && ROUTE_OR_QUALITY.test(JSON.stringify(record));
  const outsideMenu = (tree: unknown): string => JSON.stringify(without(tree, isRouteMenu));

  it('is read or changed nowhere in a module’s chrome but the More menu', () => {
    for (const module of modules) {
      const contributes = module.contributes ?? {};
      const trees: [string, unknown][] = [
        ...(contributes.slots ?? []).map((slot): [string, unknown] => [`slot ${slot.anchor}`, slot.node]),
        ...(contributes.panels ?? []).map((panel): [string, unknown] => [`panel ${panel.name}`, panel.node]),
        ...Object.entries(contributes.parts ?? {}).map(([name, part]): [string, unknown] => [`part ${name}`, part]),
        ...(contributes.launchers ?? []).map((launcher): [string, unknown] => [`launcher ${launcher.key}`, launcher]),
      ];
      for (const [name, tree] of trees) {
        expect(outsideMenu(tree), `${module.manifest.id} ${name}`).not.toMatch(ROUTE_OR_QUALITY);
      }
    }
  });

  it('is in the More menu, as words, and in no overlay sheet', () => {
    const call = modules.find((module) => module.manifest.id === 'call');
    const homes = [...(call?.contributes?.slots ?? []), ...(call?.contributes?.panels ?? [])].filter((entry) =>
      ROUTE_OR_QUALITY.test(JSON.stringify(entry.node)),
    );
    expect(homes.map((entry) => ('anchor' in entry ? entry.anchor : entry.name))).not.toContain('overlay');
    const menus: unknown[] = [];
    without(
      homes.map((entry) => entry.node),
      (record) => {
        if (isRouteMenu(record)) menus.push(record);
        return false;
      },
    );
    expect(menus).toHaveLength(1);
    const json = JSON.stringify(menus[0]);
    // Quality is automatic, so the menu offers none; the route is one line that turns the relay on or off.
    expect(json).not.toContain('Video quality');
    expect(json).toContain('Turn on relay');
    expect(json).toContain('Turn off relay');
  });

  it('is placed by no template, view or bundle', () => {
    for (const [name, tree] of shippedTrees()) expect(JSON.stringify(tree), name).not.toMatch(ROUTE_OR_QUALITY);
  });
});

describe('fake participants', () => {
  const FAKE_PARTICIPANTS = /fakePeerCount|addFakePeer|removeFakePeer|Fake participants|fake participant/;
  /** What draws with the Test people switch off: everything outside a `weApp.session.testPeople` gate. */
  const withSwitchOff = (tree: unknown): unknown =>
    without(tree, (record) => conditionIs(record, 'weApp.session.testPeople'));

  it('draws nothing with the Test people switch off — not an empty or a disabled section', () => {
    for (const module of modules) {
      const contributes = module.contributes ?? {};
      const trees: [string, unknown][] = [
        // A slot *into* the development region renders only where that region is drawn, which is
        // what the next assertion pins; everything else must stand on its own.
        ...(contributes.slots ?? [])
          .filter((slot) => slot.anchor !== 'call-dev')
          .map((slot): [string, unknown] => [`slot ${slot.anchor}`, slot.node]),
        ...(contributes.panels ?? []).map((panel): [string, unknown] => [`panel ${panel.name}`, panel.node]),
        ...Object.entries(contributes.parts ?? {}).map(([name, part]): [string, unknown] => [`part ${name}`, part]),
      ];
      for (const [name, tree] of trees) {
        const json = JSON.stringify(withSwitchOff(tree));
        expect(json, `${module.manifest.id} ${name}`).not.toMatch(FAKE_PARTICIPANTS);
        expect(json, `${module.manifest.id} ${name} draws the development region ungated`).not.toContain(
          '"anchor":"call-dev"',
        );
      }
    }
  });

  it('is drawn with the switch on, in a development build', () => {
    // The other half, so the gate above is not passing because the section was deleted outright.
    const stage = modules
      .find((module) => module.manifest.id === 'call')
      ?.contributes?.panels?.find((panel) => panel.name === 'stage')?.node;
    expect(JSON.stringify(stage)).toMatch(FAKE_PARTICIPANTS);
  });
});
