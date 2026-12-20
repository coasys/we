/**
 * The theme reaches a Card as it reaches a primitive: a gradient fill and glass, each left alone
 * where the node says otherwise.
 */
import { render } from 'solid-js/web';
import { afterEach, describe, expect, it } from 'vitest';

import { Card } from './Card.solid';

let dispose: (() => void) | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  dispose?.();
  host?.remove();
});

function styleOf(props: Record<string, unknown>): CSSStyleDeclaration {
  host = document.createElement('div');
  document.body.append(host);
  dispose = render(() => <Card {...props}>x</Card>, host);
  return (host.firstElementChild as HTMLElement).style;
}

describe("a card's theme keys", () => {
  it("reads the theme's gradient fill and glass", () => {
    const style = styleOf({});
    expect(style.getPropertyValue('background-image')).toContain('--we-theme-card-fill-image');
    expect(style.getPropertyValue('backdrop-filter')).toContain('--we-theme-card-glass');
  });

  it("reads the theme's slant for its words, and the node's own over it", () => {
    expect(styleOf({}).getPropertyValue('font-style')).toContain('--we-theme-card-font-style');
    dispose?.();
    host?.remove();
    expect(styleOf({ fontStyle: 'normal' }).getPropertyValue('font-style')).toBe('normal');
  });

  it('falls back to no filter where the theme has no blur, never blur(0px)', () => {
    const style = styleOf({});
    expect(style.getPropertyValue('--we-surface-backdrop')).toBe('blur(var(--we-theme-surface-blur))');
    expect(style.getPropertyValue('backdrop-filter')).toContain('var(--we-surface-backdrop, none)');
    expect(style.getPropertyValue('backdrop-filter')).not.toContain('0px');
  });

  it("keeps the node's own background and backdrop", () => {
    const style = styleOf({ bg: 'gradient-accent', backdropFilter: 'blur(2px)' });
    expect(style.getPropertyValue('background-image')).not.toContain('fill-image');
    expect(style.getPropertyValue('backdrop-filter')).toBe('blur(2px)');
  });
});

describe('a kind and a size of card the theme names', () => {
  const order = (value: string, names: string[]) => names.map((name) => value.indexOf(name));

  it("reads the variant's keys ahead of the card's, in its states too", () => {
    const style = styleOf({ variant: 'feature' });
    const padding = style.getPropertyValue('padding');
    const [variant, own] = order(padding, ['--we-theme-card--feature-padding', '--we-theme-card-padding']);
    expect(variant).toBeGreaterThanOrEqual(0);
    expect(own).toBeGreaterThan(variant);
    expect(style.getPropertyValue('background-color')).toContain('--we-theme-card--feature-fill');
    expect(style.getPropertyValue('border-top-width')).toContain('--we-theme-card--feature-border-width');
    expect(style.getPropertyValue('backdrop-filter')).toContain('--we-theme-card--feature-glass');
    expect(host?.firstElementChild?.getAttribute('data-we-variant')).toBe('feature');
    const sheet = document.head.querySelector("style[data-we-component-states='card--feature']");
    expect(sheet?.textContent).toContain("[data-we-component='card'][data-we-variant='feature']:hover");
    expect(sheet?.textContent).toContain('--we-theme-card--feature-hover-fill');
  });

  it("reads the size's keys behind a variant's and ahead of the card's", () => {
    const padding = styleOf({ variant: 'stat', size: 'sm' }).getPropertyValue('padding');
    const [variant, size, own] = order(padding, [
      '--we-theme-card--stat-padding',
      '--we-theme-card-size-sm-padding',
      '--we-theme-card-padding',
    ]);
    expect(variant).toBeGreaterThanOrEqual(0);
    expect(size).toBeGreaterThan(variant);
    expect(own).toBeGreaterThan(size);
  });

  it('reads only the card where it names neither', () => {
    const style = styleOf({});
    expect(style.getPropertyValue('padding')).not.toMatch(/--we-theme-card--|size-/);
    expect(host?.firstElementChild?.hasAttribute('data-we-variant')).toBe(false);
  });
});
