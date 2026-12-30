/**
 * One of WE's built-in sections that holds more than the space tier, drawn with what it holds.
 *
 * A section is drawn inside the template's routes, with the template's bag, which sees only the
 * space on screen. Cards and the Globe also mark which of the spaces they list the person has joined,
 * which needs the person's list of spaces (`spaces`): theirs as WE's own, never the template's around
 * them. Grants follow authorship (`shared/registries/templateBag.ts`), so the host puts this in the
 * route in place of such a section (`TemplateProvider`), and it draws the built-in's own tree with the
 * built-ins' bag.
 *
 * It draws only the built-in the id names, from the view registry, never a tree it is handed: a
 * template placing one gets WE's section as shipped, and nothing it wrote is drawn with the grant.
 */
import { builtInViewGrants } from '@shared/registries/builtInGrants';
import { builtInBag } from '@shared/registries/templateBag';
import { viewRegistry } from '@shared/registries/viewRegistry';
import { componentRegistry } from '@solid/registries/componentRegistry';
import { RenderSchema } from '@we/schema-solid';
import { createMemo, type JSX, splitProps } from 'solid-js';

/** What a template carries that is not a node to draw. */
const TEMPLATE_ONLY = ['id', 'meta', 'author', 'templateVersion', 'schemaVersion', '_fromSpace', '_fromStranger'];

export function GrantedView(props: { view: string } & Record<string, unknown>): JSX.Element {
  const [own, marks] = splitProps(props, ['view']);
  const body = createMemo(() => {
    const view = (viewRegistry as Record<string, unknown>)[own.view] as Record<string, unknown> | undefined;
    const bag = builtInBag();
    if (!view || !bag || !builtInViewGrants(own.view).length) return null;
    const node = Object.fromEntries(Object.entries(view).filter(([key]) => !TEMPLATE_ONLY.includes(key)));
    return RenderSchema({ node: node, stores: bag, registry: componentRegistry });
  });
  // The section's boundary marks, on a box that draws none, as `expandViewRoutes` puts them.
  return (
    <div style={{ display: 'contents' }} data-we-boxless="" {...marks}>
      {body()}
    </div>
  );
}

export default GrantedView;
