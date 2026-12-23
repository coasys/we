#!/usr/bin/env node
/**
 * The UI copy check (docs/ui-copy.md): do the words a person reads keep to the term list?
 *
 *   pnpm copy:check          scan the places a person reads and exit 1 with file:line, the phrase and the right word
 *   pnpm copy:test           the check's own tests
 *
 * It reads user-visible strings only, parsed with the TypeScript compiler API, so comments, regular
 * expressions, import specifiers, property names and type literals are never strings to it. A literal
 * (a template literal counts by its text parts) is read when it is
 *
 *   - JSX text, or the value of a UI attribute of a JSX element (`title`, `label`, `placeholder`, `aria-label`, ...)
 *   - the value of a UI property of an object (`label: '...'`, `sub: '...'`) or an item of its `children`, which
 *     is how the schema templates carry their words; one word is enough there
 *   - an argument of a UI call (`button('...')`, `setError('...')`, `settingRow('...')`)
 *   - a sentence: two or more words, starting with a capital letter or a digit, of letters and ordinary punctuation
 *
 * A `$` expression of a schema (`{ $: "open ? 'Hide' : 'Details'" }`) is code; the words in its quotes are read
 * as the place the expression sits in. It is not read when it sits in a quiet call (`console.*`, `querySelector`,
 * `fetch`, `new Error`, ...), in a property that names a machine thing (`id`, `class`, `style`, `testId`, `query`,
 * `prompt`, ...), or in a file that is a test. A string that must keep a forbidden phrase carries
 * `// ui-copy-ignore` on its line or alone on the line before it (`{/* ui-copy-ignore *\/}` in JSX).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

/**
 * Where the em dash rule applies, as path prefixes. The identity, device and first-run surfaces and the
 * components of the app are held to it; long prose elsewhere (about pages, vocabulary help, sample data)
 * predates it and is reworded as its page is next edited, then its folder is added here.
 */
export const EM_DASH_PATHS = [
  'packages/identity-portal/src',
  'apps/',
  'packages/app-shell/src/frameworks/',
  'packages/app-shell/src/shared/identityRows.ts',
  'packages/templates/shell/src/IdentitySettingsPages.ts',
  'packages/templates/shell/src/appSettings/',
  'packages/templates/cartridges/src/coasys/',
];

/** Words around an "unlink" or a "revoke" that make it about a device or a key. */
const DEVICE = /\b(?:devices?|phones?|computers?|laptops?|keys?|hosts?|identity|master|bot)\b/i;

/**
 * Phrases that must not reach a screen. `fix` is what to write instead. `unless` lets a text through that
 * the phrase would otherwise report, `only` limits a rule to texts it suits (a word with two meanings), and
 * `where` to the files it applies to.
 */
export const RULES = [
  { name: 'Go on', re: /\bgo on\b/i, fix: 'Continue' },
  { name: 'proceed', re: /\bproceed(?:s|ed|ing)?\b/i, fix: 'Continue' },
  { name: 'node', re: /\bnodes?\b/i, fix: 'host' },
  { name: 'please', re: /\bplease\b/i, fix: 'drop it' },
  { name: 'invalid', re: /\binvalid\b/i, fix: 'say what is wrong' },
  { name: 'act as you', re: /\b(?:acts?|acting) as you\b/i, fix: 'do everything in your name, or sign in as you' },
  { name: 'counts as you', re: /\bcounts? as you\b/i, fix: 'your devices' },
  { name: 'bring back', re: /\b(?:brings?|bringing) back\b/i, fix: 'restore' },
  { name: 'mnemonic', re: /\bmnemonic\b/i, fix: 'recovery phrase' },
  { name: 'seed phrase', re: /\bseed phrase\b/i, fix: 'recovery phrase' },
  {
    name: 'rotate',
    re: /\brotat(?:e|es|ed|ing|ion)\b/i,
    fix: 'replace',
    // A turn of a picture or an object, not of a key.
    unless: /\b(?:images?|photos?|canvas|clockwise|degrees?|shapes?)\b/i,
  },
  {
    name: '12 words',
    re: /\b12 words\b/i,
    fix: 'recovery phrase',
    // A count ("3 of 12 words") and after an instruction verb ("Enter the 12 words").
    unless:
      /\bof 12 words\b|\b(?:enter|type|write|give|read|copy|paste|spell|find)\s+(?:in\s+)?(?:the |your |all |these )?12 words\b|\b12 words (?:in order|from your paper|one by one)\b/i,
  },
  { name: 'executor', re: /\bexecutors?\b/i, fix: 'Coasys' },
  // "Unlink" and "revoke" are fine for a hyperlink or an invite; they are findings next to a device or a key.
  {
    name: 'unlink',
    re: /\bunlink(?:s|ed|ing)?\b/i,
    fix: 'remove',
    only: DEVICE,
  },
  {
    name: 'revoke',
    re: /\brevok(?:e|es|ed|ing)\b/i,
    fix: 'lock out',
    only: DEVICE,
  },
  { name: '— (em dash)', re: /—/, fix: 'a full stop', where: EM_DASH_PATHS },
];

/** Attributes of a JSX element and properties of an object whose string value a person reads. */
const UI_PROPS = new Set([
  'title',
  'label',
  'sub',
  'subtitle',
  'placeholder',
  'aria-label',
  'alt',
  'text',
  'description',
  'hint',
  'message',
  'summary',
  'caption',
  'detail',
  'lead',
  'tooltip',
  'heading',
  'confirmLabel',
  'cancelLabel',
  'emptyText',
  'helperText',
  'children',
]);
/** Properties that hold a machine thing even when the value reads like words. */
const MACHINE_PROPS = new Set([
  'id',
  'class',
  'className',
  'style',
  'testId',
  'query',
  'prompt',
  'systemPrompt',
  'instructions',
  'href',
  'src',
  'role',
  'type',
  '$invoke',
  'interpretationHint',
]);

/** Calls whose string arguments the person reads. */
const UI_CALLS = new Set([
  'setError',
  'setStatus',
  'failed',
  'toast',
  'showToast',
  'alert',
  'confirm',
  'settingRow',
  'hint',
  'heading',
]);
/** Calls whose string arguments never reach a screen. `console` stands for any call on `console`. */
const QUIET_CALLS = new Set(['console', 'Error', 'emit', 'postMessage']);

/** A button is a call (`button(...)`, `stepButton(...)`), a JSX element or a schema node (`type: 'we-button'`). */
const isButtonCall = (name) => /button$/i.test(name);
const isButtonTag = (name) => /^(?:we-)?(?:icon-)?button$/i.test(name);

/**
 * The quoted pieces of an expression (`$: "a ? 'Hide' : 'Details'"`): the expression is code, its quotes
 * may hold words. A piece on either side of `==` or `!=` is a value compared, never shown.
 */
const quoted = (expression) =>
  [...expression.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)]
    .filter(
      (m) =>
        !/[=!]==?\s*$/.test(expression.slice(0, m.index)) &&
        !/^\s*[=!]==?/.test(expression.slice(m.index + m[0].length)),
    )
    .map((m) => (m[1] ?? m[2] ?? m[3]).replace(/\$\{[^}]*\}/g, '_'));

/** Does this text read as a sentence a person sees: two or more words of plain letters and punctuation? */
const reads = (text) => /^[A-Z0-9_][A-Za-z0-9_\s,.'’!?:;()\-—/&%"“”]*$/.test(text) && /\S\s+\S/.test(text);

/**
 * Is this literal one the person reads?
 * `calls` are the names of the calls it sits in, innermost last; `prop` is the property or attribute it is the value of.
 */
function isUi(text, calls, prop) {
  if (!text.trim()) return false;
  if (MACHINE_PROPS.has(prop) || calls.some((c) => QUIET_CALLS.has(c))) return false;
  if (UI_PROPS.has(prop)) return true;
  // A word of one piece is a label only when it is capitalised: `rowButton('Remove', ...)`, not `'weApp.devices.unlink'`.
  if (calls.some((c) => UI_CALLS.has(c) || isButtonCall(c))) return /\s/.test(text) || /^[A-Z][a-z]+$/.test(text);
  return reads(text);
}

/** The name a call goes by: `button` in `button(...)`, `show` in `stage.show(...)`, `console` in `console.log(...)`. */
function calleeName(call) {
  const e = call.expression;
  if (ts.isIdentifier(e)) return e.text;
  if (!ts.isPropertyAccessExpression(e)) return '';
  // A call on `console` is a log line; a call on a toast service (`toasts.error`) is a toast.
  const receiver = ts.isIdentifier(e.expression) ? e.expression.text : '';
  if (receiver === 'console') return 'console';
  return /toast/i.test(receiver) ? 'toast' : e.name.text;
}

/** Lines a `ui-copy-ignore` comment covers: its own, and the next when the comment stands alone. */
function ignoredLines(source) {
  const ignored = new Set();
  let inBlock = false;
  source.split('\n').forEach((text, i) => {
    // `// ui-copy-ignore-start` ... `// ui-copy-ignore-end` covers the lines between, for a list of strings that share a reason.
    if (/ui-copy-ignore-start/.test(text)) inBlock = true;
    if (inBlock) ignored.add(i + 1);
    if (/ui-copy-ignore-end/.test(text)) inBlock = false;
    if (!/(?:\/\/|\/\*).*ui-copy-ignore(?!-)/.test(text)) return;
    ignored.add(i + 1);
    if (/^\s*(?:\{\s*)?(?:\/\/|\/\*)/.test(text)) ignored.add(i + 2);
  });
  return ignored;
}

/** The rules a text breaks; `file` (relative to the repository root) decides where a rule with `where` applies. */
export function check(text, file = '') {
  const found = [];
  for (const rule of RULES) {
    if (rule.where && file && !rule.where.some((p) => file.startsWith(p))) continue;
    const m = rule.re.exec(text);
    if (m && !rule.unless?.test(text) && (!rule.only || rule.only.test(text))) found.push({ phrase: m[0], rule });
  }
  return found;
}

const nameOf = (p) => (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : undefined);
/** Is this object a schema button: `{ type: 'we-button', ... }`? */
const isButtonNode = (obj) =>
  obj.properties.some(
    (p) => ts.isPropertyAssignment(p) && nameOf(p) === 'type' && isButtonTag(p.initializer.text ?? ''),
  );

/**
 * Where a literal sits: the property or attribute it is the value of (`children` for an item of a schema's
 * `children`), and whether it is the label of a button. `{ $: "..." }` stands for its object: the words in the
 * expression sit where the object does. `expr` tells that the literal is the code of such an expression.
 */
function slotOf(node, tree) {
  let n = node;
  let expr = false;
  for (;;) {
    const p = n.parent;
    if (!p) return { expr };
    // `label: cond ? 'a' : 'b'` and `label: 'a' + b`: the value is the conditional or the sum, not the literal.
    if (
      ts.isConditionalExpression(p) ||
      ts.isParenthesizedExpression(p) ||
      ts.isBinaryExpression(p) ||
      ts.isJsxExpression(p)
    ) {
      n = p;
    } else if (!expr && ts.isPropertyAssignment(p) && nameOf(p) === '$' && ts.isObjectLiteralExpression(p.parent)) {
      expr = true;
      n = p.parent;
    } else {
      break;
    }
  }
  const p = n.parent;
  if (ts.isPropertyAssignment(p) && p.initializer === n) {
    const prop = nameOf(p);
    // `props: { label: '...' }` of a schema node.
    const owner =
      prop === 'label' && ts.isPropertyAssignment(p.parent.parent) && nameOf(p.parent.parent) === 'props'
        ? p.parent.parent.parent
        : p.parent;
    return { prop, expr, button: isButtonNode(owner) };
  }
  if (ts.isJsxAttribute(p) && p.initializer === n) {
    return { prop: p.name.getText(tree), expr, button: isButtonTag(p.parent.parent.tagName.getText(tree)) };
  }
  if (ts.isArrayLiteralExpression(p) && ts.isPropertyAssignment(p.parent) && nameOf(p.parent) === 'children') {
    return { prop: 'children', expr, button: isButtonNode(p.parent.parent) };
  }
  if (ts.isCallExpression(p) && p.arguments[0] === n) return { expr, button: isButtonCall(calleeName(p)) };
  return { expr };
}

/** Findings of one TypeScript or TSX file: the string and template literals the person reads. */
export function scanSource(file, source) {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  const ignored = ignoredLines(source);
  const out = [];

  function report(node, text, button) {
    const line = tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;
    if (ignored.has(line)) return;
    const hits = check(text, file).map(({ phrase, rule }) => [phrase, rule.fix]);
    if (button && /:\s/.test(text)) hits.push([': ', 'a plain verb of one to three words']);
    for (const [phrase, fix] of hits) out.push({ line, phrase, message: `${file}:${line}: "${phrase}" -> ${fix}` });
  }

  function literal(node, text) {
    const calls = [];
    for (let n = node; n.parent; n = n.parent) {
      if ((ts.isCallExpression(n.parent) || ts.isNewExpression(n.parent)) && n.parent.expression !== n) {
        calls.unshift(calleeName(n.parent));
      }
    }
    const { prop, expr, button } = slotOf(node, tree);
    // `$: "expression"` is code; the words are in its quotes.
    if (expr) {
      for (const piece of quoted(text)) if (isUi(piece, calls, prop)) report(node, piece, button);
    } else if (isUi(text, calls, prop)) report(node, text, button);
  }

  (function walk(node) {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) literal(node, node.text);
    else if (ts.isTemplateExpression(node)) {
      // The text parts, with `_` where a `${}` sits; the `${}` expressions are walked on their own below.
      literal(node, node.head.text + node.templateSpans.map((s) => `_${s.literal.text}`).join(''));
    } else if (ts.isJsxText(node)) {
      const text = node.text.replace(/\s+/g, ' ').trim();
      const tag = ts.isJsxElement(node.parent) ? node.parent.openingElement.tagName.getText(tree) : '';
      // A `<style>` body is code, not words.
      if (text && tag !== 'style') report(node, text, isButtonTag(tag));
    }
    ts.forEachChild(node, walk);
  })(tree);
  return out.sort((a, b) => a.line - b.line);
}

/** What `pnpm copy:check` reads: where a person reads words, relative to the repository root. */
export const SCOPE = [
  'packages/templates',
  'packages/identity-portal/src',
  'packages/app-shell/src',
  'apps/we-mobile/src',
  'apps/we-web/src',
];

/**
 * Not read: sample content (a demo space's posts, a field guide's entries) is data a template shows, not words
 * of the product; the others are files whose strings are being reworded in another change and still say
 * "node". That is not a licence: delete the line when that change lands.
 */
export const SKIP_FILES = [
  'packages/templates/cartridges/src/examples/',
  'packages/app-shell/src/shared/stores/runtime/hosting.ts',
];

/** Tests, stories, declarations, generated files and the folders of tests, fixtures, builds and dependencies. */
const SKIP = /(?:^|\/)(?:node_modules|tests|fixtures|dist[^/]*)\/|\.(?:test|spec|stories|d|generated)\.[cm]?tsx?$/;

/** Scan every file of SCOPE under `root` (the repository root). */
export function scanRepo(root) {
  const out = [];
  for (const dir of SCOPE) {
    for (const entry of readdirSync(join(root, dir), { recursive: true, withFileTypes: true })) {
      const path = join(entry.parentPath, entry.name);
      const rel = relative(root, path);
      if (!entry.isFile() || !/\.tsx?$/.test(rel) || SKIP.test(rel) || SKIP_FILES.some((p) => rel.startsWith(p)))
        continue;
      out.push(...scanSource(rel, readFileSync(path, 'utf8')));
    }
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = scanRepo(fileURLToPath(new URL('..', import.meta.url)));
  for (const f of found) console.error(f.message);
  if (found.length) {
    console.error(
      `\n${found.length} forbidden phrase(s) in UI strings. See docs/ui-copy.md. A string that must keep one carries "// ui-copy-ignore".`,
    );
    process.exit(1);
  }
  console.log('copy:check: no forbidden phrase in the UI strings.');
}
