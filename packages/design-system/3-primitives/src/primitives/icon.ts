import { tokenVar } from '@we/design-utils';
import { SIZE_ALIASES } from '@we/tokens';
import { css, html } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { unsafeHTML } from 'lit/directives/unsafe-html.js';

import { LayoutElement } from '../shared/design-system-element';
import { applySizeLength } from '../shared/sizeStep';
import sharedStyles from '../shared/styles';
import { IconSize, IconWeight } from '../types';

// Module-level SVG cache — holds resolved strings or pending promises
const svgCache = new Map<string, string | Promise<string>>();

// Configurable icon resolver
let iconResolver: ((name: string, weight: IconWeight) => string | Promise<string>) | null = null;

/**
 * Set a custom icon resolver to control how SVG icons are loaded.
 * Useful for bundling icons or using a custom CDN.
 * @param resolver Function that returns SVG string or URL given name + weight
 */
export function setIconResolver(resolver: (name: string, weight: IconWeight) => string | Promise<string>) {
  iconResolver = resolver;
  svgCache.clear(); // Clear cache when resolver changes
}

const CDN_BASE = 'https://cdn.jsdelivr.net/npm/@phosphor-icons/core@2.1.1/assets';

/** Build a CDN URL for a Phosphor icon by name and weight. */
export function buildCdnUrl(name: string, weight: IconWeight): string {
  const fileName = weight === 'regular' ? name : `${name}-${weight}`;
  return `${CDN_BASE}/${weight}/${fileName}.svg`;
}

/** Returns true for phosphor icon names (kebab-case ASCII), false for emoji/other */
export function isPhosphorName(name: string): boolean {
  return /^[a-z][a-z0-9-]*$/.test(name);
}

/** Strip dangerous elements/attributes from SVG strings */
function sanitizeSvg(raw: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(raw, 'image/svg+xml');
  const svg = doc.querySelector('svg');
  if (!svg) return '';

  // Remove script elements and event handler attributes
  const dangerous = svg.querySelectorAll('script, foreignObject, use[href^="data:"], use[xlink\\:href^="data:"]');
  dangerous.forEach((el) => el.remove());

  // Remove event handler attributes from all elements
  const allElements = svg.querySelectorAll('*');
  allElements.forEach((el) => {
    const attrs = Array.from(el.attributes);
    for (const attr of attrs) {
      if (attr.name.startsWith('on') || (attr.name === 'href' && !el.tagName.match(/^(use|image)$/i))) {
        el.removeAttribute(attr.name);
      }
    }
  });

  return svg.outerHTML;
}

const styles = css`
  :host {
    --icon-color: currentColor;
    --icon-size: var(--we-context-icon-size, var(--we-size-md));
    display: flex;
    align-items: center;
    justify-content: center;
  }

  svg {
    width: var(--icon-size);
    height: var(--icon-size);
    fill: var(--icon-color);
  }

  :host([size='xxs']) {
    --icon-size: var(--we-size-xxs);
  }
  :host([size='xs']) {
    --icon-size: var(--we-size-xs);
  }
  :host([size='sm']) {
    --icon-size: var(--we-size-sm);
  }
  :host([size='md']) {
    --icon-size: var(--we-size-md);
  }
  :host([size='lg']) {
    --icon-size: var(--we-size-lg);
  }
  :host([size='xl']) {
    --icon-size: var(--we-size-xl);
  }
  :host([size='xxl']) {
    --icon-size: var(--we-size-xxl);
  }

  span[aria-hidden] {
    display: contents;
  }

  span[role='img'] {
    display: flex;
    align-items: center;
    justify-content: center;
    /* The box from the glyph's own size, so it holds where the size is in em (size text): set as
       var(--icon-size) here, an em would be read against the 0.75 below. */
    font-size: calc(var(--icon-size) * 0.75);
    width: calc(1em / 0.75);
    height: calc(1em / 0.75);
    line-height: 1;
    overflow: hidden;
    opacity: var(--we-icon-emoji-opacity, 1);
  }
`;

// Todo: allow users to pass in their own icon set

/*
  A theme's icon weight — `iconWeight`, written as --we-theme-icon-weight.

  The weight picks which drawing is fetched, so it cannot be a CSS value the glyph reads: the element
  has to know it. An icon with no weight of its own takes the nearest theme's, which is what lets a
  space's theme reach the icons in the space and not the app's.

  Read from the inline style of the elements a theme is applied to (applyThemeVars writes its
  variables there) by walking up through shadow roots, rather than from computed style: a style pass
  per icon is the cost a large tree cannot pay, and an inline read is a property lookup. A weight set
  in a stylesheet rather than through the setting is not seen. Read again whenever a theme is
  applied anywhere (the we-theme-change event @we/themes raises).
*/
const THEME_WEIGHT_VAR = '--we-theme-icon-weight';
const WEIGHTS = new Set<string>(['thin', 'light', 'regular', 'bold', 'fill', 'duotone']);
const followingTheme = new Set<Icon>();

function themeWeightAt(el: Element): IconWeight {
  let node: Node | null = el;
  while (node) {
    const raw = node instanceof HTMLElement ? node.style.getPropertyValue(THEME_WEIGHT_VAR).trim() : '';
    if (raw) return (WEIGHTS.has(raw) ? raw : 'regular') as IconWeight;
    node = node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
  }
  return 'regular';
}

if (typeof document !== 'undefined') {
  document.addEventListener('we-theme-change', () => {
    for (const icon of followingTheme) icon.readThemeWeight();
  });
}

@customElement('we-icon')
export default class Icon extends LayoutElement {
  static styles = [sharedStyles, styles];

  @property({ type: String, reflect: true }) name = '';
  @property({ type: String, reflect: true }) color = '';
  /**
   * A name (`xs`…`xxl`), a step of the size scale (`450`, 18px: 100 is 4px), `text` for the size of the
   * words around it (1.2em, the theme's `iconTextScale`), or a CSS length. Unset, the icon size its container publishes.
   */
  @property({ type: String, reflect: true }) size: IconSize = '';
  /** The drawing's weight. Unset, it is the theme's icon weight, and `regular` where none is set. */
  @property({ type: String, reflect: true }) weight: IconWeight | '' = '';
  @property({ type: String, reflect: true }) gradient = '';

  @state() private svg: string | undefined = undefined;
  @state() private error: boolean = false;
  /** The theme's weight where this icon sits, once read; null until then. */
  @state() private themeWeight: IconWeight | null = null;

  private get drawnWeight(): IconWeight {
    return this.weight || this.themeWeight || 'regular';
  }

  connectedCallback() {
    super.connectedCallback();
    followingTheme.add(this);
    this.readThemeWeight();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    followingTheme.delete(this);
  }

  /** The nearest theme's weight, for an icon with none of its own — see themeWeightAt. */
  readThemeWeight(): void {
    if (this.weight || !this.isConnected) return;
    const weight = themeWeightAt(this);
    if (weight !== this.themeWeight) this.themeWeight = weight;
  }

  private loadIcon() {
    if (!this.name) return;
    this.error = false;
    this.svg = undefined;

    const cacheKey = `${this.name}:${this.drawnWeight}`;

    if (!svgCache.has(cacheKey)) {
      const result = this.fetchIcon();
      if (typeof result === 'string') {
        // Synchronous resolution — cache the string directly
        svgCache.set(cacheKey, result);
      } else {
        // Async resolution — cache the promise and replace with resolved value
        const promise = result.then((svg) => {
          svgCache.set(cacheKey, svg);
          return svg;
        });
        svgCache.set(cacheKey, promise);
      }
    }

    const cached = svgCache.get(cacheKey)!;
    if (typeof cached === 'string') {
      this.svg = cached;
    } else {
      cached
        .then((svg) => {
          this.svg = svg;
        })
        .catch((e) => {
          console.warn(`Failed to load icon "${this.name}":`, e);
          svgCache.delete(cacheKey);
          this.error = true;
        });
    }
  }

  private fetchIcon(): string | Promise<string> {
    if (iconResolver) {
      const result = iconResolver(this.name, this.drawnWeight);
      if (typeof result === 'string') {
        // Synchronous resolver return (bundled icon or URL)
        return result.trim().startsWith('<') ? sanitizeSvg(result) : this.fetchUrl(result);
      }
      // Async resolver return
      return result.then((r) => (r.trim().startsWith('<') ? sanitizeSvg(r) : this.fetchUrl(r)));
    }
    return this.fetchUrl(buildCdnUrl(this.name, this.drawnWeight));
  }

  private async fetchUrl(url: string): Promise<string> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to fetch icon "${this.name}"`);
    return sanitizeSvg(await response.text());
  }

  willUpdate(props: Map<string, unknown>) {
    // Unset again after an explicit weight: take the theme's before drawing anything.
    if (!this.weight && this.themeWeight === null) this.readThemeWeight();
    if (props.has('name') || props.has('weight') || props.has('themeWeight')) {
      if (this.name && isPhosphorName(this.name)) {
        this.loadIcon();
      } else {
        this.svg = undefined;
        this.error = false;
      }
    }
  }

  updated(props: Map<string, unknown>) {
    super.updated(props);
    if (props.has('color')) this.style.setProperty('--icon-color', tokenVar('color', this.color, 'currentColor'));

    // A step, `text` or a CSS length, inline; a name or none, the sheet's (the latter the container's
    // published icon size, else md).
    if (props.has('size')) applySizeLength(this, '--icon-size', this.size, SIZE_ALIASES);
  }

  render() {
    if (this.name && !isPhosphorName(this.name)) return html`<span role="img" aria-label="icon">${this.name}</span>`;
    if (this.error) return html`<span role="img" aria-label="icon error"></span>`;
    if (!this.svg) return html`<span role="img" aria-label="icon loading"></span>`;
    if (this.gradient) {
      const resolved = this.gradient.includes('(') ? this.gradient : `var(--we-gradient-${this.gradient})`;
      const dataUri = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(this.svg);
      const maskStyle = `
        display: block;
        -webkit-mask: url(${dataUri}) no-repeat center;
        mask: url(${dataUri}) no-repeat center;
        -webkit-mask-size: contain;
        mask-size: contain;
        background: ${resolved};
        width: var(--icon-size);
        height: var(--icon-size);
      `;
      return html`<span aria-hidden="true" style=${maskStyle}></span>`;
    }
    return html`<span aria-hidden="true">${unsafeHTML(this.svg)}</span>`;
  }
}
