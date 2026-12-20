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
