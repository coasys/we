/**
 * What the library's Views and Modules shelves list: the build's own views and the modules', and
 * every module but an app's embed, with what each publishes.
 */
import { libraryModules, libraryViews } from '@shared/library/shelves';
import { bundledViews } from '@shared/registries/bundledViews.generated';
import { moduleRegistry } from '@shared/registries/moduleRegistry';
import type { ModuleDefinition } from '@we/module-shared';
import { describe, expect, it } from 'vitest';

const host = { backend: 'ad4m', framework: 'solid' };

const planner: ModuleDefinition = {
  manifest: { id: 'planner', name: 'Planner', icon: 'calendar-dots', description: 'Plans things' },
  contributes: {
    views: [
      {
        schemaVersion: 2,
        id: 'planner.week',
        meta: { name: 'Week', description: 'The week ahead', icon: 'calendar', role: 'view' },
        type: 'Column',
      },
    ],
    parts: { day: { node: { type: 'Column' } }, hidden: { node: { type: 'Row' }, unlisted: true } },
  },
};

// Parts only: there wherever a template asks for it, not a per-space choice.
const charty: ModuleDefinition = {
  manifest: { id: 'charty', name: 'Charty' },
  contributes: { parts: { bars: { node: { type: 'Column' } } } },
};

function withModules<T>(run: () => T): T {
  moduleRegistry.register(planner, host);
  moduleRegistry.register(charty, host);
  try {
    return run();
  } finally {
    moduleRegistry.unregister('planner');
    moduleRegistry.unregister('charty');
  }
}

describe('libraryViews', () => {
  it("lists WE's own views first, in the seed's order, then each module's with the module it needs", () => {
    const views = withModules(() => libraryViews());
    const own = Object.keys(bundledViews);
    expect(views.slice(0, own.length).map((v) => v.id)).toEqual(own);
    expect(views.slice(0, own.length).every((v) => v.module === null)).toBe(true);
    // With the view itself, which its card draws.
    expect(views.find((v) => v.id === 'planner.week')).toMatchObject({
      id: 'planner.week',
      name: 'Week',
      description: 'The week ahead',
      icon: 'calendar',
      module: { id: 'planner', name: 'Planner', icon: 'calendar-dots' },
      schema: { id: 'planner.week', type: 'Column' },
    });
  });

  it('drops a module’s view once the module is gone', () => {
    withModules(() => libraryViews());
    expect(libraryViews().some((v) => v.id === 'planner.week')).toBe(false);
  });
});

describe('libraryModules', () => {
  it('lists every module by name, with its listed parts and its views, and whether a space turns it on', () => {
    const modules = withModules(() => libraryModules().filter((m) => ['planner', 'charty'].includes(m.id)));
    expect(modules).toEqual([
      { id: 'charty', name: 'Charty', description: '', icon: 'puzzle-piece', parts: 1, views: 0, perSpace: false },
      {
        id: 'planner',
        name: 'Planner',
        description: 'Plans things',
        icon: 'calendar-dots',
        parts: 1,
        views: 1,
        perSpace: true,
      },
    ]);
  });
});
