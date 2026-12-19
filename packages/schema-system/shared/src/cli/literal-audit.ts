#!/usr/bin/env node
/**
 * Does any template write a length the theme should own?
 *
 * A template says what goes where; the theme says how it looks. That split is what lets one template
 * match one design pixel for pixel under one theme and still look right under every other. A length
 * written on a node (`gap: '10px'`, `fontSize: '0.75rem'`, a button pinned at `height: '34px'`) is
 * a piece of the look that no theme can reach, so the template matches the design it was drawn from
 * and none after it.
 *
 * For any visual value, in order of preference:
 *
 * 1. **A component** that draws the thing (`we-icon-tile`, a read-only `we-input`), sized by `size`.
 * 2. **A named role or family**: `p: 'surface'`, `gap: 'stack'`, `variant: 'caption'`.
 * 3. **A scale step**: `gap: '250'`, `fontSize: '150'`, `r: '350'`. The theme gives each step its
 *    value, and has half steps for the values between.
 * 4. **A literal**, only for layout: a pane's width, a percentage, `fr`, an aspect ratio.
 *
 * ## What is reported
 *
 * A length on a prop that is always look (spacing, corners, type), and a fixed height or width on a
 * component that takes a `size`, since its size is how a theme reaches it. Widths and heights on
 * layout boxes are layout and are not reported; nor are percentages, `fr`, viewport units, `0`,
 * `auto`, an expression (`{ $: … }`), or anything reading a variable.
 *
 * ## Why it walks the composed tree
 *
 * As `surface-audit` does, and for the same reason: a fragment from `@we/template-kit` puts nodes
 * into a template from another package, and only the composed tree has them all. A finding names
 * the file that most likely wrote it.
 *
 * ## Exceptions
 *
 * `LITERAL_EXCEPTIONS` below. Each entry needs a reason a reviewer can check, and the audit fails on
 * an entry that no longer matches anything, so the list cannot outlive what it excuses.
 *
 * ## The baseline: a ratchet
 *
 * The rule came after most templates were written, and they hold about two thousand literals, most
 * of them in the example cartridges. `literal-baseline.json` records how many each file has. The
 * audit fails when a file has more than its count, or any at all if it has no count, so a new
 * template starts clean and an old one cannot get worse. It also fails when a file has fewer than its
 * count, so the baseline drops as files are converted rather than leaving room to slide back:
 * `--update` rewrites it. Only lower a count by hand, never raise one: a literal that has to stay is
 * an exception, with its reason.
 */
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { register } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { childrenOf } from '../treeUtils';
import type { SchemaNode } from '../types';

register('./assetHooks.mjs', import.meta.url);

interface Node {
  type?: string;
  meta?: unknown;
  props?: Record<string, unknown>;
  children?: unknown;
  [k: string]: unknown;
}

const isNode = (v: unknown): v is Node => !!v && typeof v === 'object' && !Array.isArray(v);

/** Props whose value is always look: room, corners, type. */
const LOOK_PROPS = new Set([
  'p',
  'px',
  'py',
  'pt',
  'pr',
  'pb',
  'pl',
  'padding',
  'gap',
  'rowGap',
  'columnGap',
  'r',
  'rt',
  'rb',
  'rl',
  'rr',
  'rtl',
  'rtr',
  'rbl',
  'rbr',
  'fontSize',
  'lineHeight',
  'letterSpacing',
  'iconSize',
]);

/**
 * Components whose size is a prop. A theme sizes them per size (`components.<name>.sizes`), so a
 * fixed height or width on one is a length the theme cannot move.
 */
const SIZED = new Set([
  'we-button',
  'we-badge',
  'we-tag',
  'we-input',
  'we-select',
  'we-avatar',
  'we-icon-tile',
  'we-icon',
  'we-tab',
  'we-switch',
  'we-checkbox',
  'we-radio',
]);
const SIZED_PROPS = new Set(['height', 'minHeight', 'maxHeight', 'width', 'minWidth', 'size']);

/** Fields whose width is the layout's: how wide a search box or a picker runs is where it sits. */
const WIDTH_IS_LAYOUT = new Set(['we-input', 'we-select']);
const isSizedLook = (type: string, key: string) =>
  SIZED.has(type) && SIZED_PROPS.has(key) && !(WIDTH_IS_LAYOUT.has(type) && /^(min|max)?[wW]idth$/.test(key));

/**
 * A length a theme cannot reach: a number with an absolute or font-relative unit, outside any
 * variable. `1px` is allowed on its own, as a hairline is a stroke rather than a size.
 */
function literalIn(value: unknown): string | null {
  if (typeof value === 'number') return value === 0 ? null : String(value);
  if (typeof value !== 'string') return null;
  const outsideVars = value.replace(/var\([^()]*(\([^()]*\)[^()]*)*\)/g, '');
  const hit = outsideVars.match(/-?\d*\.?\d+(px|rem|em|pt)\b/g)?.filter((m) => m !== '1px');
  return hit && hit.length > 0 ? value : null;
}

interface Exception {
  /** Path from the repo root, as findings print it. */
  file: string;
  /** `prop=value`, as findings print it. */
  literal: string;
  reason: string;
}

/**
 * Lengths that stay, and why. A reason has to say why no component, name or step expresses it.
 */
const LITERAL_EXCEPTIONS: Exception[] = [];

async function walkDir(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walkDir(full)));
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.d.ts'))
      out.push(full);
  }
  return out;
}

/** Fixtures that write every value on purpose, as in `surface-audit`. */
const FIXTURES = [/\/schemas\/shell\/tests\//, /SchemaTests\.schema\.ts$/];

const repoRoot = resolve(import.meta.dirname, '../../../../..');
const BASELINE = join(import.meta.dirname, 'literal-baseline.json');
const update = process.argv.includes('--update');
const verbose = process.argv.includes('--all');
const roots = process.argv
  .slice(2)
  .filter((a) => !a.startsWith('--'))
  .map((a) => resolve(a));
const files: string[] = [];
for (const root of roots) {
  const s = await stat(root).catch(() => null);
  if (!s) continue;
  files.push(...(s.isDirectory() ? await walkDir(root) : [root]));
}
const sources = new Map<string, string>();
for (const file of files) sources.set(file, await readFile(file, 'utf-8').catch(() => ''));

/** Every literal on every node, with every file whose walk reached it. */
const found = new Map<Node, Map<string, { type: string; files: Set<string> }>>();
const seen = new Set<Node>();

/**
 * Props that hold more props, for a state or a width: `hoverProps`, `mdUpProps`, `selectedProps`.
 * A length in one is the same length, written for one condition.
 */
const NESTED_PROPS = /^[a-z][A-Za-z]*Props$/;

function scan(node: Node, props: Record<string, unknown>, file: string, prefix: string) {
  for (const [key, value] of Object.entries(props)) {
    if (NESTED_PROPS.test(key) && isNode(value) && !('$' in value)) {
      scan(node, value, file, `${prefix}${key}.`);
      continue;
    }
    const look = LOOK_PROPS.has(key) || isSizedLook(node.type ?? '', key);
    if (!look) continue;
    const literal = literalIn(value);
    if (!literal) continue;
    const at = found.get(node) ?? new Map<string, { type: string; files: Set<string> }>();
    const id = `${prefix}${key}=${literal}`;
    const entry = at.get(id) ?? { type: node.type ?? '?', files: new Set<string>() };
    entry.files.add(file);
    at.set(id, entry);
    found.set(node, at);
  }
}

function walk(node: Node, file: string) {
  scan(node, node.props ?? {}, file, '');
  if (seen.has(node)) return;
  seen.add(node);
  for (const child of childrenOf(node as SchemaNode)) walk(child, file);
}

for (const file of files) {
  if (FIXTURES.some((re) => re.test(file))) continue;
  let mod: Record<string, unknown>;
  try {
    mod = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
  } catch {
    continue; // Not every file in a template package is a schema.
  }
  for (const value of Object.values(mod)) if (isNode(value)) walk(value, file);
}

/** The file that wrote a literal: one whose source contains the value, deepest first. */
function writer(candidates: Set<string>, literal: string): string {
  const value = literal.slice(literal.indexOf('=') + 1);
  const writes = (f: string) => Number(sources.get(f)?.includes(value) ?? false);
  const depth = (f: string) => f.split('/').length;
  return [...candidates].sort(
    (a, b) =>
      writes(b) - writes(a) ||
      depth(b) - depth(a) ||
      Number(a.endsWith('/index.ts')) - Number(b.endsWith('/index.ts')) ||
      a.localeCompare(b),
  )[0];
}

const byFile = new Map<string, { type: string; literal: string }[]>();
for (const at of found.values()) {
  for (const [literal, { type, files: reached }] of at) {
    const file = relative(repoRoot, writer(reached, literal));
    (byFile.get(file) ?? byFile.set(file, []).get(file)!).push({ type, literal });
  }
}

const excused = new Set<Exception>();
const counts: Record<string, number> = {};
const rowsOf = new Map<string, { type: string; literal: string }[]>();
for (const file of [...byFile.keys()].sort()) {
  const rows = byFile.get(file)!.filter(({ literal }) => {
    const exception = LITERAL_EXCEPTIONS.find((e) => e.file === file && e.literal === literal);
    if (exception) excused.add(exception);
    return !exception;
  });
  if (rows.length === 0) continue;
  counts[file] = rows.length;
  rowsOf.set(
    file,
    rows.sort((a, b) => a.literal.localeCompare(b.literal)),
  );
}

const total = Object.values(counts).reduce((a, b) => a + b, 0);
if (update) {
  await writeFile(BASELINE, `${JSON.stringify(counts, null, 2)}\n`);
  console.log(`Wrote ${relative(repoRoot, BASELINE)}: ${total} literals in ${Object.keys(counts).length} files.`);
  process.exit(0);
}

const baseline = JSON.parse(await readFile(BASELINE, 'utf-8').catch(() => '{}')) as Record<string, number>;
const print = (file: string) => {
  for (const { type, literal } of rowsOf.get(file) ?? []) console.log(`   ${type}  ${literal}`);
};

let failed = false;
for (const file of Object.keys(counts)) {
  const allowed = baseline[file] ?? 0;
  if (counts[file] > allowed) {
    failed = true;
    console.log(`\n${file}: ${counts[file]} literals, ${allowed} allowed`);
    print(file);
  } else if (verbose) {
    console.log(`\n${file}: ${counts[file]} (baseline)`);
    print(file);
  }
}
for (const [file, allowed] of Object.entries(baseline)) {
  const now = counts[file] ?? 0;
  if (now < allowed) {
    failed = true;
    console.log(`\n${file}: ${now} literals, baseline ${allowed}. Lower it: pnpm audit:literals --update`);
  }
}

const stale = LITERAL_EXCEPTIONS.filter((e) => !excused.has(e));
for (const e of stale) console.log(`\nexception matches nothing, remove it: ${e.file} ${e.literal}`);

console.log(
  `\n${total} literal lengths where a component, a name or a step belongs ` +
    `(${Object.values(baseline).reduce((a, b) => a + b, 0)} in the baseline). --all lists them.`,
);
if (failed || stale.length > 0) {
  console.log(
    '\nA template sizes things by component (`size`), by name (`gap: stack`, `p: surface`, ' +
      "`variant: 'caption'`) or by scale step (`gap: '250'`), so the theme decides the length. " +
      'See docs/architecture/theming.md.',
  );
  process.exitCode = 1;
}
