import type { DesignSystemProps } from '@we/design-types';
import { type DSLayer, filterProps, getKeysForLayers, mergeProps } from '@we/design-utils';
import { css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';

import { DesignSystemElement } from '../shared/design-system-element';
import sharedStyles from '../shared/styles';
import type { TextTag, TextVariant } from '../types';

/**
 * A theme may set a display face for headings without changing body text.
 *
 * The fallback is written out at the use site rather than defaulting the variable to
 * `var(--we-font-family)` at :root, which would look equivalent and is not: a custom property
 * containing var() is substituted where it is *declared*, so :root would bake in the document's
 * font and a space-scoped theme changing --we-font-family would move its body text and leave its
 * headings behind. Resolved here, both follow whatever is ambient at the element.
 *
 * Applied to the four heading variants and `display` only. A display face is chosen for the sizes that carry a
 * page, and `subheading` sits inline among body text at 18px, where a second face reads as a
 * mistake rather than a decision.
 */
const HEADING_FONT = 'var(--we-theme-heading-font-family, var(--we-font-family))';

const VARIANT_DEFAULTS: Record<TextVariant, Partial<DesignSystemProps>> = {
  '': {},
  'heading-sm': { fontSize: '500', fontWeight: 'bold', fontFamily: HEADING_FONT },
  'heading-md': { fontSize: '600', fontWeight: 'bold', fontFamily: HEADING_FONT },
  'heading-lg': { fontSize: '700', fontWeight: 'bold', fontFamily: HEADING_FONT },
  'heading-xl': { fontSize: '800', fontWeight: 'bold', fontFamily: HEADING_FONT },
  // The hero line above every heading: a landing page's headline, a cover's title.
  display: { fontSize: '900', fontWeight: 'bold', fontFamily: HEADING_FONT, lineHeight: 'tight' },
  subheading: { fontSize: '400', fontWeight: 'medium' },
  ingress: { fontSize: '400', lineHeight: '1.6' },
  body: { fontSize: '300' },
  label: { fontSize: '200', fontWeight: 'medium' },
  footnote: { fontSize: '100' },
  /*
    The small capitals that name a group — a menu's sections, a select's groups, an eyebrow above a
    heading. Its own variant, on the overline type role, so a theme sets every one of them at once.
    No colour: it takes the colour of where it sits, which is usually a muted row.
  */
  overline: { fontSize: '100', letterSpacing: 'wide', textTransform: 'uppercase' },
  // A second label in the overline's manner, for a design that draws two; the overline's until a theme says.
  eyebrow: { fontSize: '100', letterSpacing: 'wide', textTransform: 'uppercase' },
  /*
    Three more kinds of text a design states once and uses everywhere, each on its own type role so
    a theme sets all of them at once: the small line under or beside a thing (a count, a date, who
    did it), the name of a card, tile or row, and text in the code face (a link, an identifier).
    Without them a template restated the size and weight on every node, where no theme could reach.
    A code run keeps the size around it unless a theme gives the role one.
  */
  caption: { fontSize: '100', color: 'text-muted' },
  title: { fontSize: '300', fontWeight: 'medium' },
  code: { fontFamily: 'mono' },
};

const styles = css`
  :host {
    --we-text-host-display: block;
    --we-text-display: block;
    /*
      What marks a link as one in running text. Defined here, and so only inside a we-text, from the
      theme's setting (Recommended accessibility turns it on): a we-link slotted in these words
      inherits it, and a link in a toolbar or a card's row, which is not in running text, does not.
    */
    --we-prose-link-decoration: var(--we-theme-prose-link-decoration);
    /* we-text is a content primitive often nested inside interactive components (e.g. we-button)
       that animate color. Excluding color here prevents we-text from starting its own
       independent ease curve on the inherited color value, which would compound the easing. */
    --we-text-transition:
      background var(--we-transition-200, 150ms) var(--we-ease-standard),
      border-color var(--we-transition-200, 150ms) var(--we-ease-standard),
      opacity var(--we-transition-200, 150ms) var(--we-ease-standard),
      box-shadow var(--we-transition-200, 150ms) var(--we-ease-standard),
      transform var(--we-transition-200, 150ms) var(--we-ease-standard),
      border-radius var(--we-transition-200, 150ms) var(--we-ease-standard);
  }

  :host([uppercase]) {
    --we-text-text-transform: uppercase;
  }

  :host([italic]) {
    --we-text-font-style: italic;
  }

  :host([inline]) {
    --we-text-host-display: inline;
    --we-text-display: inline;
  }

  /*
    Hold one line even with nothing in it.

    An empty block has no line box, so text bound to data that has not arrived occupied no height
    and then snapped to a full line once it did — every async name, label and description shifting
    its layout on load. Reserving the line makes that the element's own problem rather than
    something each template has to anticipate with a hand-measured placeholder.

    1lh is exactly the line box this text will occupy, so it stays right when a theme changes
    fontScale or the line-height tokens — which a pixel value cannot. The em fallback is for
    engines without lh support; it is approximate, and only ever used where the better answer is
    unavailable.

    Not applied when inline: min-height does nothing on a non-replaced inline box, and an inline
    run genuinely should collapse when it has nothing to say.
  */
  :host(:not([inline])) [part='base'] {
    min-height: 1.5em;
    min-height: 1lh;
  }

  /*
    No margin unless something asks for one — the user agent's are not this element's to inherit.

    The --we-text-margin variable was declared below and consumed nowhere, so every we-text rendering a
    heading or a paragraph carried the browser's own margins instead: an h5 is 1.67em 0, which
    put 44px of nothing inside a chrome pill that had asked for 8px of padding.

    It went unnoticed because the tag is almost never set — six call sites in the app — and the ones
    that do sit in scrolling pages where loose headings read as deliberate. The docs meanwhile tell
    every author to pair a variant with a semantic tag, so this was a trap waiting on whoever did
    it inside a fixed-height box.

    Zero rather than a reset to something: spacing in this design system belongs to the layout that
    owns it — the gap on the Column or Row around this — and a margin here would add to that gap
    rather than replace it, which is the arithmetic DS props exist to avoid.

    Its own variable, not --we-text-margin. That one is the margin props' (mt, mb and the rest), which
    every primitive writes as --we-NAME-margin and puts on its host; this box read it too, so every
    margin a we-text was given applied twice. And this box is 100% of the host's height, so wherever
    the host's height was definite (a flex column with one) the second margin pushed it out of the
    host: a status pill with an 8px top margin in a card drew 28px tall with its words in the top 20.
  */
  [part='base'] {
    margin: var(--we-text-flow-margin, 0);
  }

  /*
    Prose keeps the space under it, for the reader that wants stacked paragraphs rather than a
    gapped column — a margin on the paragraph itself, apart from any the margin props give the host,
    and so on top of them. How much is the theme's paragraphSpacing (a design's rhythm), else 1em.
  */
  :host([tag='p']) {
    --we-text-flow-margin: 0 0 var(--we-theme-paragraph-spacing, 1em) 0;
  }

  /*
    Truncation has to be allowed to happen.

    Clipping the inner box was never enough in a row, and a row is where truncation is almost always
    asked for. A flex item's automatic minimum size is its content, and the content of a nowrap line
    is the whole line — so the host refused to be narrower than its text, the ellipsis never
    appeared, and the row either ran off its container or took the room out of a sibling that could
    give it up. The interpretation readout did both: its label pushed past the panel while the elapsed
    clock beside it folded "1:23" onto two lines. Only a handful of the call sites had patched it
    with a minWidth: '0' of their own.

    Overflow on the host rather than min-width: 0, because a scroll container's automatic
    minimum is zero while its min-width stays the author's: a minWidth prop, at any tier, still
    wins. The host's own overflow is not a DS prop, so nothing else writes it.
  */
  :host([truncate]) {
    overflow: hidden;
  }

  /*
    Truncated, in every state.

    This is an attribute-gated rule in the base layer. The generated state rules used to outrank it:
    a hover resolved 'white-space' to its initial 'normal', the line unwrapped onto two, and every row
    under it moved. 'overflow' once carried '!important' against the same rule, which fixed one
    property of the three this block needs. Breakpoints and states now sit in cascade layers above
    this one and roll back whatever they do not set (see "Cascade layers" in 'shared/helpers.ts'), so
    none can undo it — while one that does set 'whiteSpace' still wins, as an explicit ask should.
  */
  :host([truncate]) [part='base'] {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /*
    Clamped to a number of lines, the last ending in an ellipsis: 'truncate' for text worth more
    than one line and less than all of it — a description under a name, a preview of a message.
  */
  :host([lines]) {
    overflow: hidden;
  }
  :host([lines]) [part='base'] {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: var(--we-text-lines);
    line-clamp: var(--we-text-lines);
    overflow: hidden;
    overflow-wrap: anywhere;
  }

  /*
    Placed in its box, when it is asked to be.

    'ax' and 'ay' reach every primitive, and on text they set 'justify-content' and 'align-items'
    on a block, which acts on neither. So a text given a height and 'ay: 'center'' (a link shown in
    a field-shaped box) drew its words at the top of the box and nothing said why; the one caller
    that got it right had also set 'display: 'flex'', which is knowing how the element is built.

    Asked for, the box becomes a flex row (the props already map 'ay' to its cross axis and 'ax'
    to its main), and the words go into a box of their own, which is what an ellipsis or a line
    clamp needs: neither applies to the anonymous box a flex container makes of bare text. 'ax'
    also aligns the lines inside that box, so wrapped text centres line by line rather than as a
    ragged block in the middle. An explicit 'display' still wins, since it is written on the host.
  */
  :host([ax]),
  :host([ay]) {
    --we-text-display: flex;
  }
  :host([inline][ax]),
  :host([inline][ay]) {
    --we-text-display: inline-flex;
  }
  :host([lines]:is([ax], [ay])) [part='base'] {
    display: flex;
  }
  [part='content'] {
    min-width: 0;
  }
  :host([ax='center']) [part='content'] {
    text-align: center;
  }
  :host([ax='end']) [part='content'] {
    text-align: end;
  }
  :host([truncate]) [part='content'] {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  :host([lines]) [part='content'] {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: var(--we-text-lines);
    line-clamp: var(--we-text-lines);
    overflow: hidden;
    overflow-wrap: anywhere;
  }

  /*
    A light passing along the text, over and over: what is happening now, in a list of what has
    happened. Its own colour at either side of the light, so it reads as the text it is, lit, and the
    light is the text colour of where it sits, so it is as bright as that text and no brighter.
  */
  :host([shine]) [part='base'] {
    background: linear-gradient(90deg, currentColor 35%, var(--we-role-text) 50%, currentColor 65%);
    background-size: 250% 100%;
    -webkit-background-clip: text;
    background-clip: text;
    -webkit-text-fill-color: transparent;
    animation: we-text-shine 2.8s linear infinite;
  }

  @keyframes we-text-shine {
    from {
      background-position: 100% 0;
    }
    to {
      background-position: -150% 0;
    }
  }

  :host([gradient]:not([gradient=''])) [part='base'] {
    background: var(--we-text-gradient) !important;
    -webkit-background-clip: text !important;
    background-clip: text !important;
    -webkit-text-fill-color: transparent !important;
    color: transparent !important;
  }
`;

const tagTemplates: Record<string, (content: unknown, styles: Record<string, string | number | undefined>) => unknown> =
  {
    h1: (content, s) => html`<h1 part="base" style=${styleMap(s)}>${content}</h1>`,
    h2: (content, s) => html`<h2 part="base" style=${styleMap(s)}>${content}</h2>`,
    h3: (content, s) => html`<h3 part="base" style=${styleMap(s)}>${content}</h3>`,
    h4: (content, s) => html`<h4 part="base" style=${styleMap(s)}>${content}</h4>`,
    h5: (content, s) => html`<h5 part="base" style=${styleMap(s)}>${content}</h5>`,
    h6: (content, s) => html`<h6 part="base" style=${styleMap(s)}>${content}</h6>`,
    p: (content, s) => html`<p part="base" style=${styleMap(s)}>${content}</p>`,
    small: (content, s) => html`<small part="base" style=${styleMap(s)}>${content}</small>`,
    b: (content, s) => html`<b part="base" style=${styleMap(s)}>${content}</b>`,
    i: (content, s) => html`<i part="base" style=${styleMap(s)}>${content}</i>`,
    span: (content, s) => html`<span part="base" style=${styleMap(s)}>${content}</span>`,
    label: (content, s) => html`<label part="base" style=${styleMap(s)}>${content}</label>`,
    div: (content, s) => html`<div part="base" style=${styleMap(s)}>${content}</div>`,
  };

@customElement('we-text')
export default class Text extends DesignSystemElement {
  static styles = [sharedStyles, styles];

  @property({ type: String }) text?: string;
  @property({ type: String, reflect: true }) variant: TextVariant = '';
  @property({ type: String, reflect: true }) tag: TextTag = 'span';
  @property({ type: Boolean, reflect: true }) inline = false;
  @property({ type: Boolean, reflect: true }) uppercase = false;
  @property({ type: Boolean, reflect: true }) italic = false;
  @property({ type: Boolean, reflect: true }) truncate = false;
  /** At most this many lines, the last ending in an ellipsis. `truncate` is the one-line case. */
  @property({ type: Number, reflect: true }) lines?: number;
  @property({ type: String, reflect: true }) gradient = '';
  /** A light passing along the text while it stands for something happening now. */
  @property({ type: Boolean, reflect: true }) shine = false;
  /**
   * Show a placeholder at this text's own size instead of its content.
   *
   * Here rather than in each template because the size of absent text is only knowable by the
   * element that would have rendered it — a hand-authored placeholder beside the text has to be
   * given a height nobody can derive from the schema, and which drifts the moment a theme changes
   * its type scale.
   */
  @property({ type: Boolean, reflect: true }) loading = false;
  /**
   * How wide the placeholder is. Defaults to filling the available width.
   *
   * The one thing the element genuinely cannot infer: the width of text it has never seen. Left to
   * the author, and independent of the loaded state, so constraining the placeholder does not also
   * constrain the text it stands in for.
   */
  @property({ type: String }) loadingWidth = '100%';
  @property({ type: Object }) styles?: Record<string, string | number | undefined>;

  override updated(changedProperties: Map<string, unknown>) {
    super.updated(changedProperties);
    if (this.gradient) {
      const resolved = this.gradient.includes('(') ? this.gradient : `var(--we-gradient-${this.gradient})`;
      this.style.setProperty('--we-text-gradient', resolved);
    } else {
      this.style.removeProperty('--we-text-gradient');
    }
  }

  override getInstanceProps() {
    const ctor = this.constructor as typeof Text & { __dsLayers: readonly DSLayer[] };
    const activeKeys = getKeysForLayers([...ctor.__dsLayers]);
    const usedProps = filterProps(this as unknown as Record<string, unknown>, activeKeys);
    const variantDefaults = VARIANT_DEFAULTS[this.variant] ?? {};
    return mergeProps(usedProps, variantDefaults) as Partial<DesignSystemProps>;
  }

  render() {
    const inline = this.lines ? { ...this.styles, '--we-text-lines': String(this.lines) } : this.styles || {};
    const renderFn = tagTemplates[this.tag] ?? tagTemplates['span'];
    // The real `we-skeleton` rather than a shimmer of our own, so a placeholder standing in for
    // text is the same object as one standing in for anything else. Sized to `1lh` — the line this
    // text occupies — so it holds precisely the room the content will take.
    const content = this.loading
      ? html`<we-skeleton width=${this.loadingWidth} height="1lh" style="display:block"></we-skeleton>`
      : (this.text ?? html`<slot></slot>`);
    // Placed: the words in a box of their own, for the ellipsis (see "Placed in its box").
    const self = this as unknown as { ax?: string; ay?: string };
    const placed = self.ax || self.ay ? html`<span part="content">${content}</span>` : content;
    return renderFn(placed, inline);
  }
}
