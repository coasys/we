/**
 * Project management: State of Affairs and project planning as one bundle of social DNA.
 *
 * The State of Affairs tree is the goal tree. Planning adds the work under it: work items, a Work flow,
 * a backlog and a board. It is **DNA only** — shapes, a flow and its views, with no shell, theme or
 * app of its own — so it adds project management to any space without changing how the space looks.
 *
 * - Shapes: `StateOfAffair` (the goal) and `WorkItem` (`model.ts`).
 * - Flow: `Work`, five steps and five moves (`model.ts`).
 * - Views: Goals, Backlog and Board, views of the `plan` slot, and the pages for one record inside them —
 *   Goal (in Goals) and Work item (in Backlog and Board), also the inspector and record page of their
 *   shapes (`views.ts`).
 *
 * See `README.md` for what carries over from SoA v1 and what does not.
 */
import { type Bundle, BUNDLE_FORMAT, bundleFormatVersionFor, type BundleRecordType } from '@we/schema-shared';

import { withNamesListed } from '../cartridge.ts';
import { BUNDLE_ID } from './id.ts';
import { stateOfAffairShape, workFlow, workItemShape } from './model.ts';
import { planViews } from './views.ts';

export { BUNDLE_ID } from './id.ts';
export * from './model.ts';
export { agents, flatten, PLAN, records } from './sample.ts';
export { backlogView, boardView, goalsView, goalView, itemView, PLAN_SLOT, planViews } from './views.ts';

export const projectManagementShapes = [stateOfAffairShape, workItemShape];

/**
 * The bundle, as it is written to `bundles/project-management.bundle.json`: each view lists the names
 * it uses, as a cartridge's do.
 */
export function projectManagementBundle(version = '1.0.0'): Bundle {
  return withNamesListed({
    format: BUNDLE_FORMAT,
    // It declares no operations, so it stays readable by a host that predates them.
    formatVersion: bundleFormatVersionFor({}),
    id: BUNDLE_ID,
    version,
    name: 'Project management',
    description: 'Goals as a tree, and the work under them: work items, a Work flow, a backlog and a board.',
    icon: 'kanban',
    author: { name: 'WE' },
    templates: planViews,
    recordTypes: projectManagementShapes.map((shape): BundleRecordType => ({
      name: shape.name,
      ...(shape.icon ? { icon: shape.icon } : {}),
      ...(shape.description ? { description: shape.description } : {}),
      manifest: shape.manifest as BundleRecordType['manifest'],
    })),
    workflows: [workFlow],
    // Added to whatever a space is: spaces keep their own template.
    display: { spaces: 'theirs' },
  });
}
