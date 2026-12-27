/**
 * A tree row. What it must get right is where things go: the row's content in the default slot,
 * nested rows in `children` — said by each nested row itself, since a row an `$each` draws has no
 * parent fragment to stamp it — and a caret only when there is something to open.
 */
import type { SchemaNode } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { treeRow } from './treeRow.ts';

type Node = { type: string; slot?: string; props?: Record<string, unknown>; children?: Node[] };

const row = (opts: Parameters<typeof treeRow>[0]) => treeRow(opts) as Node;

describe('a tree row', () => {
  it('is a tree item carrying the value the tree reports', () => {
    const item = row({ value: 'channel|general', label: 'General', icon: 'hash' });

    expect(item.type).toBe('we-tree-item');
    expect(item.props?.value).toBe('channel|general');
    expect(item.slot).toBeUndefined();
  });

  it('passes a switch row its on state, and says nothing for a row that is not one', () => {
    expect(row({ value: 'r', label: 'Row', pressed: true }).props?.pressed).toBe(true);
    expect(row({ value: 'r', label: 'Row', pressed: false }).props?.pressed).toBe(false);
    const expr = { $: "'canvas' in panes" };
    expect(row({ value: 'r', label: 'Row', pressed: expr }).props?.pressed).toEqual(expr);
    expect(row({ value: 'r', label: 'Row' }).props).not.toHaveProperty('pressed');
  });

  it("sets a kind's glyph on its tinted tile when given a ground, and leaves a plain glyph otherwise", () => {
    const disc = { $: "'teal-soft'" };
    const tiled = row({ value: 'r', label: 'Chore', icon: 'broom', iconColor: 'teal-text', iconDisc: disc });
    const lead = tiled.children?.[0].children?.[0];
    expect(lead?.type).toBe('Column');
    expect(lead?.props).toMatchObject({ width: '24px', height: '24px', r: '30%', bg: disc });
    expect(lead?.children?.[0].props).toMatchObject({ name: 'broom', color: 'teal-text', size: 'xs' });

    const plain = row({ value: 'r', label: 'Chore', icon: 'broom' });
    expect(plain.children?.[0].children?.[0].type).toBe('we-icon');
  });

  it('marks a heading for the tree item, which then cannot be chosen', () => {
    expect(row({ value: 'h', label: 'Shapes', heading: true }).props?.heading).toBe(true);
    expect(row({ value: 'r', label: 'Row' }).props).not.toHaveProperty('heading');
  });

  it("draws a dim row's label faint and gives it the hint as its tip", () => {
    const item = row({ value: 'r', label: 'Ref', icon: 'circle', dim: true, hint: 'Also here' });
    expect(item.props?.title).toBe('Also here');
    const text = item.children?.[0].children?.find((c) => c.type === 'we-text');
    expect(text?.props?.color).toBe('text-faint');
    const plain = row({ value: 'r', label: 'Row' });
    expect(plain.props).not.toHaveProperty('title');
    expect(plain.children?.[0].children?.find((c) => c.type === 'we-text')?.props).not.toHaveProperty('color');
  });

  it('makes only its glyph and label the grab area of a sortable when told it is grabbed', () => {
    const grabbed = row({
      value: 'v',
      label: 'Map',
      icon: 'map-trifold',
      grab: true,
      actions: [{ icon: 'x', tooltip: 'Remove', onClick: { $invoke: 'a.b' } }],
    });
    const [first, ...rest] = grabbed.children?.[0].children ?? [];
    expect(first.type).toBe('div');
    expect(first.props).toHaveProperty('data-we-handle', '');
    expect((first.children ?? []).map((c) => c.type)).toEqual(['we-icon', 'we-text']);
    // The action stays outside the handle, so pressing it never starts a drag.
    expect(rest.map((c) => c.type)).toEqual(['we-tooltip']);
    const plain = row({ value: 'v', label: 'Map', icon: 'map-trifold' }).children?.[0].children ?? [];
    expect(JSON.stringify(plain)).not.toContain('data-we-handle');
  });

  it('puts itself in its parent’s children slot when nested', () => {
    expect(row({ value: 'a', label: 'A', nested: true }).slot).toBe('children');
  });

  it('has a caret only with rows under it, or when told it will', () => {
    const child = treeRow({ value: 'b', label: 'B', nested: true });

    expect(row({ value: 'a', label: 'A' }).props?.expandable).toBeUndefined();
    expect(row({ value: 'a', label: 'A', children: [child as SchemaNode] }).props?.expandable).toBe(true);
    expect(row({ value: 'a', label: 'A', expandable: { $: 'local.more' } }).props?.expandable).toEqual({
      $: 'local.more',
    });
  });

  it('draws a face in place of a glyph when given one', () => {
    const item = row({
      value: 'person|did:x',
      label: 'Ann',
      icon: 'user',
      avatar: { src: '', name: 'Ann', hash: 'did:x' },
    });
    const lead = (item.children?.[0].children ?? [])[0];

    expect(lead.type).toBe('we-avatar');
  });
});
