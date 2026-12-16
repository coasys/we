/**
 * The built-in models' AI hints stay in Space settings when the template has a Social DNA page.
 *
 * The page's graph draws a built-in class only when a flow, template or model links to it, so most
 * built-in classes have no card there. If settings dropped their hint rows whenever the page exists,
 * a hinted built-in class with no link (an event, say) could not have its hints edited anywhere.
 *
 * Asserted against the schema, as `devToolsSwitch` does: what is protected is which branch of the
 * condition holds the rows, not how they draw.
 */
import { spaceSettingsPanel } from '@we/template-shell';
import { describe, expect, it } from 'vitest';

type Node = Record<string, unknown>;

function walk(node: unknown, out: Node[] = []): Node[] {
  if (Array.isArray(node)) {
    for (const item of node) walk(item, out);
    return out;
  }
  if (!node || typeof node !== 'object') return out;
  const record = node as Node;
  out.push(record);
  for (const key of ['children', 'routes', 'then', 'else']) walk(record[key], out);
  const props = record.props as Node | undefined;
  if (props) {
    walk(props.then, out);
    walk(props.else, out);
    walk(props.aside, out);
  }
  return out;
}

const CORE_HINTS = "filter(weApp.recordTypes.hintableTypes, { source: 'core' })";
const DNA_PAGE = "count(filter(weApp.templates.currentTemplate.routes, { path: '/dna' }))";

const lists = (node: unknown) =>
  walk(node).filter(
    (n) => n.type === '$each' && ((n.props as Node | undefined)?.items as Node | undefined)?.$ === CORE_HINTS,
  );

describe('built-in model hints in Space settings', () => {
  const pageSwitch = walk(spaceSettingsPanel).find(
    (n) =>
      n.type === '$if' &&
      ((n.props as Node).condition as Node | undefined)?.$ === DNA_PAGE &&
      walk((n.props as Node).else).some((c) => c.type === '$each'),
  );

  it('switches the models list on whether the template has a Social DNA page', () => {
    expect(pageSwitch).toBeDefined();
  });

  it('lists the built-in models for their hints with the page', () => {
    expect(lists((pageSwitch!.props as Node).then)).toHaveLength(1);
  });

  it('lists the built-in models for their hints without the page', () => {
    expect(lists((pageSwitch!.props as Node).else)).toHaveLength(1);
  });
});
