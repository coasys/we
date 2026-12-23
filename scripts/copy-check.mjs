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
 *   - the value of a UI property of an object (`label: '...'`, `sub: '...'`, `placeholder: '...'`), which is how
 *     the schema templates carry their words
 *   - an argument of a UI call (`button('...')`, `setError('...')`, `settingRow('...')`)
 *   - a sentence: two or more words, starting with a capital letter or a digit, of letters and ordinary punctuation
 *
 * and it is not read when it sits in a quiet call (`console.*`, `querySelector`, `fetch`, `new Error`, ...),
 * in a property that names a machine thing (`id`, `class`, `style`, `testId`, `query`, `prompt`, ...), or
 * in a file that is a test. A string that must keep a forbidden phrase carries `// ui-copy-ignore` on its line
 * or alone on the line before it (`{/* ui-copy-ignore *\/}` in JSX).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

/** Words around a "rotate" that make it a turn of a picture or an object and not of a key. */
const TURNING =
  /\b(?:images?|photos?|pictures?|canvas|clockwise|degrees?|90|180|flip|crop|shapes?|objects?|selection|sprites?|globe|camera|angle)\b/i;
/** Words around an "unlink" or a "revoke" that make it about a device or a key. */
const DEVICE = /\b(?:devices?|phones?|computers?|laptops?|keys?|hosts?|identity|master|bot)\b/i;

/**
 * Phrases that must not reach a screen. `fix` is what to write instead. `when` limits a rule to texts it
 * suits (a word with two meanings); `allow` lets a text through that it would otherwise report.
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
  { name: 'rotate', re: /\brotat(?:e|es|ed|ing|ion)\b/i, fix: 'replace', skip: TURNING },
  { name: '12 words', re: /\b12 words\b/i, fix: 'recovery phrase', allow: 'instruction' },
  { name: 'executor', re: /\bexecutors?\b/i, fix: 'Coasys' },
  { name: 'unlink', re: /\bunlink(?:s|ed|ing)?\b/i, fix: 'remove', need: DEVICE },
  { name: 'revoke', re: /\brevok(?:e|es|ed|ing)\b/i, fix: 'lock out', need: DEVICE },
  { name: '— (em dash)', re: /—/, fix: 'a full stop', dash: true },
];

/** "12 words" is allowed as a count ("3 of 12 words") and after an instruction verb ("Enter the 12 words"). */
const WORDS_OK = [
  /\bof 12 words\b/i,
  /\b(?:enter|type|write|give|have|read|copy|check|paste|spell|find)\s+(?:in\s+)?(?:the |your |all |these )?12 words\b/i,
  /\b12 words (?:in order|from your paper|one by one)\b/i,
];

/** Attributes of a JSX element and properties of an object whose string value a person reads. */
const UI_PROPS = new Set([
  'title',
  'label',
  'sub',
  'subtitle',
  'placeholder',
  'aria-label',
  'ariaLabel',
  'alt',
  'text',
  'description',
  'hint',
  'message',
  'summary',
  'tooltip',
  'confirmLabel',
  'cancelLabel',
  'caption',
  'detail',
  'heading',
  'lead',
  'empty',
  'error',
  'success',
  'badge',
  'helperText',
  'emptyText',
  'loadingText',
]);
/** Properties that hold a machine thing even when the value reads like words. */
const MACHINE_PROPS = new Set([
  'id',
  'class',
  'className',
  'style',
  'css',
  'testId',
  'testid',
  'selector',
  'query',
  'sparql',
  'sql',
  'prompt',
  'systemPrompt',
  'instructions',
  'url',
  'href',
  'src',
  'path',
  'key',
  'icon',
  'role',
  'type',
  'kind',
  'event',
  'expression',
  'when',
  'script',
  'code',
  'schema',
  'model',
  'cmd',
  'command',
  '$invoke',
  '$ref',
  '$view',
  'interpretationHint',
]);

/** Calls whose string arguments the person reads. */
const UI_CALLS = new Set([
  'setError',
  'setStatus',
  'setMessage',
  'failed',
  'toast',
  'notify',
  'showToast',
  'alert',
  'confirm',
  'textContent',
  'settingRow',
  'hint',
  'subHeader',
  'sectionHeader',
  'bulletItem',
  'heading',
  'paragraph',
]);
/** Calls whose string arguments never reach a screen. */
const QUIET_CALLS = new Set([
  'log',
  'warn',
  'info',
  'debug',
  'error',
  'trace',
  'Error',
  'TypeError',
  'RangeError',
  'querySelector',
  'querySelectorAll',
  'getElementById',
  'closest',
  'matches',
  'getAttribute',
  'hasAttribute',
  'removeAttribute',
  'import',
  'require',
  'describe',
  'it',
  'test',
  'expect',
  'toBe',
  'toEqual',
  'toContain',
  'toThrow',
  'URL',
  'fetch',
  'addEventListener',
  'removeEventListener',
  'dispatchEvent',
  'CustomEvent',
  'Event',
  'matchMedia',
  'getItem',
  'setItem',
  'removeItem',
  'has',
  'get',
  'set',
  'delete',
  'startsWith',
  'endsWith',
  'includes',
  'replace',
  'replaceAll',
  'split',
  'join',
  'padStart',
  'padEnd',
  'RegExp',
  'Symbol',
  'animate',
  'resolve',
  'postMessage',
  'open',
  'sign',
  'digest',
  'importKey',
  'generateKey',
  'encode',
  'atob',
  'btoa',
  'assert',
  'invoke',
  'emit',
  'on',
  'off',
  'once',
  'createElement',
  'createElementNS',
  'classList',
  'setProperty',
  'getPropertyValue',
  'lazy',
  'createContext',
  'createSignal',
  'createStore',
  'translate',
  'exec',
  'execSync',
  'spawn',
  'Worker',
]);

/** Calls that make a button: a label there must not chain with a colon. */
const isButtonCall = (name) => /button$/i.test(name);
/** JSX elements that are a button. */
const isButtonTag = (name) => /^(?:we-)?(?:icon-)?button$/i.test(name);

/** The quoted pieces of an expression (`$: "a ? 'Hide' : 'Details'"`): the expression is code, its quotes may hold words. */
function quoted(expression) {
  const out = [];
  for (const m of expression.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g))
    out.push((m[1] ?? m[2] ?? m[3]).replace(/^`|`$/g, '').replace(/\$\{[^}]*\}/g, '_'));
  return out;
}

/** Does this text read as a sentence a person sees: two or more words of plain letters and punctuation? */
const reads = (text) =>
  /^[A-Z0-9_][A-Za-z0-9_\s,.'’!?:;()\-—/&%"“”]*$/.test(text) && /\S\s+\S/.test(text) && /[A-Za-z]{2}/.test(text);

/**
 * Is this literal one the person reads?
 * `calls` are the names of the calls it sits in, innermost last; `prop` is the property or attribute it is the value of.
 */
function isUi(text, calls, prop) {
  if (!text.trim()) return false;
  // CSS and code: `rotate(5deg)`, `translate(1px,2px)`, `fn(a)`; a sentence has a space before its bracket.
  if (/\w\([^)\s]*\)/.test(text)) return false;
  if (prop && MACHINE_PROPS.has(prop)) return false;
  if (calls.some((c) => QUIET_CALLS.has(c))) return false;
  if (prop && UI_PROPS.has(prop)) return !/^(?:https?:|\/|\.|#|data:)/.test(text);
  if (calls.some((c) => UI_CALLS.has(c) || isButtonCall(c))) {
    // A word of one piece is a label only when it is capitalised: `rowButton('Remove', ...)`, not `'weApp.devices.unlink'`.
    return !/^(?:https?:|\/|\.|#|data:)/.test(text) && (/\s/.test(text) || /^[A-Z][a-z]+$/.test(text));
  }
  if (/^(?:https?:|\/|\.|#|data:)/.test(text)) return false;
  return reads(text);
}

/** The name a call goes by: `button` in `button(...)`, `show` in `stage.show(...)`, `URL` in `new URL(...)`. */
function calleeName(call) {
  const e = call.expression;
  if (ts.isIdentifier(e)) return e.text;
  if (ts.isPropertyAccessExpression(e)) return e.name.text;
  return e.kind === ts.SyntaxKind.ImportKeyword ? 'import' : '';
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

/** The rules a text breaks; `file` (relative to the repository root) decides where the em dash rule applies. */
export function check(text, file = '') {
  const found = [];
  for (const rule of RULES) {
    if (rule.dash && file && !EM_DASH_PATHS.some((p) => file.startsWith(p))) continue;
    const m = rule.re.exec(text);
    if (!m) continue;
    if (rule.allow === 'instruction' && WORDS_OK.some((ok) => ok.test(text))) continue;
    if (rule.skip?.test(text)) continue;
    if (rule.need && !rule.need.test(text)) continue;
    found.push({ phrase: m[0], rule });
  }
  return found;
}

const finding = (file, line, phrase, fix) => ({
  file,
  line,
  phrase,
  fix,
  message: `${file}:${line}: "${phrase}" -> ${fix}`,
});

/** The name of the property or attribute a node is the value of, if it is one. */
function propOf(node) {
  let n = node;
  // `label: cond ? 'a' : 'b'` and `label: 'a' + b`: the value is the conditional or the sum, not the literal.
  while (
    n.parent &&
    (ts.isConditionalExpression(n.parent) ||
      ts.isParenthesizedExpression(n.parent) ||
      ts.isBinaryExpression(n.parent) ||
      ts.isAsExpression(n.parent) ||
      ts.isJsxExpression(n.parent) ||
      ts.isNonNullExpression(n.parent))
  ) {
    if (ts.isConditionalExpression(n.parent) && n.parent.condition === n) return undefined;
    n = n.parent;
  }
  const p = n.parent;
  if (!p) return undefined;
  if ((ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p)) && p.initializer === n) {
    return ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : undefined;
  }
  if (ts.isJsxAttribute(p) && p.initializer === n) return p.name.getText();
  return undefined;
}

/** Findings of one TypeScript or TSX file: the string and template literals the person reads. */
export function scanSource(file, source) {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, kind);
  const ignored = ignoredLines(source);
  const out = [];
  const lineOf = (node) => tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;

  function report(node, text, buttonLabel) {
    const line = lineOf(node);
    if (ignored.has(line)) return;
    for (const { phrase, rule } of check(text, file)) out.push(finding(file, line, phrase, rule.fix));
    if (buttonLabel && /:\s/.test(text)) out.push(finding(file, line, ': ', 'a plain verb of one to three words'));
  }

  function literal(node, text) {
    // Not prose: module specifiers, property names, type literals (`'a' | 'b'`).
    const p = node.parent;
    if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isExternalModuleReference(p)) return;
    if (ts.isLiteralTypeNode(p) || ts.isImportTypeNode(p) || ts.isModuleDeclaration(p)) return;
    if (ts.isTaggedTemplateExpression(p) && p.template === node) return; // css`...`, sql`...`
    if ((ts.isPropertyAssignment(p) || ts.isPropertyDeclaration(p) || ts.isEnumMember(p)) && p.name === node) return;
    if (ts.isCaseClause(p) || ts.isElementAccessExpression(p) || ts.isComputedPropertyName(p)) return;
    if (ts.isBinaryExpression(p) && /^(?:===|!==|==|!=)$/.test(p.operatorToken.getText(tree))) return;
    const calls = [];
    let direct;
    for (let n = node; n.parent; n = n.parent) {
      const up = n.parent;
      if ((ts.isCallExpression(up) || ts.isNewExpression(up)) && up.expression !== n) {
        calls.unshift(calleeName(up));
        direct ??= up.arguments?.[0] === n ? up : undefined;
      }
    }
    const prop = propOf(node);
    if (prop !== '$' && !isUi(text, calls, prop)) return;
    // `$: "expression"` is code; the words are in its quotes.
    if (prop === '$') {
      for (const piece of quoted(text)) if (isUi(piece, calls, undefined)) report(node, piece, false);
      return;
    }
    report(node, text, p === direct && isButtonCall(calleeName(direct)));
  }

  (function walk(node) {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) literal(node, node.text);
    else if (ts.isTemplateExpression(node)) {
      // The text parts, with `_` where a `${}` sits; the `${}` expressions are walked on their own below.
      literal(node, node.head.text + node.templateSpans.map((s) => `_${s.literal.text}`).join(''));
    } else if (ts.isJsxText(node)) {
      const text = node.text.replace(/\s+/g, ' ').trim();
      if (text) {
        const el = node.parent;
        const tag = ts.isJsxElement(el) ? el.openingElement.tagName.getText(tree) : '';
        // `<style>` and `<script>` bodies are code, not words.
        if (!/^(?:style|script|code|pre)$/i.test(tag)) report(node, text, isButtonTag(tag));
      }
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

/** Sample content (a demo space's posts, a field guide's entries) is data a template shows, not words of the product. */
const SAMPLE_CONTENT = [
  'packages/templates/cartridges/src/examples/',
  'packages/templates/cartridges/src/field-guide/',
];

/**
 * Files whose strings are being reworded in another change and still say "node". Not a licence: delete the
 * line when that change lands.
 */
export const PENDING = ['packages/app-shell/src/shared/stores/runtime/hosting.ts'];

const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  'e2e',
  'tests',
  'test',
  '__tests__',
  'fixtures',
  'generated',
  'scripts',
  '.git',
  'stories',
]);
const isTest = (name) => /\.(?:test|spec|stories|d|generated)\.[cm]?tsx?$/.test(name);

function walk(dir, visit) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (SKIP_DIRS.has(name) || name.startsWith('dist')) continue;
      walk(path, visit);
    } else visit(path, name);
  }
}

/** Scan every file of SCOPE under `root` (the repository root). */
export function scanRepo(root) {
  const out = [];
  for (const dir of SCOPE) {
    walk(join(root, dir), (path, name) => {
      if (!/\.tsx?$/.test(name) || isTest(name)) return;
      const rel = relative(root, path);
      if (SAMPLE_CONTENT.some((p) => rel.startsWith(p)) || PENDING.includes(rel)) return;
      out.push(...scanSource(rel, readFileSync(path, 'utf8')));
    });
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const found = scanRepo(root);
  for (const f of found) console.error(f.message);
  if (found.length) {
    console.error(
      `\n${found.length} forbidden phrase(s) in UI strings. See docs/ui-copy.md. A string that must keep one carries "// ui-copy-ignore".`,
    );
    process.exit(1);
  }
  console.log('copy:check: no forbidden phrase in the UI strings.');
}
