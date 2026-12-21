/**
 * Draw an app's own piece of chrome with the app's bag, or WE's with the chrome bag — for the pieces
 * an app can bring in place of WE's that sit outside the app's tree: the space panel
 * (`SpacePanel.tsx`) and the create-space dialog (`CreateSpaceDialog.tsx`).
 *
 * A component, not a slot node, because it switches bags inside one tree: the frame around is chrome,
 * the app's piece is the app's work. WE's parts the app places in it go back to the chrome bag
 * through `HostPartBody`.
 */
import { resolveParts } from '@shared/registries/moduleParts';
import { appBag, chromeBag } from '@shared/registries/templateBag';
import { chromeComponentRegistry } from '@solid/registries/componentRegistry';
import type { SchemaNode } from '@we/schema-shared';
import { RenderSchema } from '@we/schema-solid';
import type { JSX } from 'solid-js';

/** `own` with the app's bag when there is one, else `ours` with chrome's; `null` before either bag is lent. */
export function drawAppOrWe(own: SchemaNode | null, ours: SchemaNode): JSX.Element | null {
  const bag = own ? appBag() : chromeBag();
  if (!bag) return null;
  const expanded = resolveParts(own ?? ours);
  const node = Array.isArray(expanded)
    ? { type: 'Column', props: { width: '100%', height: '100%' }, children: expanded }
    : expanded;
  return RenderSchema({ node, stores: bag, registry: chromeComponentRegistry });
}
