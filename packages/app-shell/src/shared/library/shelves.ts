/**
 * What this build ships for the library's Views and Modules shelves: the views a space can turn on,
 * and the modules it can run.
 *
 * Both are the build's, not a dataset's: a bundle can name a module but can't carry its code, so the
 * library offers what is compiled in, the same on every source. A view is listed whether it is WE's
 * own (`bundledViews`, the seed's list) or a module's, with the module it needs.
 */
import type { TemplateSchema } from '@we/schema-shared';

import { bundledViews } from '../registries/bundledViews.generated';
import { isCommunityDecided, moduleRegistry, moduleSurface } from '../registries/moduleRegistry';

export interface LibraryView {
  /** The id a space's view list names it by. */
  id: string;
  name: string;
  description: string;
  icon: string;
  /** The module that contributes it, which a space needs on to show it. Null for WE's own. */
  module: { id: string; name: string; icon: string } | null;
  /** The view itself, for a card to draw small. */
  schema: TemplateSchema;
}

export interface LibraryModule {
  id: string;
  name: string;
  description: string;
  icon: string;
  /** How many parts and views it publishes, for its card. */
  parts: number;
  views: number;
  /**
   * Whether a community turns it on per space (`isCommunityDecided`). False for one that is there
   * wherever a template or an agent asks for it, such as a module that only publishes parts.
   */
  perSpace: boolean;
}

const viewOf = (id: string, view: TemplateSchema, module: LibraryView['module']): LibraryView => ({
  id,
  name: view.meta?.name ?? id,
  description: view.meta?.description ?? '',
  icon: view.meta?.icon ?? 'squares-four',
  module,
  schema: view,
});

let cachedViews: { key: string; views: LibraryView[] } | undefined;

/** WE's own views first, in the seed's order, then each module's by module name. */
export function libraryViews(): LibraryView[] {
  const fromModules = moduleRegistry.views();
  const owners = moduleRegistry.viewOwners();
  const key = Object.keys(fromModules).sort().join('|');
  if (cachedViews?.key === key) return cachedViews.views;
  const own = Object.entries(bundledViews).map(([id, view]) => viewOf(id, view, null));
  const theirs = Object.entries(fromModules)
    .map(([id, view]) => {
      const manifest = moduleRegistry.get(owners[id])?.definition.manifest;
      return viewOf(
        id,
        view,
        manifest ? { id: manifest.id, name: manifest.name, icon: manifest.icon ?? 'puzzle-piece' } : null,
      );
    })
    .sort((a, b) => (a.module?.name ?? '').localeCompare(b.module?.name ?? '') || a.name.localeCompare(b.name));
  cachedViews = { key, views: [...own, ...theirs] };
  return cachedViews.views;
}

let cachedModules: { key: string; modules: LibraryModule[] } | undefined;

/**
 * The modules this app has, by name. Not an app's own embed, which replaces the whole experience and
 * is listed with apps, not here.
 */
export function libraryModules(): LibraryModule[] {
  const all = moduleRegistry.all().filter(({ definition }) => moduleSurface(definition) !== 'app');
  const key = all
    .map(({ definition }) => definition.manifest.id)
    .sort()
    .join('|');
  if (cachedModules?.key === key) return cachedModules.modules;
  const parts = Object.values(moduleRegistry.parts());
  const modules = all
    .map(({ definition }): LibraryModule => {
      const { manifest, contributes } = definition;
      return {
        id: manifest.id,
        name: manifest.name,
        description: manifest.description ?? '',
        icon: manifest.icon ?? 'puzzle-piece',
        parts: parts.filter((p) => p.moduleId === manifest.id && !p.unlisted).length,
        views: contributes?.views?.length ?? 0,
        perSpace: isCommunityDecided(definition),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  cachedModules = { key, modules };
  return modules;
}
