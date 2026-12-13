/**
 * How grants compose when one author's work is drawn inside another's.
 *
 * ```
 *   space template   (its tier)
 *   ├── own nodes ───────────────────────── template's grants
 *   └── embeds work by another author ───── parent's grants ∩ that work's
 *         └── which embeds another ──────── ∩ again (only ever narrows)
 * ```
 *
 * Grants follow authorship (`templateBag.ts`), and an embedding is two authors at once: the work is
 * drawn where its parent put it, so it may reach no further than its parent could, and it is its own
 * author's, so no further than that author asked for either. The intersection is both, and it only
 * ever narrows: nothing drawn inside a template is drawn with more than the template has.
 *
 * Where a parent narrows a slot it embeds into — giving the work in it `content` and `navigation`
 * only, say — that is one more intersection, taken the same way.
 */
import { CAPABILITY_GROUPS, type CapabilityGroup, SPACE_TIER } from './templateSurface';

/** The grants of work by another author, drawn inside its parent: the parent's ∩ the work's. Never wider than either. */
export function embedGrants(
  parent: readonly CapabilityGroup[],
  ...children: readonly (readonly string[])[]
): readonly CapabilityGroup[] {
  return parent.filter((group) => children.every((child) => child.includes(group)));
}

/** The names in `groups` that are no capability group this host knows: a typo, or a group from a newer host. */
export function unknownGroups(groups: readonly string[]): string[] {
  return groups.filter((group) => !Object.prototype.hasOwnProperty.call(CAPABILITY_GROUPS, group));
}

/**
 * What a module's declared card is drawn with inside a template's post: the space tier a template is
 * drawn at ∩ the groups the module asks for (`ModuleRequirements.groups`). Its own store
 * (`modules.<id>.*`) and the record it is handed are always there; nothing else is unless asked for.
 */
export function moduleCardGrants(asked: readonly string[] | undefined): readonly CapabilityGroup[] {
  return embedGrants(SPACE_TIER, asked ?? []);
}
