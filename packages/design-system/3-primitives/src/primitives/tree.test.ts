/**
 * `we-tree` and `we-tree-item`: one root, rows nesting to any depth, and the keyboard over all of
 * them as one list.
 *
 * Driven in jsdom, as the other primitives' contracts are: what is under test is the decision — which
 * row the tab stop is on, where an arrow key moves it, what a press reports — not how it looks.
 */
import './tree';

import { afterEach, describe, expect, it } from 'vitest';

interface ItemEl extends HTMLElement {
  value: string;
  label: string;
  open: boolean;
  expandable: boolean;
  selected: boolean;
  tabStop: boolean;
  level: number;
  updateComplete: Promise<unknown>;
}
interface TreeEl extends HTMLElement {
  selected: string;
  updateComplete: Promise<unknown>;
}

/** A tree from a nested description: `[value, label, children?, open?]`. */
type Row = [string, string, Row[]?, boolean?];

function item([value, label, children = [], open = false]: Row): ItemEl {
  const el = document.createElement('we-tree-item') as ItemEl;
  el.value = value;
  el.open = open;
  el.append(label);
  for (const child of children) {
    const node = item(child);
    node.slot = 'children';
    el.appendChild(node);
  }
  return el;
}

async function makeTree(rows: Row[], selected = ''): Promise<TreeEl> {
  const tree = document.createElement('we-tree') as TreeEl;
  tree.selected = selected;
  for (const row of rows) tree.appendChild(item(row));
  document.body.appendChild(tree);
  await settle(tree);
  return tree;
}

async function settle(tree: TreeEl) {
  await tree.updateComplete;
  for (const el of tree.querySelectorAll<ItemEl>('we-tree-item')) await el.updateComplete;
  // The tree re-syncs on a mutation, which lands after a microtask.
  await new Promise((resolve) => setTimeout(resolve, 0));
  await tree.updateComplete;
  for (const el of tree.querySelectorAll<ItemEl>('we-tree-item')) await el.updateComplete;
}

const byValue = (tree: TreeEl, value: string) => tree.querySelector<ItemEl>(`we-tree-item[value="${value}"]`)!;
const rowOf = (el: ItemEl) => el.shadowRoot!.querySelector<HTMLElement>('[part="row"]')!;
const press = (el: ItemEl, key: string) =>
  rowOf(el).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, composed: true }));
const focused = (tree: TreeEl) =>
  [...tree.querySelectorAll<ItemEl>('we-tree-item')].find((el) => el.shadowRoot!.activeElement === rowOf(el))?.value;

afterEach(() => {
  document.body.innerHTML = '';
});

describe('a tree', () => {
  const rows: Row[] = [
    [
      'root',
      'Root',
      [
        ['a', 'Alpha', [['a1', 'Alpha one']], true],
        ['b', 'Beta'],
      ],
      true,
    ],
    ['calls', 'Calls', [['c1', 'Call one']]],
    ['people', 'People'],
  ];

  it('gives exactly one row the tab stop: the selected one, else the first', async () => {
    const tree = await makeTree(rows, 'b');
    const stops = [...tree.querySelectorAll<ItemEl>('we-tree-item')].filter((el) => el.tabStop);
    expect(stops.map((el) => el.value)).toEqual(['b']);
    expect(byValue(tree, 'b').selected).toBe(true);

    const fresh = await makeTree(rows);
    expect(
      [...fresh.querySelectorAll<ItemEl>('we-tree-item')].filter((el) => el.tabStop).map((el) => el.value),
    ).toEqual(['root']);
  });

  it('indents a row by its depth and says it to a screen reader', async () => {
    const tree = await makeTree(rows);
    expect(byValue(tree, 'root').level).toBe(0);
    expect(byValue(tree, 'a1').level).toBe(2);
    expect(rowOf(byValue(tree, 'a1')).getAttribute('aria-level')).toBe('3');
    expect(tree.shadowRoot!.querySelector('[role="tree"]')).toBeTruthy();
  });

  it('walks the visible rows as one list, skipping the inside of closed ones', async () => {
    const tree = await makeTree(rows);
    rowOf(byValue(tree, 'a1')).focus();
    press(byValue(tree, 'a1'), 'ArrowDown');
    expect(focused(tree)).toBe('b');
    press(byValue(tree, 'b'), 'ArrowDown');
    expect(focused(tree)).toBe('calls');
    // Calls is closed, so its call is not a row anybody can see.
    press(byValue(tree, 'calls'), 'ArrowDown');
    expect(focused(tree)).toBe('people');
    press(byValue(tree, 'people'), 'Home');
    expect(focused(tree)).toBe('root');
    press(byValue(tree, 'root'), 'End');
    expect(focused(tree)).toBe('people');
  });

  it('asks to open on Right and close on Left, and steps in and out of open rows', async () => {
    const tree = await makeTree(rows);
    const calls = byValue(tree, 'calls');
    const asked: boolean[] = [];
    calls.addEventListener('openchange', (event) =>
      asked.push((event as unknown as CustomEvent<{ open: boolean }>).detail.open),
    );
    rowOf(calls).focus();
    press(calls, 'ArrowRight');
    expect(asked).toEqual([true]);

    // Open, Right steps in; Left from a child steps out to its parent.
    rowOf(byValue(tree, 'a')).focus();
    press(byValue(tree, 'a'), 'ArrowRight');
    expect(focused(tree)).toBe('a1');
    press(byValue(tree, 'a1'), 'ArrowLeft');
    expect(focused(tree)).toBe('a');
    const aAsked: boolean[] = [];
    byValue(tree, 'a').addEventListener('openchange', (event) =>
      aAsked.push((event as unknown as CustomEvent<{ open: boolean }>).detail.open),
    );
    press(byValue(tree, 'a'), 'ArrowLeft');
    expect(aAsked).toEqual([false]);
  });

  it('reports the row chosen by a click or by Enter, and leaves the choosing to the template', async () => {
    const tree = await makeTree(rows);
    const chosen: string[] = [];
    tree.addEventListener('select', (event) => chosen.push((event as CustomEvent<{ value: string }>).detail.value));
    rowOf(byValue(tree, 'people')).click();
    press(byValue(tree, 'b'), 'Enter');
    expect(chosen).toEqual(['people', 'b']);
    // Nothing selected itself: that is the tree's `selected`, which the template sets.
    expect(byValue(tree, 'people').selected).toBe(false);
  });

  describe('a heading', () => {
    const withHeading: Row[] = [
      [
        'group',
        'Group',
        [
          ['h', 'Shapes'],
          ['s1', 'One'],
          ['s2', 'Two'],
        ],
        true,
      ],
    ];
    const make = async (selected = '') => {
      const tree = await makeTree(withHeading, selected);
      (byValue(tree, 'h') as ItemEl & { heading: boolean }).heading = true;
      await settle(tree);
      return tree;
    };

    it('is never chosen, by click, key or selection, and starts no drag', async () => {
      const tree = await make('h');
      const chosen: string[] = [];
      const dragged: string[] = [];
      tree.addEventListener('select', (event) => chosen.push((event as CustomEvent<{ value: string }>).detail.value));
      tree.addEventListener('rowdrag', (event) => dragged.push((event as CustomEvent<{ value: string }>).detail.value));
      rowOf(byValue(tree, 'h')).click();
      expect(chosen).toEqual([]);
      expect(byValue(tree, 'h').selected).toBe(false);
      rowOf(byValue(tree, 'h')).dispatchEvent(
        new PointerEvent('pointerdown', {
          button: 0,
          clientX: 0,
          clientY: 0,
          pointerId: 1,
          bubbles: true,
          composed: true,
        }),
      );
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: 30, clientY: 0, pointerId: 1 }));
      window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
      expect(dragged).toEqual([]);
    });

    it('is no stop for the keyboard and no role for a screen reader', async () => {
      const tree = await make();
      expect(byValue(tree, 'h').tabStop).toBe(false);
      expect(rowOf(byValue(tree, 'h')).getAttribute('role')).toBe('presentation');
      expect(rowOf(byValue(tree, 'h')).hasAttribute('tabindex')).toBe(false);
      rowOf(byValue(tree, 'group')).focus();
      press(byValue(tree, 'group'), 'ArrowDown');
      expect(focused(tree)).toBe('s1');
      press(byValue(tree, 's1'), 'ArrowUp');
      expect(focused(tree)).toBe('group');
    });
  });

  it('leaves a press on a control in the row to the control, however deep it lands', async () => {
    const tree = await makeTree(rows);
    const chosen: string[] = [];
    tree.addEventListener('select', (event) => chosen.push((event as CustomEvent<{ value: string }>).detail.value));
    // A + at the end of a row: a button whose glyph sits in its own shadow root, as `we-button`'s does.
    const button = document.createElement('we-button');
    const glyph = document.createElement('span');
    button.attachShadow({ mode: 'open' }).appendChild(glyph);
    byValue(tree, 'people').appendChild(button);
    glyph.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    expect(chosen).toEqual([]);
    // The rest of the row is still the row's.
    rowOf(byValue(tree, 'people')).click();
    expect(chosen).toEqual(['people']);
  });

  describe('dragging a row out', () => {
    /** A pointer event: jsdom has no `PointerEvent`, so a mouse event carrying the pointer's id stands in. */
    const pointer = (type: string, x: number, y: number, target: EventTarget, pointerId = 1) => {
      const event = new MouseEvent(type, { bubbles: true, composed: true, clientX: x, clientY: y, button: 0 });
      Object.defineProperty(event, 'pointerId', { value: pointerId });
      target.dispatchEvent(event);
    };

    const watch = (tree: TreeEl) => {
      const log: string[] = [];
      const drags: unknown[] = [];
      tree.addEventListener('select', (e) => log.push((e as CustomEvent<{ value: string }>).detail.value));
      tree.addEventListener('rowdrag', (e) => drags.push((e as CustomEvent).detail));
      return { log, drags };
    };

    it('says a press that travels past the threshold is a drag, once, and the click that ends it does not select', async () => {
      const tree = await makeTree(rows);
      const { log, drags } = watch(tree);
      const row = rowOf(byValue(tree, 'people'));
      pointer('pointerdown', 10, 10, row);
      pointer('pointermove', 12, 11, window);
      expect(drags).toEqual([]);
      pointer('pointermove', 30, 40, window);
      pointer('pointermove', 60, 80, window);
      expect(drags).toEqual([{ value: 'people', label: 'People', clientX: 30, clientY: 40, pointerId: 1 }]);
      pointer('pointerup', 60, 80, window);
      row.click();
      expect(log).toEqual([]);
      // Once the gesture is over, a click is a choice again.
      await new Promise((resolve) => setTimeout(resolve, 0));
      row.click();
      expect(log).toEqual(['people']);
    });

    // A row's text holds the rows under it, its badges and its controls: "CallsCall one" named nothing.
    it('names the row by its label, not by all the text under it', async () => {
      const tree = await makeTree(rows);
      const { drags } = watch(tree);
      const calls = byValue(tree, 'calls');
      calls.label = 'Calls';
      pointer('pointerdown', 10, 10, rowOf(calls));
      pointer('pointermove', 30, 40, window);
      pointer('pointerup', 30, 40, window);
      expect(drags).toEqual([{ value: 'calls', label: 'Calls', clientX: 30, clientY: 40, pointerId: 1 }]);
    });

    it('leaves a press that stays put to the click', async () => {
      const tree = await makeTree(rows);
      const { log, drags } = watch(tree);
      const row = rowOf(byValue(tree, 'people'));
      pointer('pointerdown', 10, 10, row);
      pointer('pointermove', 11, 11, window);
      pointer('pointerup', 11, 11, window);
      row.click();
      expect(drags).toEqual([]);
      expect(log).toEqual(['people']);
    });

    it('does not start a drag from a control in the row, or from another pointer', async () => {
      const tree = await makeTree(rows);
      const { drags } = watch(tree);
      const button = document.createElement('we-button');
      const glyph = document.createElement('span');
      button.attachShadow({ mode: 'open' }).appendChild(glyph);
      byValue(tree, 'people').appendChild(button);
      pointer('pointerdown', 10, 10, glyph);
      pointer('pointermove', 90, 90, window);
      pointer('pointerup', 90, 90, window);
      expect(drags).toEqual([]);
      pointer('pointerdown', 10, 10, rowOf(byValue(tree, 'people')), 1);
      pointer('pointermove', 90, 90, window, 2);
      expect(drags).toEqual([]);
      pointer('pointercancel', 90, 90, window, 1);
    });

    it('ends a press that was cancelled, as a touch the browser took to scroll is', async () => {
      const tree = await makeTree(rows);
      const { drags } = watch(tree);
      pointer('pointerdown', 10, 10, rowOf(byValue(tree, 'people')));
      pointer('pointercancel', 10, 10, window);
      pointer('pointermove', 90, 90, window);
      expect(drags).toEqual([]);
    });
  });

  it('moves to the next row starting with what is typed', async () => {
    const tree = await makeTree(rows);
    rowOf(byValue(tree, 'root')).focus();
    press(byValue(tree, 'root'), 'p');
    expect(focused(tree)).toBe('people');
  });

  it('shows a caret for a row whose children load when it opens', async () => {
    const tree = await makeTree([['lazy', 'Lazy']]);
    const lazy = byValue(tree, 'lazy');
    expect(rowOf(lazy).hasAttribute('aria-expanded')).toBe(false);
    lazy.expandable = true;
    await lazy.updateComplete;
    expect(rowOf(lazy).getAttribute('aria-expanded')).toBe('false');
  });

  const groupOf = (el: ItemEl) => el.shadowRoot!.querySelector('[part="children"]');
  const caretOf = (el: ItemEl) => el.shadowRoot!.querySelector<HTMLElement>('[part="caret"]')!;

  it('draws no group under an open row with nothing in it', async () => {
    // Open and empty drew an empty group and the gap above it: a press seemed to open the row onto
    // a sliver of space.
    const tree = await makeTree([['empty', 'Empty', [], true]]);
    expect(groupOf(byValue(tree, 'empty'))).toBeNull();
  });

  it('draws the group once rows arrive under an open row', async () => {
    const tree = await makeTree([['late', 'Late', [], true]]);
    const late = byValue(tree, 'late');
    const child = item(['late1', 'Late one']);
    child.slot = 'children';
    late.appendChild(child);
    await settle(tree);
    expect(groupOf(late)).not.toBeNull();
    expect(rowOf(late).getAttribute('aria-expanded')).toBe('true');
  });

  it('marks the row whose children hold the selected one as the active scope, and no other', async () => {
    const tree = await makeTree(rows, 'a1');
    const scoped = [...tree.querySelectorAll<ItemEl & { scope: boolean }>('we-tree-item')].filter((el) => el.scope);
    expect(scoped.map((el) => el.value)).toEqual(['a']);
    tree.selected = 'people';
    await settle(tree);
    // A top-level row is in no group, so nothing is the scope.
    expect([...tree.querySelectorAll<ItemEl & { scope: boolean }>('we-tree-item')].filter((el) => el.scope)).toEqual(
      [],
    );
  });

  it('keeps the caret slot on a leaf at every depth, so children sit a step in from their parent', async () => {
    // A nested leaf dropped the slot, and its glyph landed in the same column as a top-level leaf's.
    const tree = await makeTree(rows);
    for (const leaf of ['b', 'a1', 'people']) {
      const caret = caretOf(byValue(tree, leaf));
      expect(caret.hasAttribute('data-leaf'), leaf).toBe(true);
      expect(caret.hasAttribute('data-nested-leaf'), leaf).toBe(false);
    }
  });
});

describe('a tree with people on its rows', () => {
  const rows: Row[] = [
    ['root', 'Root', [['a', 'Alpha', [['a1', 'Alpha one']], true]], true],
    ['calls', 'Calls', [['c1', 'Call one']]],
  ];
  const ana = { did: 'did:ana', name: 'Ana', image: '', at: 'a' };
  const ben = { did: 'did:ben', name: 'Ben', image: '', at: 'c1' };
  const faces = (el: ItemEl, small: boolean) =>
    [...el.shadowRoot!.querySelectorAll<HTMLElement>('[part="face"]')].filter(
      (f) => f.hasAttribute('data-small') === small,
    );

  async function withPeople(people: (typeof ana)[]) {
    const tree = await makeTree(rows);
    (tree as TreeEl & { presence: unknown }).presence = people;
    await settle(tree);
    return tree;
  }

  it('draws a full face on the row a person is on, named in its tooltip', async () => {
    const tree = await withPeople([ana]);
    const [face] = faces(byValue(tree, 'a'), false);
    expect(face?.title).toBe('Ana');
    expect(face?.textContent).toBe('A');
  });

  it('draws a small face on the nearest open row above one folded away', async () => {
    // c1 sits under the closed Calls row.
    const tree = await withPeople([ben]);
    expect(faces(byValue(tree, 'c1'), false)).toHaveLength(0);
    expect(faces(byValue(tree, 'calls'), true)).toHaveLength(1);
    expect(faces(byValue(tree, 'calls'), false)).toHaveLength(0);
  });

  it('moves the small face back to the row when its parent opens', async () => {
    const tree = await withPeople([ben]);
    byValue(tree, 'calls').open = true;
    await settle(tree);
    expect(faces(byValue(tree, 'c1'), false)).toHaveLength(1);
    expect(faces(byValue(tree, 'calls'), true)).toHaveLength(0);
  });

  it('shows three faces and a count for the rest, and ignores a row this tree lacks', async () => {
    const crowd = ['1', '2', '3', '4', '5'].map((n) => ({ ...ana, did: `did:${n}`, name: `P${n}` }));
    const tree = await withPeople([...crowd, { ...ana, did: 'did:x', at: 'nowhere' }]);
    const row = byValue(tree, 'a');
    expect(faces(row, false)).toHaveLength(3);
    expect(row.shadowRoot!.querySelector('[part="face-count"]')?.textContent).toBe('+2');
  });

  it('says where it is when the selection moves, once per value', async () => {
    const tree = await makeTree(rows);
    const seen: string[] = [];
    tree.addEventListener('selectedchange', (e) => seen.push((e as CustomEvent<{ value: string }>).detail.value));
    tree.selected = 'a';
    await settle(tree);
    tree.selected = 'a';
    await settle(tree);
    tree.selected = 'calls';
    await settle(tree);
    expect(seen).toEqual(['a', 'calls']);
  });
});

describe('a row that is a switch', () => {
  const row = (tree: TreeEl, value: string) =>
    byValue(tree, value).shadowRoot!.querySelector<HTMLElement>('[part="row"]')!;

  it("says checked or not, apart from the tree's selected row, and says nothing when it is not a switch", async () => {
    const tree = await makeTree([
      ['a', 'Transcript'],
      ['b', 'Canvas'],
      ['c', 'Interpretation'],
    ]);
    expect(row(tree, 'a').hasAttribute('aria-checked')).toBe(false);
    byValue(tree, 'a').setAttribute('pressed', '');
    (byValue(tree, 'b') as ItemEl & { pressed?: boolean }).pressed = false;
    (byValue(tree, 'c') as ItemEl & { pressed?: boolean }).pressed = true;
    await settle(tree);
    expect(row(tree, 'a').getAttribute('aria-checked')).toBe('true');
    expect(row(tree, 'b').getAttribute('aria-checked')).toBe('false');
    expect(row(tree, 'c').getAttribute('aria-checked')).toBe('true');
    // Two are on at once, and none of them is the tree's selected row.
    expect(tree.selected).toBe('');
    expect(row(tree, 'a').getAttribute('aria-selected')).toBe('false');
    expect(byValue(tree, 'c').hasAttribute('pressed')).toBe(true);
    expect(byValue(tree, 'b').hasAttribute('pressed')).toBe(false);
  });
});
