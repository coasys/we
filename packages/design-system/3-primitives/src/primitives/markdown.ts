import type { DesignSystemProps } from '@we/design-types';
import { tokenVar } from '@we/design-utils';
import { componentChain } from '@we/tokens';
import DOMPurify from 'dompurify';
import { css, html, unsafeCSS } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { Marked } from 'marked';

import { DesignSystemElement } from '../shared/design-system-element';
import sharedStyles from '../shared/styles';
import { headingLevelType, headingType } from '../shared/typeRoles';

const HEADING_TYPE = headingType('600');

const md = new Marked({ breaks: true });

const DEFAULT_PROPS: Partial<DesignSystemProps> = {
  display: 'block',
  fontSize: '300',
  color: 'text',
};

const styles = css`
  /*
    No word-break: break-word here any more — the typography layer's overflow-wrap default covers
    it, on [part='base'] where the overflowWrap prop can override it, and it inherits into the
    rendered markdown's own elements from there. The old rule was the same behaviour under a
    deprecated alias and, being on :host with no custom-property indirection, was unreachable from
    a schema.
  */
  :host {
    line-height: 1.5;
  }

  /* Paragraphs */
  [part='base'] p {
    margin: 0 0 var(--we-markdown-gap, var(--we-theme-paragraph-spacing, 0.5em)) 0;
  }
  [part='base'] p:last-child {
    margin-bottom: 0;
  }

  /* Headings */
  [part='base'] h1,
  [part='base'] h2,
  [part='base'] h3,
  [part='base'] h4,
  [part='base'] h5,
  [part='base'] h6 {
    margin: var(--we-markdown-gap, 0.5em) 0 calc(var(--we-markdown-gap, 0.5em) / 2) 0;
    ${unsafeCSS(HEADING_TYPE)}
  }
  [part='base'] h1 {
    font-size: 1.2em;
  }
  [part='base'] h2 {
    font-size: 1.1em;
  }
  [part='base'] h3 {
    font-size: 1.05em;
  }

  /*
    Headings set apart, for a long read (headings="document"). The default keeps a heading close to
    the text it sits in, which suits a reply or a short note; a document read in sections needs each
    one to show where it starts: each level a clear step larger, room above, a rule over every
    second-level heading, and muted, so a heading reads as a signpost rather than as more text or a
    link. Each level reads the theme's heading scale where it states one (h1 its xl, h2 lg, h3 md,
    h4 sm), so a page drawn from markdown and one drawn from we-text headings agree. A heading that
    opens the element takes no room above it, since whatever holds the element
    spaces it already; it keeps its rule, as a document split into several elements (around blocks
    drawn by something else) still has a section starting there.
  */
  /* Muted, under each level's own colour where the theme gives one (below). */
  :host([headings='document']) [part='base'] :is(h1, h2, h3, h4, h5, h6) {
    color: var(--we-role-text-muted);
  }
  :host([headings='document']) [part='base'] h1 {
    ${unsafeCSS(headingLevelType('xl', '1.7em', 'var(--we-role-text-muted)'))}
    margin-top: 1.8em;
  }
  :host([headings='document']) [part='base'] h2 {
    ${unsafeCSS(headingLevelType('lg', '1.45em', 'var(--we-role-text-muted)'))}
    margin-top: 1.6em;
    padding-top: 0.9em;
    border-top: 1px solid var(--we-role-divider);
  }
  :host([headings='document']) [part='base'] h3 {
    ${unsafeCSS(headingLevelType('md', '1.2em', 'var(--we-role-text-muted)'))}
    margin-top: 1.4em;
  }
  :host([headings='document']) [part='base'] h4 {
    ${unsafeCSS(headingLevelType('sm', '1em', 'var(--we-role-text-muted)'))}
  }
  :host([headings='document']) [part='base'] > :is(h1, h2, h3, h4, h5, h6):first-child {
    margin-top: 0;
  }

  /* Lists */
  [part='base'] ul,
  [part='base'] ol {
    margin: var(--we-markdown-gap, 0.5em) 0;
    padding-left: 1.5em;
  }
  [part='base'] li {
    margin-bottom: calc(var(--we-markdown-gap, 0.5em) * 0.3);
  }
  /* Remove paragraph margin inside list items to avoid false gaps above nested lists */
  [part='base'] li > p {
    margin: 0;
  }
  /* Nested lists shouldn't add extra top/bottom margin */
  [part='base'] li > ul,
  [part='base'] li > ol {
    margin: calc(var(--we-markdown-gap, 0.5em) * 0.3) 0 0 0;
  }

  /* Inline code */
  [part='base'] code {
    font-family: var(--we-font-mono, monospace);
    background: var(--we-role-surface-sunken);
    padding: 0.1em 0.35em;
    border-radius: 3px;
    font-size: 0.9em;
  }

  /* Code blocks */
  [part='base'] pre {
    background: var(--we-role-surface-sunken);
    padding: 0.75em;
    border-radius: 6px;
    overflow-x: auto;
    margin: var(--we-markdown-gap, 0.5em) 0;
  }
  [part='base'] pre code {
    background: none;
    padding: 0;
  }

  /* Bold */
  [part='base'] strong {
    font-weight: 600;
  }

  /* Blockquote */
  [part='base'] blockquote {
    margin: var(--we-markdown-gap, 0.5em) 0;
    padding-left: 0.75em;
    border-left: 3px solid var(--we-role-border);
    /* Muted body text, beside a border already written as a role. A scale position is never
       measured against what is behind it by the contrast corrections at apply time. */
    color: var(--we-role-text-muted);
  }

  /*
    Links, as a we-link draws them: the theme's colour and line for links, else no line at rest
    unless the theme underlines links in running text (Recommended accessibility does, and markdown
    is running text), and a line under the pointer and on focus either way.
  */
  [part='base'] a {
    color: ${unsafeCSS(componentChain('link', 'text', null, 'var(--we-role-accent-text)'))};
    text-decoration: ${unsafeCSS(componentChain('link', 'textDecoration', null, 'var(--we-theme-prose-link-decoration, none)'))};
    text-underline-offset: var(--we-theme-link-underline-offset, 2px);
    text-decoration-thickness: var(--we-theme-link-underline-thickness, auto);
  }

  [part='base'] a:hover,
  [part='base'] a:focus-visible {
    text-decoration-line: var(--we-theme-link-hover-decoration, underline);
    text-decoration-thickness: var(--we-theme-link-underline-thickness, 2px);
  }

  /*
    Tables scroll inside their own band rather than breaking their cells.

    A reply is read in whatever width the window has, and a table needs the width its columns say —
    squeezed, a header arrives as "Nam/e" and an id in chunks. The band keeps the table whole and
    slides the overflow, and the cells keep their words together: code and identifiers never wrap,
    a prose cell folds only between words.
  */
  [part='base'] .we-md-table {
    overflow-x: auto;
    max-width: 100%;
    margin: var(--we-markdown-gap, 0.5em) 0;
  }
  [part='base'] .we-md-table table {
    border-collapse: collapse;
  }
  [part='base'] .we-md-table th,
  [part='base'] .we-md-table td {
    padding: 0.3em 0.6em;
    border: 1px solid var(--we-role-border);
    overflow-wrap: normal;
    word-break: normal;
    hyphens: none;
  }
  [part='base'] .we-md-table th,
  [part='base'] .we-md-table td code {
    white-space: nowrap;
  }

  /* Horizontal rule */
  [part='base'] hr {
    border: none;
    border-top: var(--we-border-width, 1px) solid var(--we-role-divider);
    margin: var(--we-markdown-gap, 0.5em) 0;
  }

  /*
    Status markers — a chip, because that is what these colours were measured against.

    success-text and its pair are scale positions chosen as the lowest steps that clear AA ON THE
    STATUS TINTS, which is a different question from how they read on a plain panel. As bare text
    on a surface they came out pastel, and in a dark theme they are a light green or amber on a
    dark ground, which is the washed-out end of the same mistake. Giving them the tint they were
    tuned for restores the contrast they were picked for, and a marker in a transcript reads
    better as a chip than as a coloured word anyway.

    Inline-block with em padding, so a chip sits in the line and scales with the text around it.
  */
  [part='base'] .success,
  [part='base'] .warning,
  [part='base'] .danger {
    display: inline-block;
    /*
      A badge's own measurements, and NOT its theme group — which is a gap worth knowing about.

      These should follow --we-theme-control-radius, so a theme set sharp gets points here as it
      does on every other small pressed-looking thing. A primitive may only read a group it is
      registered for (themeReach.test.ts), registration applies the group to [part=base], and
      [part=base] here is a block of prose rather than a control. The cascade is per component,
      and this is one part of one.

      So: the values a we-badge resolves to under the default theme, which is right until a theme
      moves its control shape and these stay put. Reaching for we-badge itself would mean adding
      a custom element to the markdown sanitiser's allowlist, which widens what any model-written
      text may inject — too much to spend on a shape.
    */
    padding: 0.25em var(--we-space-300);
    border-radius: var(--we-radius-400);
    font-weight: 600;
  }
  [part='base'] .success {
    color: var(--we-role-success-text);
    background: var(--we-role-success-soft);
  }
  [part='base'] .warning {
    color: var(--we-role-warning-text);
    background: var(--we-role-warning-soft);
  }
  [part='base'] .danger {
    color: var(--we-role-danger-text);
    background: var(--we-role-danger-soft);
  }
  [part='base'] .shimmer {
    color: var(--we-role-text-muted);
    background: linear-gradient(
      90deg,
      var(--we-role-border) 40%,
      rgba(255, 255, 255, 0.8) 50%,
      var(--we-role-text-faint) 60%
    );
    background-size: 200% 100%;
    -webkit-background-clip: text;
    background-clip: text;
    -webkit-text-fill-color: transparent;
    animation: shimmer 1s linear infinite;
  }

  @keyframes shimmer {
    0% {
      background-position: 100% 0;
    }
    100% {
      background-position: -100% 0;
    }
  }
`;

@customElement('we-markdown')
export default class Markdown extends DesignSystemElement {
  static styles = [sharedStyles, styles];

  /** Raw markdown string to render */
  @property({ type: String }) content = '';

  /** Spacing between block elements — accepts DS space tokens (e.g. '300') or raw CSS values (e.g. '0.25em') */
  @property({ type: String }) markdownGap = '';

  /** How headings stand out — '' (default) keeps them close to the text, for a reply or a short note; 'document' sets each level well apart, muted, with a rule over every second-level heading, for a long read */
  @property({ type: String, reflect: true }) headings: '' | 'document' = '';

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  updated(changedProperties: Map<string, unknown>) {
    super.updated(changedProperties);
    if (changedProperties.has('markdownGap')) {
      const value = this.markdownGap ? tokenVar('space', this.markdownGap, '') : '';
      if (value) {
        this.style.setProperty('--we-markdown-gap', value);
      } else {
        this.style.removeProperty('--we-markdown-gap');
      }
    }
  }

  render() {
    /*
      Markdown is not a safe subset of HTML — it is a superset of it. Every implementation passes raw
      tags through by design, so `<img src=x onerror=…>` in any string rendered here executes, and
      `[click](javascript:…)` becomes a link that runs script in the app's own origin. That string
      is routinely somebody else's: a post body, a profile bio, a space description synced in from a
      peer. Sanitising the *output* rather than restricting the input is what keeps the element's
      contract simple — it renders markdown, all of it, minus what could run.

      DOMPurify is the same pass `we-html` already makes, and its default URI allowlist covers the
      `javascript:` half; `safeHref` covers the same ground for hrefs a template sets directly.
    */
    const parsed = md.parse(this.content, { async: false }) as string;
    const fragment = DOMPurify.sanitize(parsed, { RETURN_DOM_FRAGMENT: true });
    /*
      Tables get the scrolling band their CSS works against — wrapped after sanitising rather than
      emitted by a marked renderer, so the wrapper is the element's own and never reaches the
      markup a caller could supply.
    */
    for (const table of [...fragment.querySelectorAll('table')]) {
      const band = document.createElement('div');
      band.className = 'we-md-table';
      table.parentNode!.replaceChild(band, table);
      band.appendChild(table);
    }
    /*
      A link to another site opens beside the app rather than in place of it: followed in place, a
      link in a post replaced the whole space with somebody's web page. Links within the app, and
      `#` anchors, stay where they are. Set after sanitising, for the same reason as the tables.
    */
    for (const anchor of [...fragment.querySelectorAll('a[href]')]) {
      const url = URL.parse(anchor.getAttribute('href')!, location.href);
      if (url && /^https?:$/.test(url.protocol) && url.origin !== location.origin) {
        anchor.setAttribute('target', '_blank');
        anchor.setAttribute('rel', 'noopener noreferrer');
      }
    }
    return html`<div part="base">${fragment}</div>`;
  }
}
