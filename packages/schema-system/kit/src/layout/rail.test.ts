/**
 * A rail button says when something is happening behind it.
 *
 * The signal that "somebody's interpretation pass is running" used to be a square in the call bar,
 * which only exists during a call and doubled as the switch that stops the pass. The rail is where
 * the panel is opened from and outlives the call, so the glance moved here — and it is asserted on
 * the expansion because the failure mode is silent: a button with no busy state simply never spins.
 */
import type { SchemaNode } from '@we/schema-shared';
import { evaluateExpression, parseExpression } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { closeWhenCompact, railButton, railGroup, railShell, railTile } from './rail.ts';

type Node = { type: string; props?: Record<string, unknown>; children?: Node[] };

const glyph = (button: Node) => (button.children?.[0] as Node).children?.[0] as Node;

describe('a rail button', () => {
  it('is only an icon when nothing can be busy behind it', () => {
    const button = railButton({ icon: 'gear', tooltip: 'Settings' }) as Node;

    expect(glyph(button)).toEqual({ type: 'we-icon', props: { name: 'gear' } });
  });

  it('names the button for assistive tech with the same words as its tooltip', () => {
    const button = railButton({ icon: 'gear', tooltip: 'Settings' }) as Node;
    const inner = button.children?.[0] as Node;

    expect(button.props?.content).toBe('Settings');
    expect(inner.props?.label).toBe('Settings');
  });

  it('swaps the icon for a spinner while busy, rather than adding one beside it', () => {
    // A rail button is a square with one glyph in it. A second object beside the icon makes the
    // column's width a lie, exactly as a label would.
    const busy = { $: 'mod.busy' };
    const button = railButton({ icon: 'sparkle', tooltip: 'Interpretation', busy }) as Node;
    const swap = glyph(button);

    expect(swap.type).toBe('$if');
    expect(swap.props?.condition).toBe(busy);
    expect((swap.props?.then as Node).type).toBe('we-animated-icon');
    expect(swap.props?.else).toEqual({ type: 'we-icon', props: { name: 'sparkle' } });
  });
});

/**
 * A group heading's action, in both the forms it can be given.
 *
 * The object form is the one every caller used while there was only one; the node form arrived when
 * the spaces group needed `+` to offer two things — create a space, or join one — which is a menu,
 * and there is no honest way to write a menu as `{ icon, label, onClick }`.
 */
describe('a rail group’s heading action', () => {
  /** The action sits inside an `$if` on the rail being expanded — there is no room for it collapsed. */
  const actionOf = (group: Node) => {
    const json = JSON.stringify(group);
    return { json, group };
  };

  it('expands the short form into a labelled icon button', () => {
    // A store-free handler, because this package is the portable tier and names no store — the
    // real caller passes one in. `portable.test.ts` checks the tests too, which is how it should be.
    const onClick = { $setLocal: 'addOpen', value: true };
    const { json } = actionOf(
      railGroup({
        id: 'spaces',
        label: 'Spaces',
        action: { icon: 'plus', label: 'Add', onClick },
        children: [],
      }) as Node,
    );

    expect(json).toContain('"we-tooltip"');
    expect(json).toContain('"name":"plus"');
    // The accessible name too, not only the tooltip: an icon-only button has no visible word to
    // serve as one, and a tooltip is not a label.
    expect(json).toContain('"label":"Add"');
  });

  it('places a node as it was given, so a heading can offer more than one thing', () => {
    const menu = {
      type: 'DropdownMenu',
      props: { triggerIcon: 'plus', items: [{ id: 'join', label: 'Join a space' }] },
    };
    const { json } = actionOf(railGroup({ id: 'spaces', label: 'Spaces', action: menu, children: [] }) as Node);

    expect(json).toContain('"DropdownMenu"');
    expect(json).toContain('"Join a space"');
    // And it is not wrapped in the icon-button treatment, which would put a button inside a button.
    expect(json).not.toContain('"we-tooltip"');
  });
});

/**
 * Rows at the foot of a group — the spaces group's "Add a space".
 *
 * The two ways to place such a row both went wrong: inside `children` it sits in the `we-sortable`,
 * where it can be dragged among the spaces and is reported as one; after the group it stays on
 * screen when the group is folded. `after` is the place between.
 */
describe('rows after a rail group’s own', () => {
  const add: SchemaNode = { type: 'we-button', props: { label: 'Add a space' } };
  const row: SchemaNode = { type: 'div', props: { 'data-we-id': 's1' } };
  /** What the group folds: the single child of its `$animate`. */
  const folded = (group: Node) => (group.children?.[1] as Node).children?.[0] as Node;

  it('follows the reorderable rows, outside the sortable', () => {
    const body = folded(
      railGroup({ id: 'spaces', label: 'Spaces', reorderable: true, children: [row], after: [add] }) as Node,
    );

    expect(body.children?.map((c) => c.type)).toEqual(['we-sortable', 'we-button']);
    expect(body.children?.[0].children).toEqual([row]);
  });

  it('leaves a group without them as it was', () => {
    expect(folded(railGroup({ id: 'spaces', label: 'Spaces', reorderable: true, children: [row] }) as Node).type).toBe(
      'we-sortable',
    );
  });
});

/**
 * A group that does not fold — a rail's only group, which folded would leave the rail empty, and
 * with the rail closed nothing on it would say anything was there.
 */
describe('a rail group that does not fold', () => {
  const row: SchemaNode = { type: 'div', props: { 'data-we-id': 's1' } };

  it('has a label for a heading, with nothing to press and no caret', () => {
    const group = railGroup({ id: 'spaces', label: 'Spaces', foldable: false, children: [row] }) as Node;
    const heading = (group.children?.[0] as Node).children?.[0] as Node;

    expect(heading.type).toBe('Row');
    expect(JSON.stringify(heading)).not.toContain('caret');
    expect(JSON.stringify(heading)).toContain('Spaces');
  });

  it('draws its rows outright, so nothing can leave them folded', () => {
    const group = railGroup({ id: 'spaces', label: 'Spaces', foldable: false, children: [row] }) as Node;

    expect((group.children?.[1] as Node).type).toBe('Column');
    expect(JSON.stringify(group)).not.toContain('collapsedGroups');
  });

  it('still folds by default', () => {
    const group = railGroup({ id: 'spaces', label: 'Spaces', children: [row] }) as Node;
    expect(((group.children?.[0] as Node).children?.[0] as Node).type).toBe('we-button');
    expect((group.children?.[1] as Node).type).toBe('$animate');
  });
});

/**
 * A compact rail is a phone's: a bar across the top while shut, the whole window while open.
 *
 * Evaluated rather than matched as JSON, because what matters is the size each state comes out at,
 * and the expressions are where a slip (a missing `!`, the arms of a ternary swapped) would hide.
 */
describe('a compact rail', () => {
  const header: SchemaNode = { type: 'we-button', props: { onClick: { $toggleLocal: 'expanded' } } };
  const footer: SchemaNode = { type: 'we-text', children: ['Foot'] };
  const shell = (compact?: { $: string }) =>
    railShell({
      header,
      footer,
      children: [{ type: 'we-text', children: ['Row'] }],
      collapsedWidth: '72px',
      expandedWidth: '256px',
      ...(compact ? { compact } : {}),
    }) as Node;
  // A store-free stand-in for the window's width, since this package names no store.
  const compact = { $: 'win.narrow' };

  const value = (prop: unknown, roots: Record<string, unknown>) => {
    if (!prop || typeof prop !== 'object' || !('$' in prop)) return prop;
    const env = { root: (name: string) => ({ bound: name in roots, value: roots[name] }), call: () => undefined };
    return evaluateExpression(parseExpression((prop as { $: string }).$), env);
  };
  const at = (narrow: boolean, expanded: boolean) => ({ win: { narrow }, local: { expanded } });

  it('is a bar the width of the window while shut, showing only its header', () => {
    const rail = shell(compact);
    const roots = at(true, false);
    expect(value(rail.props?.width, roots)).toBe('100%');
    expect(value(rail.props?.height, roots)).toBe('56px');
    expect(rail.children?.[0]).toBe(header);
    // The rows and the foot are put away, not unmounted, so a folded group is still folded later.
    expect(value(rail.children?.[1].props?.display, roots)).toBe('none');
    expect(value(rail.children?.[2].props?.display, roots)).toBe('none');
  });

  it('covers the window while open', () => {
    const rail = shell(compact);
    const roots = at(true, true);
    expect(value(rail.props?.width, roots)).toBe('100%');
    expect(value(rail.props?.height, roots)).toBe('100%');
    expect(value(rail.children?.[1].props?.display, roots)).toBe('flex');
    expect(value(rail.children?.[2].props?.display, roots)).toBe('flex');
  });

  it('is the ordinary rail when the window is wide', () => {
    const rail = shell(compact);
    expect(value(rail.props?.width, at(false, false))).toBe('72px');
    expect(value(rail.props?.width, at(false, true))).toBe('256px');
    expect(value(rail.props?.height, at(false, false))).toBe('100%');
    expect(value(rail.children?.[1].props?.display, at(false, false))).toBe('flex');
    // And the pointer opens it only there.
    expect(rail.props?.onMouseEnter).toEqual({
      $if: { condition: { $: '!win.narrow' }, then: { $setLocal: 'expanded', value: true } },
    });
  });

  it('is unchanged for a rail that is never compact', () => {
    const rail = shell();
    expect(rail.props?.height).toBe('100%');
    expect(rail.children?.[1].props?.display).toBeUndefined();
    expect(rail.props?.onMouseEnter).toEqual({ $setLocal: 'expanded', value: true });
  });

  it('draws not even its bar while something has the whole window', () => {
    /*
      `barHidden` — the caller's read of `layoutStore.chromeCovered`, a store-free stand-in here —
      takes the shut bar away while a cover holds the whole window, chrome and all. A bar left
      drawn would stand over a cover it can no longer be cleared of.
    */
    const rail = railShell({
      header,
      children: [{ type: 'we-text', children: ['Row'] }],
      compact,
      barHidden: { $: 'win.covered' },
    }) as Node;
    const covered = { win: { narrow: true, covered: true }, local: { expanded: false } };
    expect(value(rail.props?.display, covered)).toBe('none');
    // Not a state it is in for any lesser reason: an ordinary shut bar, a wide window, an open rail.
    expect(value(rail.props?.display, { win: { narrow: true, covered: false }, local: { expanded: false } })).toBe(
      'flex',
    );
    expect(value(rail.props?.display, { win: { narrow: false, covered: true }, local: { expanded: false } })).toBe(
      'flex',
    );
    expect(value(rail.props?.display, { win: { narrow: true, covered: true }, local: { expanded: true } })).toBe(
      'flex',
    );
  });

  it('has no bar to hide where nobody says one could be — `display` stays the children’s', () => {
    expect(shell(compact).props?.display).toBeUndefined();
    expect(shell().props?.display).toBeUndefined();
  });

  it('shuts behind a press only while compact', () => {
    expect(closeWhenCompact(compact)).toEqual({
      $if: { condition: compact, then: { $setLocal: 'expanded', value: false } },
    });
  });

  it('shuts what a caller calls shut — a lane is not the rail’s local', () => {
    // The Coasys tree is a PanelLane on a phone: its rows fold the lane, not `expanded`.
    const fold = { $invoke: 'layout.setLaneCollapsed', args: ['tree', true] };
    expect(closeWhenCompact(compact, fold)).toEqual({ $if: { condition: compact, then: fold } });
  });
});

describe('a place on the rail', () => {
  const place = railTile({
    label: 'October pilot',
    avatar: { src: '', name: 'October pilot' },
    active: { $: 'isHere' },
  });
  const json = JSON.stringify(place);

  it('draws its pip at the size, corner and colour the theme gives the rail’s pip part', () => {
    expect(json).toContain('var(--we-theme-rail__pip-width, 5px)');
    expect(json).toContain('var(--we-theme-rail__pip-height, 10px)');
    expect(json).toContain('var(--we-theme-rail__pip-radius, 0 4px 4px 0)');
    expect(json).toContain('var(--we-theme-rail__pip-fill, var(--we-role-text))');
  });

  it('steps back off screen as far as the theme’s place part says', () => {
    expect(json).toContain('var(--we-theme-rail__place-opacity, 0.5)');
    expect(json).toContain('saturate(var(--we-theme-rail__place-saturation, 0.55))');
  });
});
