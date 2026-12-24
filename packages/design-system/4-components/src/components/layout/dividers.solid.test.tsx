/**
 * `dividers` on a box: the attribute the dividers sheet draws from, on the side facing the previous
 * child, and the sheet itself, put in the document once. The drawing is covered in a browser (see
 * themeVocabulary.browser.test.ts in @we/primitives).
 */
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it } from 'vitest';

import { Card } from './Card/Card.solid';
import { Column } from './Column/Column.solid';
import { Row } from './Row/Row.solid';

let dispose: (() => void) | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  dispose?.();
  host?.remove();
});

function draw(box: () => unknown): HTMLElement {
  host = document.createElement('div');
  document.body.append(host);
  dispose = render(box as () => never, host);
  return host.firstElementChild as HTMLElement;
}

describe('rules between the children of a box', () => {
  it("names the side of each later child the rule is on, and the line's style", () => {
    expect(draw(() => <Column dividers>x</Column>).getAttribute('data-we-dividers')).toBe('top');
    dispose?.();
    expect(draw(() => <Row dividers="dashed">x</Row>).getAttribute('data-we-dividers')).toBe('left dashed');
    dispose?.();
    expect(
      draw(() => (
        <Row dividers reverse>
          x
        </Row>
      )).getAttribute('data-we-dividers'),
    ).toBe('right');
    dispose?.();
    expect(
      draw(() => (
        <Card direction="row" dividers="double">
          x
        </Card>
      )).getAttribute('data-we-dividers'),
    ).toBe('left double');
  });

  it('sets the look of a divider variant the theme names on the box', () => {
    const el = draw(() => <Column dividers="strong">x</Column>);
    expect(el.getAttribute('data-we-dividers')).toBe('top');
    expect(el.style.getPropertyValue('--we-dividers-color')).toContain('--we-theme-divider--strong-border');
    expect(el.style.getPropertyValue('--we-dividers-width')).toContain('--we-theme-divider--strong-border-width');
    dispose?.();
    // A style word is the sheet's, and sets nothing on the box.
    expect(draw(() => <Column dividers="dashed">x</Column>).style.getPropertyValue('--we-dividers-color')).toBe('');
  });

  it('draws none, and writes no style for them, where the box has none', () => {
    const el = draw(() => <Column>x</Column>);
    expect(el.hasAttribute('data-we-dividers')).toBe(false);
    expect(el.getAttribute('style') ?? '').not.toContain('divider');
  });

  it('puts the sheet in the document once', () => {
    draw(() => (
      <Column dividers>
        <Column dividers>x</Column>
      </Column>
    ));
    const sheets = document.head.querySelectorAll('style[data-we-dividers]');
    expect(sheets).toHaveLength(1);
    expect(sheets[0].textContent).toContain("[data-we-dividers~='top'] > *:not([data-we-boxless]):not(:first-child)");
  });
});

describe('a box that draws none', () => {
  it('is marked so a stylesheet can look through it, and only while it draws none', () => {
    const [display, setDisplay] = createSignal<'contents' | 'flex'>('contents');
    const el = draw(() => <Column display={display()}>x</Column>);
    expect(el.hasAttribute('data-we-boxless')).toBe(true);
    setDisplay('flex');
    expect(el.hasAttribute('data-we-boxless')).toBe(false);
    dispose?.();
    expect(draw(() => <Column styles={{ display: 'contents' }}>x</Column>).hasAttribute('data-we-boxless')).toBe(true);
    dispose?.();
    expect(draw(() => <Column>x</Column>).hasAttribute('data-we-boxless')).toBe(false);
    dispose?.();
    // With a state of its own its display is written as a variable, and it still draws no box.
    const withState = draw(() => (
      <Column display="contents" hoverProps={{ color: 'text-muted' }}>
        x
      </Column>
    ));
    expect(withState.style.display).toBe('');
    expect(withState.hasAttribute('data-we-boxless')).toBe(true);
  });
});

describe('a box that re-points roles', () => {
  it('is marked for the theme where it has a tone or is an inverse surface, and only there', () => {
    expect(draw(() => <Column tone="teal">x</Column>).hasAttribute('data-we-role-scope')).toBe(true);
    dispose?.();
    expect(draw(() => <Card bg="surface-inverse">x</Card>).hasAttribute('data-we-role-scope')).toBe(true);
    dispose?.();
    expect(draw(() => <Row bg="surface">x</Row>).hasAttribute('data-we-role-scope')).toBe(false);
  });
});
