/**
 * Which native elements a schema may mount, and which prop values it may hand them.
 *
 * ## The problem this exists for
 *
 * The renderer mounts any lowercase type as a native element and spreads any prop onto it. Measured in
 * real Chrome (the `security:code-in-template` browser case): a `script` node ran, an `iframe` with
 * `srcdoc` ran with access to the page, and a link whose `href` was `javascript:` ran on a click. A
 * template is supposed to be data — safe to install from a stranger because it can name things and
 * never run anything — and each of those was a stranger's code running in the app's origin, past the
 * store-bag allowlist and the gesture gate both.
 *
 * ## The rule
 *
 * An **allowlist** of elements that display things, not a denylist of known-bad ones: an element
 * nobody thought about is one nobody vetted, and HTML keeps growing. What is missing is absent, the
 * same answer the rest of the trust boundary gives — no error, nothing to probe.
 *
 * Left out on purpose: `script`, `noscript`, `style`, `link`, `meta`, `base`, `title`, `iframe`,
 * `frame`, `frameset`, `object`, `embed`, `portal`, `template`, `slot`, `svg`, `math`. Each either runs
 * something, loads something into the page, changes how the page resolves URLs, or creates a document
 * of its own. Frames remain available through `we-iframe`, which owns its own sandbox.
 *
 * Props are checked by value as well as by name, because an expression can produce `javascript:` as
 * easily as a literal can: a URL-bearing prop refuses a script scheme, and a `data:` URL that is neither
 * media nor a plain-data file (a calendar event, a contact, CSV, plain text).
 *
 * The CSP is the second layer under this one. Either alone would hold; both are here so that a
 * misconfigured policy, or a host that cannot set one, does not reopen the hole.
 */

import { DESIGN_SYSTEM_ELEMENTS } from './generated/designSystemElements';

/** Native elements a schema may mount. Everything here only displays, groups, or takes input. */
export const TEMPLATE_HTML_ELEMENTS: ReadonlySet<string> = new Set([
  // Sections and grouping
  'div',
  'span',
  'section',
  'article',
  'aside',
  'main',
  'nav',
  'header',
  'footer',
  'address',
  'hgroup',
  'search',
  'figure',
  'figcaption',
  'blockquote',
  'pre',
  'hr',
  'br',
  'wbr',
  // Headings and text
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'a',
  'em',
  'strong',
  'small',
  'sub',
  'sup',
  'b',
  'i',
  'u',
  's',
  'q',
  'cite',
  'code',
  'kbd',
  'samp',
  'var',
  'mark',
  'abbr',
  'dfn',
  'data',
  'time',
  'del',
  'ins',
  'bdi',
  'bdo',
  'ruby',
  'rt',
  'rp',
  // Lists
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'menu',
  // Tables
  'table',
  'caption',
  'colgroup',
  'col',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  // Media
  'img',
  'picture',
  'source',
  'track',
  'video',
  'audio',
  'canvas',
  // Forms
  'form',
  'fieldset',
  'legend',
  'label',
  'input',
  'button',
  'select',
  'option',
  'optgroup',
  'textarea',
  'output',
  'progress',
  'meter',
  // Interactive
  'details',
  'summary',
  'dialog',
]);

/**
 * Whether a `we-*` type names an element nobody has defined — one the renderer draws the missing
 * marker for rather than mounting.
 *
 * The `we-` prefix is the design system's own namespace, so a name in it that the design system
 * does not define is a mistake the page should show, the way an unknown component is shown: as a
 * custom element it would mount empty, never upgrade, and leave a blank where something was meant.
 *
 * Known means either of two things. The design system's catalogue, so a primitive is never marked
 * because its definition has not run yet in this document (a test, a host that loads the library
 * late). Or the document's own registry, so an element defined under the prefix by something else —
 * a module, a test — counts the moment it exists. A renderer that marks one should replace the
 * marker once it is defined.
 *
 * Any other custom element (a library's `x-rating`) is outside this rule: it is the seed's to name.
 */
export function isUndefinedWeElement(type: string): boolean {
  if (!type.startsWith('we-')) return false;
  if (DESIGN_SYSTEM_TAGS.has(type)) return false;
  return typeof customElements === 'undefined' || !customElements.get(type);
}

const DESIGN_SYSTEM_TAGS: ReadonlySet<string> = new Set(DESIGN_SYSTEM_ELEMENTS);

/** Whether a lowercase type is a native element a schema may mount. */
export function isTemplateElement(type: string): boolean {
  return TEMPLATE_HTML_ELEMENTS.has(type);
}

/**
 * Props that hold a URL the browser will load or navigate to. `image` is the design system's own
 * picture prop (`we-avatar`, `we-live-cursor`): a URL it loads like any `src`.
 */
const URL_PROPS = new Set([
  'href',
  'src',
  'srcset',
  'image',
  'action',
  'formaction',
  'formAction',
  'poster',
  'data',
  'background',
  'ping',
  'cite',
  'codebase',
  'manifest',
  'xlinkHref',
  'xlink:href',
]);

/**
 * Props that say where, and how, a native form sends what was typed into it — or put a field into a
 * form somewhere else on the page. A template's form is something to type into and press, its
 * submission is the host's to stop (the renderer does), and none of these has a use left but to send
 * the fields somewhere.
 */
const SUBMISSION_PROPS = new Set([
  'action',
  'formaction',
  'formAction',
  'method',
  'formmethod',
  'formMethod',
  'enctype',
  'formenctype',
  'formEnctype',
  'formtarget',
  'formTarget',
  'form',
]);

/** A scheme that runs code when loaded or followed. */
const SCRIPT_SCHEME = /^\s*(javascript|vbscript):/i;
/**
 * A `data:` URL — permitted only when it is something to look at or listen to, or a plain-data file
 * to save: an event for a calendar, a contact, a table, some text. Those are read by another program
 * as data and run nothing, which is the line; HTML, script, XML and every other type stay refused.
 */
const DATA_SCHEME = /^\s*data:/i;
const MEDIA_DATA = /^\s*data:((image|audio|video)\/|text\/(calendar|vcard|csv|plain)[;,])/i;

/** Why a URL may not be loaded or followed, or null when it may. */
function refusedUrl(value: string): string | null {
  if (SCRIPT_SCHEME.test(value)) return 'a script URL';
  if (DATA_SCHEME.test(value) && !MEDIA_DATA.test(value)) return 'a data URL that is not media or a plain-data file';
  return null;
}

/**
 * Why a prop may not reach an element, or null when it may.
 *
 * Checked against the RESOLVED value, so an expression that builds `javascript:` is caught as surely as
 * a literal. Four refusals:
 *
 * - **`srcdoc`, on anything** — it is a whole document, inline.
 * - **A string in a lowercase `on…` prop of a native element** — `onerror`, `onclick`. The handler
 *   shape is `onError`, built by the renderer from a handler token; spread onto a native element, a
 *   lowercase one carrying a string is an inline script, and it throws while mounting and takes the
 *   whole render down. Native only, because a component's prop called `only` or `once` is innocent.
 * - **A URL prop with a script scheme, or a `data:` URL that is not media** — a track's `src` in a
 *   video's `tracks` included.
 * - **Where a native form sends its fields** (`action`, `method`, `enctype`, and the `form…` versions
 *   on a button or field), and a field's `form`, which joins it to a form elsewhere on the page.
 */
export function refusedProp(key: string, value: unknown, native: boolean): string | null {
  if (key === 'srcdoc') return 'an inline document';
  if (native && /^on[a-z]/.test(key) && typeof value === 'string') return 'an inline event handler';
  if (native && SUBMISSION_PROPS.has(key)) return 'where a form sends its fields';
  // A video's text tracks, each with a URL of its own (`we-video`).
  if (key === 'tracks' && Array.isArray(value)) {
    for (const track of value as unknown[]) {
      const src = track && typeof track === 'object' ? (track as { src?: unknown }).src : undefined;
      const why = typeof src === 'string' ? refusedUrl(src) : null;
      if (why) return why;
    }
    return null;
  }
  if (typeof value !== 'string' || !URL_PROPS.has(key)) return null;
  return refusedUrl(value);
}
