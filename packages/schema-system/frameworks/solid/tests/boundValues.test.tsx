/**
 * Two node-level values a template computes rather than writes out: a subtree's `theme`, and the one
 * value `$single` names for its children.
 *
 * A list of themes drawn each in itself, and a page about the record its address names, both need
 * them: the theme a card is drawn in is the row's, and the record a page is about is one entry of a
 * store's list. Written out, neither can be said.
 */
import { render } from '@solidjs/testing-library';
import type { SchemaNode } from '@we/schema-shared';
import { createSignal } from 'solid-js';
import { describe, expect, it } from 'vitest';

import { RenderSchema } from '../src/SchemaRenderer';
import type { ComponentRegistry } from '../src/types';

const registry: ComponentRegistry = {
  Box: (props: { testid?: string; children?: unknown }) => (
    <div data-testid={props.testid}>{props.children as never}</div>
  ),
};

const accentOf = (el: Element | null | undefined) =>
  (el?.parentElement as HTMLElement | null)?.style.getPropertyValue('--we-color-accent-hue') ?? '';

describe('a theme answered by an expression', () => {
  it('draws each row in the theme the row carries, and follows it as it changes', () => {
    const [themes, setThemes] = createSignal([
      { id: 'a', overrides: { themeName: 'a', accentHue: 30 } },
      { id: 'b', overrides: { themeName: 'b', accentHue: 200 } },
    ]);
    const stores = {
      library: {
        get themes() {
          return themes();
        },
      },
    };
    const node: SchemaNode = {
      type: 'Box',
      children: [
        {
          type: '$each',
          props: { items: { $: 'library.themes' }, as: 'theme' },
          children: [
            { type: 'Box', theme: { $: 'theme.overrides' }, props: { testid: { $: 'theme.id' } }, children: ['Aa'] },
          ],
        },
      ],
    };
    const view = render(() => <RenderSchema node={node} stores={stores} registry={registry} />);
    const a = view.getByTestId('a');
    const b = view.getByTestId('b');
    expect(a.parentElement?.getAttribute('data-we-theme')).toBe('a');
    expect(b.parentElement?.getAttribute('data-we-theme')).toBe('b');
    // Each is its own theme root: the two carry different variables.
    const before = [accentOf(a), accentOf(b)];
    expect(before[0]).not.toBe('');
    expect(before[0]).not.toBe(before[1]);

    setThemes([
      { id: 'a', overrides: { themeName: 'a2', accentHue: 120 } },
      { id: 'b', overrides: { themeName: 'b', accentHue: 200 } },
    ]);
    expect(view.getByTestId('a').parentElement?.getAttribute('data-we-theme')).toBe('a2');
  });

  it('reads parameters kept as JSON text, as a theme list carries them, and nothing from text that is not', () => {
    const stores = {
      library: {
        themes: [
          { id: 'kept', overrides: JSON.stringify({ themeName: 'kept', accentHue: 30 }) },
          { id: 'broken', overrides: '{ not json' },
          { id: 'word', overrides: '"slate"' },
        ],
      },
    };
    const node: SchemaNode = {
      type: 'Box',
      children: [
        {
          type: '$each',
          props: { items: { $: 'library.themes' }, as: 'theme' },
          children: [
            { type: 'Box', theme: { $: 'theme.overrides' }, props: { testid: { $: 'theme.id' } }, children: ['Aa'] },
          ],
        },
      ],
    };
    const view = render(() => <RenderSchema node={node} stores={stores} registry={registry} />);
    expect(view.getByTestId('kept').parentElement?.getAttribute('data-we-theme')).toBe('kept');
    expect(accentOf(view.getByTestId('kept'))).not.toBe('');
    expect(accentOf(view.getByTestId('broken'))).toBe('');
    expect(accentOf(view.getByTestId('word'))).toBe('');
  });

  it('draws in the theme around it while the expression answers nothing', () => {
    const [theme, setTheme] = createSignal<Record<string, unknown> | undefined>({ themeName: 'x', accentHue: 30 });
    const stores = {
      page: {
        get theme() {
          return theme();
        },
      },
    };
    const node: SchemaNode = { type: 'Box', theme: { $: 'page.theme' }, props: { testid: 'box' }, children: ['Aa'] };
    const view = render(() => <RenderSchema node={node} stores={stores} registry={registry} />);
    expect(accentOf(view.getByTestId('box'))).not.toBe('');
    setTheme(undefined);
    // Taken off, not left behind: what was applied is cleared.
    expect(accentOf(view.getByTestId('box'))).toBe('');
    expect(view.getByTestId('box').parentElement?.getAttribute('data-we-theme')).toBeNull();
  });
});

describe('$single over an expression', () => {
  it('names one value for its children, draws nothing while there is none, and keeps up with it', () => {
    const [entries, setEntries] = createSignal<Array<{ id: string; name: string }>>([]);
    const stores = {
      catalog: {
        get entries() {
          return entries();
        },
      },
    };
    const node: SchemaNode = {
      type: 'Box',
      children: [
        {
          type: '$single',
          props: { item: { $: "find(catalog.entries, { id: 'two' })" }, as: 'entry' },
          children: [{ type: 'Box', props: { testid: 'name' }, children: [{ $: 'entry.name' }] }],
        },
      ],
    };
    const view = render(() => <RenderSchema node={node} stores={stores} registry={registry} />);
    expect(view.queryByTestId('name')).toBeNull();

    setEntries([
      { id: 'one', name: 'First' },
      { id: 'two', name: 'Second' },
    ]);
    const drawn = view.getByTestId('name');
    expect(drawn.textContent).toBe('Second');

    setEntries([
      { id: 'one', name: 'First' },
      { id: 'two', name: 'Second, renamed' },
    ]);
    // The same element, updated where it is rather than drawn again.
    expect(view.getByTestId('name')).toBe(drawn);
    expect(drawn.textContent).toBe('Second, renamed');

    setEntries([]);
    expect(view.queryByTestId('name')).toBeNull();
  });

  /*
    The Library's featured composition is a `$single` over `lib.compositions[local.hero]`. Moving it
    from the first composition to the second wrote the second's pictures into the first's own list,
    so the grid below showed the second twice, and moving back showed the second under the first's
    name.
  */
  it('moving from one value to another leaves both as they were', () => {
    const list = [
      { id: 'a', name: 'A', screens: [{ src: 'a.webp' }] },
      { id: 'b', name: 'B', screens: [{ src: 'b.webp' }] },
    ];
    const before = JSON.stringify(list);
    const [at, setAt] = createSignal(0);
    const stores = {
      catalog: {
        get entries() {
          return list;
        },
        get at() {
          return at();
        },
      },
    };
    const node: SchemaNode = {
      type: 'Box',
      children: [
        {
          type: '$single',
          props: { item: { $: 'catalog.entries[catalog.at]' }, as: 'entry' },
          children: [{ type: 'Box', props: { testid: 'shot' }, children: [{ $: 'first(entry.screens).src' }] }],
        },
      ],
    };
    const view = render(() => <RenderSchema node={node} stores={stores} registry={registry} />);
    expect(view.getByTestId('shot').textContent).toBe('a.webp');
    setAt(1);
    expect(view.getByTestId('shot').textContent).toBe('b.webp');
    setAt(0);
    expect(view.getByTestId('shot').textContent).toBe('a.webp');
    expect(JSON.stringify(list)).toBe(before);
  });
});
