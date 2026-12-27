/**
 * WE's sidebar parts have one design open or shut: a group is a list with no heading and no fold,
 * and an entry keeps its tile, with its name beside it.
 *
 * The kit's `railGroup` heads a group with its label and a fold caret while the rail is open, which
 * is the Coasys design; WE's sidebar used it, and a "Spaces" heading appeared above the spaces as the
 * sidebar opened and pushed them down.
 */
import type { SchemaNode } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { weRailAccount, weRailGroup, weRailItem } from './weRail.ts';

/** Every node in a tree, depth first. */
function nodes(tree: unknown): SchemaNode[] {
  const out: SchemaNode[] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== 'object') return;
    const node = value as SchemaNode;
    if (typeof node.type === 'string') out.push(node);
    for (const v of Object.values(node)) walk(v);
  };
  walk(tree);
  return out;
}

const row = weRailItem({ id: 's1', icon: 'house', label: 'Home' });

describe('weRailGroup', () => {
  it('draws no heading and no fold, only its rule and its entries', () => {
    const group = weRailGroup({ key: 'spaces', rule: true, gap: '250', children: [row] });
    const all = nodes(group);
    expect(all.some((n) => n.props?.name === 'caret-down' || n.props?.name === 'caret-right')).toBe(false);
    expect(JSON.stringify(group)).not.toContain('collapsedGroups');
    // The rule is drawn open and shut alike: nothing about it reads `expanded`.
    expect(JSON.stringify((group.children as SchemaNode[])[0])).not.toContain('local.expanded');
  });

  it('reorders its own entries and never what comes after them', () => {
    const after = { type: 'Row', key: 'after' };
    const group = weRailGroup({ key: 'spaces', reorderable: true, gap: '250', children: [row], after: [after] });
    const sortable = nodes(group).find((n) => n.type === 'we-sortable');
    expect(sortable?.children).toEqual([row]);
    expect((group.children as SchemaNode[]).at(-1)).toBe(after);
  });
});

describe('weRailItem', () => {
  it('keeps the tile open and shut, its name beside it only while open', () => {
    const named = nodes(row).filter((n) => n.type === 'we-text' && JSON.stringify(n.children) === '["Home"]');
    // The phone menu's row, and the name beside the tile.
    expect(named).toHaveLength(2);
  });

  it('puts the reorder id outermost, where `we-sortable` reads it', () => {
    expect(row.type).toBe('div');
    expect(row.props?.['data-we-id']).toBe('s1');
  });

  it('opens a quick look from the whole entry, with no tooltip on its tile', () => {
    const looked = weRailItem({
      icon: 'bell',
      label: 'Activity',
      look: { key: 'activity', content: { type: 'Column' } },
    });
    const popover = nodes(looked).find((n) => n.type === 'we-popover');
    expect(popover?.props?.['data-quick-look']).toBe('activity');
    const tooltips = nodes(popover).filter((n) => n.type === 'we-tooltip');
    expect(tooltips).toHaveLength(0);
  });
});

describe('weRailAccount', () => {
  it('gives each menu a single button to open on, so no button lands inside another', () => {
    const [entry] = weRailAccount();
    const menus = nodes(entry).filter((n) => n.type === 'DropdownMenu');
    expect(menus).toHaveLength(2);
    for (const menu of menus) {
      const [child] = menu.children as SchemaNode[];
      // The phone's row is the kit's (a button, untooltipped); the tile's is a button outright.
      expect(child.type).toBe('we-button');
    }
  });
});
