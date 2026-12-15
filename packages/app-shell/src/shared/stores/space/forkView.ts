/**
 * Copying a page into the space, for everyone in it.
 *
 * Two doors lead here: the editor's "replace this section" card and editing a built-in page in place.
 * Both mean the same thing — the space keeps its own copy, and the copy takes the original's place —
 * so the copy is made here, once. The copy goes into the space's templates (a section only one member
 * could see would leave two people reading one address and getting different pages); a section's copy
 * takes its position in the section list, a slot's copy becomes the community's choice for that slot.
 */
import { drawsOf, slotOfViewId, type TemplateSchema } from '@we/schema-shared';

import type { DatasetStore } from '../DatasetStore';
import type { PolicyStore } from '../PolicyStore';
import type { SpaceStore } from '../SpaceStore';
import type { TemplateStore } from '../TemplateStore';

export interface ForkViewDeps {
  space: Pick<
    SpaceStore,
    'routableViews' | 'slotViewPool' | 'setSlotView' | 'enabledViewIds' | 'setViewEnabled' | 'reorderViews'
  >;
  template: Pick<TemplateStore, 'spaceTemplates' | 'saveTemplateAs'>;
  policy: Pick<PolicyStore, 'canAdministerCurrentSpace'>;
  dataset: Pick<DatasetStore, 'currentDataset'>;
}

/** Template data is JSON; copied that way because a store hands over proxies `structuredClone` refuses. */
const copyOf = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** A section of the space, or the page of a slot of the template on screen. */
export const resolveView = (
  space: Pick<SpaceStore, 'routableViews' | 'slotViewPool'>,
  id: string,
): { id: string; schema: TemplateSchema } | undefined =>
  space.routableViews().find((view) => view.id === id) ??
  (slotOfViewId(id) ? space.slotViewPool().find((view) => view.id === id) : undefined);

/**
 * Where the community's choice for a slot's page is kept: the slot's id, or null for a slot that
 * takes any record, whose choices are kept per kind of record. Empty for a view that is not a
 * slot's page.
 */
export const slotKeyOf = (space: Pick<SpaceStore, 'slotViewPool'>, id: string): string | null => {
  const slot = slotOfViewId(id);
  if (!slot) return '';
  const draws = drawsOf(space.slotViewPool().find((view) => view.id === id)?.schema)[0];
  return draws?.subject === 'record' && !draws.entity ? null : slot;
};

/** Why this page cannot be copied here, in words for a person; empty when it can. */
export function forkBlocked(deps: ForkViewDeps, id: string): string {
  if (!deps.dataset.currentDataset()) return 'Open a space to change its sections.';
  if (!deps.policy.canAdministerCurrentSpace()) return 'Only whoever runs this space can replace its sections.';
  if (slotKeyOf(deps.space, id) === null)
    return 'This page shows every kind of record. Copy it from the view of one kind of record.';
  return '';
}

/**
 * Copy a section or a slot's page into the space and put the copy in the original's place. Resolves
 * to the copy's id, or null when there is nothing to copy or the copy is not allowed (only whoever
 * runs the space may, and a slot that takes every record has no one choice to hold it).
 */
export async function forkViewIntoSpace(deps: ForkViewDeps, id: string): Promise<string | null> {
  const { space, template, policy } = deps;
  const resolved = resolveView(space, id);
  if (!resolved || !policy.canAdministerCurrentSpace()) return null;
  const slot = slotKeyOf(space, id);
  if (slot === null) return null;
  const before = new Set(template.spaceTemplates().map((t) => t.id));
  const copy = copyOf<TemplateSchema>(resolved.schema);
  copy.forkedFrom = id;
  // Saved without becoming the template on screen: the copy takes the section's place in the shell,
  // and making it current would replace the whole shell with one section. And named as the section
  // it replaces: it is the space's page now, read by every member, and "(yours)" would be true only
  // for whoever made it.
  if (!(await template.saveTemplateAs(copy, 'space', { activate: false, rename: false }))) return null;
  const made = template.spaceTemplates().find((t) => !before.has(t.id) && t.forkedFrom === id);
  if (!made?.id) return null;
  // A slot's page has no place in the section list: the copy takes the slot, for every member.
  if (slot) {
    await space.setSlotView(slot, made.id);
    return made.id;
  }
  const order = space.enabledViewIds();
  await space.setViewEnabled(made.id, true);
  await space.reorderViews(order.includes(id) ? order.map((v) => (v === id ? made.id! : v)) : [...order, made.id]);
  return made.id;
}
