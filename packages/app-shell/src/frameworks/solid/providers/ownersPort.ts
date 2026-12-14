/**
 * What the editor is told about the regions of a page somebody else provides.
 *
 * The editor names an owner and offers the routes to taking a region over; which modules exist,
 * which are on here, what a part is called and what it needs are this host's to say. Built from the
 * module registry and the stores, and nothing else — so the editor can stay ignorant of both.
 */
import { currentProductName } from '@shared/bundles/brand';
import type { DatasetStore } from '@shared/stores/DatasetStore';
import type { PolicyStore } from '@shared/stores/PolicyStore';
import type { ShellStore } from '@shared/stores/ShellStore';
import type { SpaceStore } from '@shared/stores/SpaceStore';
import type { TemplateStore } from '@shared/stores/TemplateStore';
import type { OwnedPart, OwnersPort } from '@we/editor/runtime';
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';
import { createSignal } from 'solid-js';

import { describeMissing, fixFor, whyMissing } from '../../../shared/partAvailability';
import { HOST_PARTS } from '../../../shared/registries/hostParts';
import { openPart, openPartPath } from '../../../shared/registries/moduleParts';
import { moduleRegistry, type RegisteredPart } from '../../../shared/registries/moduleRegistry';
import { catalogParts } from '../../../shared/registries/partCatalog';
import { viewRegistry } from '../../../shared/registries/viewRegistry';

/** Template data is JSON; copied that way because a store hands over proxies `structuredClone` refuses. */
const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const humanise = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

/**
 * The parts a tree places, by id, in order and once each — the pieces "arrange its pieces" keeps the
 * module's. Read off the tree rather than inferred, so a panel that pasted a piece in rather than
 * placing it is not credited with keeping it.
 */
function partsPlaced(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) node.forEach((entry) => partsPlaced(entry, out));
  else if (node && typeof node === 'object') {
    const record = node as Record<string, unknown>;
    const id = record.type === '$part' ? (record.props as { id?: unknown } | undefined)?.id : undefined;
    if (typeof id === 'string') {
      if (!out.includes(id)) out.push(id);
    } else Object.values(record).forEach((entry) => partsPlaced(entry, out));
  }
  return out;
}

export function createOwnersPort(deps: {
  space: SpaceStore;
  policy: Pick<PolicyStore, 'canAdministerCurrentSpace'>;
  shell: ShellStore;
  dataset: DatasetStore;
  template: TemplateStore;
}): OwnersPort {
  const { space, policy, shell, dataset, template } = deps;
  /**
   * The shell a section was opened from, to go back to. In memory: after a reload there is nothing to
   * go back *from*, and the bar says where the template menu is instead.
   */
  const [cameFrom, setCameFrom] = createSignal<{ switcherId: string; name: string } | null>(null);

  const describe = (id: string, part?: RegisteredPart): OwnedPart => {
    // WE's own chrome, placed by an app template: always here, and WE's.
    const host = HOST_PARTS[id];
    if (host)
      return {
        id,
        label: host.label,
        description: host.description,
        moduleId: 'host',
        moduleName: currentProductName(),
        inputs: [],
        missing: '',
      };
    const moduleId = id.split('.')[0] ?? '';
    const moduleName = moduleRegistry.get(moduleId)?.definition.manifest.name ?? humanise(moduleId);
    const why = whyMissing({
      registered: !!moduleRegistry.get(moduleId),
      published: !!part,
      inSpace: !!dataset.currentDataset(),
      active: space.activeModules().includes(moduleId),
      installed: space.installedModules().includes(moduleId),
      enabled: space.enabledModules().includes(moduleId),
    });
    const canAdminister = policy.canAdministerCurrentSpace();
    const fix = why
      ? fixFor(why, {
          canAdminister,
          datasetId: dataset.currentDataset()?.id,
          openView: shell.openView,
          openSpaceSettings: shell.openSpaceSettings,
        })
      : null;
    return {
      id,
      label: part?.label ?? humanise(id.split('.')[1] ?? id),
      description: part?.description,
      moduleId,
      moduleName,
      inputs: Object.entries(part?.inputs ?? {}).map(([name, input]) => ({ name, description: input.description })),
      missing: why ? describeMissing(why, { moduleName, canAdminister }) : '',
      ...(fix ? { fix } : {}),
    };
  };

  const panelOf = (dockId: string) => {
    const [moduleId, dock] = dockId.split(':');
    const registered = moduleRegistry.get(moduleId ?? '');
    const panel = registered?.definition.contributes?.panels?.find((p) => p.name === dock);
    return registered && panel ? { registered, panel, moduleId: moduleId, dock: dock } : null;
  };

  return {
    part: (id) => describe(id, moduleRegistry.parts()[id]),

    // The library's Parts shelf reads the same list (`weApp.bundles.moduleParts`), so what can be
    // placed and what can be found are one set.
    parts: () => {
      const registered = moduleRegistry.parts();
      return (
        catalogParts()
          .map((part) => describe(part.id, registered[part.id]))
          // Only what can be placed and seen here: a palette offering a piece that draws a placeholder
          // the moment it lands would be offering the problem rather than the part.
          .filter((part) => !part.missing)
          .sort((a, b) => a.moduleName.localeCompare(b.moduleName) || a.label.localeCompare(b.label))
      );
    },

    openPart: (placement, depth) => openPart(placement, depth),

    openPath: (placement, chain, target) => openPartPath(placement, chain, target),

    panel: (dockId) => {
      const found = panelOf(dockId);
      if (!found) return null;
      return {
        dockId,
        moduleId: found.moduleId,
        moduleName: found.registered.definition.manifest.name,
        dock: found.dock,
        title: found.panel.title ?? humanise(found.dock),
        composed: partsPlaced(found.panel.node).length > 0,
        placed: partsPlaced(found.panel.node).map((id) => describe(id, moduleRegistry.parts()[id]).label),
      };
    },

    panelNode: (dockId) => {
      const node = panelOf(dockId)?.panel.node;
      return node ? copyOf<SchemaNode>(node) : null;
    },

    view: (id) => {
      const resolved = space.routableViews().find((view) => view.id === id);
      if (!resolved) return null;
      const owner = moduleRegistry.viewOwners()[id];
      const source =
        id in viewRegistry
          ? `built into ${currentProductName()}`
          : owner
            ? `from ${moduleRegistry.get(owner)?.definition.manifest.name ?? humanise(owner)}`
            : template.spaceTemplates().some((t) => t.id === id)
              ? 'this space’s own'
              : 'one of your own';
      const forkBlocked = !dataset.currentDataset()
        ? 'Open a space to change its sections.'
        : !policy.canAdministerCurrentSpace()
          ? 'Only whoever runs this space can replace its sections.'
          : '';
      return { id, name: resolved.schema.meta?.name ?? humanise(id), source, forkBlocked };
    },

    /*
      Saved into the space rather than the person's library, because a section is part of what the
      space is: a copy only one member could see would leave two people reading one address and
      getting different pages. Swapped in where the original was, in one write of the section list.
    */
    forkView: async (id) => {
      const resolved = space.routableViews().find((view) => view.id === id);
      if (!resolved || !policy.canAdministerCurrentSpace()) return null;
      const before = new Set(template.spaceTemplates().map((t) => t.id));
      const copy = copyOf<TemplateSchema>(resolved.schema);
      copy.forkedFrom = id;
      // Saved without becoming the template on screen: the copy takes the section's place in the
      // shell, and making it current would replace the whole shell with one section.
      // And named as the section it replaces: it is the space's About now, read by every member in
      // the nav, and "(yours)" would be true only for whoever made it.
      if (!(await template.saveTemplateAs(copy, 'space', { activate: false, rename: false }))) return null;
      const made = template.spaceTemplates().find((t) => !before.has(t.id) && t.forkedFrom === id);
      if (!made?.id) return null;
      const order = space.enabledViewIds();
      await space.setViewEnabled(made.id, true);
      await space.reorderViews(order.includes(id) ? order.map((v) => (v === id ? made.id! : v)) : [...order, made.id]);
      return made.id;
    },

    openTemplate: (id) => {
      if (template.currentTemplate.meta?.role !== 'view') {
        setCameFrom({
          switcherId: template.currentSwitcherId(),
          name: template.currentTemplate.meta?.name ?? 'the shell',
        });
      }
      const fromSpace = template.spaceTemplates().some((t) => t.id === id);
      template.switchTemplate(fromSpace ? `space::${id}` : id);
    },

    sectionOnItsOwn: () => {
      const current = template.currentTemplate;
      if (current.meta?.role !== 'view') return null;
      const from = cameFrom();
      return {
        section: current.meta?.name ?? 'This section',
        ...(from
          ? {
              shell: {
                name: from.name,
                back: () => {
                  setCameFrom(null);
                  template.switchTemplate(from.switcherId);
                },
              },
            }
          : {}),
      };
    },
  };
}
