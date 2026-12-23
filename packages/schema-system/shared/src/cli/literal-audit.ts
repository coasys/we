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
 * 2. **A named role or family**: `p: 'surface'`, `gap: 'peers'`, `variant: 'caption'`.
 * 3. **A scale step**: `gap: '250'`, `fontSize: '150'`, `r: '350'`. The theme gives each step its
 *    value, and has half steps for the values between.
 * 4. **A literal**, only for layout: a pane's width, a percentage, `fr`, an aspect ratio.
 *
 * ## What is reported
 *
 * - A length on a prop that is always look: padding, margin, gap, corners, type size, line height,
 *   tracking, an icon's size.
 * - A fixed height or width on a component that takes a `size`, since its size is how a theme
 *   reaches it.
 * - A weight that is not a step of the weight scale (`fontWeight: 600` as a number, `650`), a face
 *   that is not one of the theme's (`base`, `heading`, `mono`), an opacity other than 0 or 1, a
 *   border wider than a hairline, a shadow that is not a step of the theme's shadow scale, a
 *   transition with its own duration.
 * - A colour written out (hex, `rgb()`, `oklch()` and the rest) in `bg`, `color`, `ring`, a border,
 *   or a shape's marks, where a role, a palette position or a colour the theme names belongs.
 * - The same values written in raw CSS, in `styles`.
 *
 * Widths and heights on layout boxes are layout and are not reported; nor are percentages, `fr`,
 * viewport units, `0`, `auto`, an expression (`{ $: … }`), or anything reading a variable.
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
import { readFile, writeFile } from 'node:fs/promises';
import { register } from 'node:module';
import { join, relative, resolve } from 'node:path';

import { childrenOf } from '../treeUtils';
import type { SchemaNode } from '../types';
import { templateExports, templateSources } from './auditSources';
import { lookLiterals } from './literalRules';

register('./assetHooks.mjs', import.meta.url);

interface Node {
  type?: string;
  meta?: unknown;
  props?: Record<string, unknown>;
  children?: unknown;
  [k: string]: unknown;
}

const isNode = (v: unknown): v is Node => !!v && typeof v === 'object' && !Array.isArray(v);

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
const LITERAL_EXCEPTIONS: Exception[] = [
  /*
    The holarchy's zoom is timed by the app shell, not by the theme: `ENTER_MS` (650), `HANDOVER_MS` (400) in
    packages/app-shell/src/shared/stores/space/holarchy.ts hold the address change back for exactly that long, and
    the fades are fractions of it. A duration token (`'300'`, a theme's `animationSpeed`) would let the picture
    finish before, or after, the store moves on. `ZOOM_MS` in coasys-core/home.ts is the same number, pinned by a test.
  */
  {
    file: 'packages/templates/cartridges/src/coasys-core/app.ts',
    literal: 'styles.transition=opacity 455ms ease',
    reason: 'The other orbs fade over 70% of ENTER_MS (650) in the app shell holarchy store.',
  },
  {
    file: 'packages/templates/cartridges/src/coasys-core/app.ts',
    literal: 'styles.transition=opacity 325ms ease',
    reason: 'The ribbons fade over 50% of ENTER_MS (650) in the app shell holarchy store.',
  },
  {
    file: 'packages/templates/cartridges/src/coasys-core/app.ts',
    literal: 'styles.transition=transform 650ms cubic-bezier(0.55, 0, 0.2, 1), opacity var(--we-transition-300) ease',
    reason: 'The zoom runs for ENTER_MS (650) in the app shell holarchy store, which changes the address when it ends.',
  },
  /*
    The workflow map (`flowEditor` in packages/templates/kit/src/we/workflows.ts) is drawn on a pixel grid: a step is
    `STATION` px wide, a line joining two runs at `MID` px down it, and a line climbing to another lane is cut to
    `height - lanes * pitch` px where pitch holds `LANE_GAP`. A step of the space scale is in rem, so a theme that moved one
    would slide the lines off the steps they join. The same values are in every consumer's baseline (`SpaceHow.ts`,
    `coasys/space/socialDna.ts`); this cartridge is new, so they are named here.
  */
  ...[
    'borderBottom=3px solid accent',
    'borderLeft=3px solid accent',
    'borderRight=3px solid accent',
    'gap=32px',
    'mt=8px',
    'mt=12px',
    'mt=21px',
  ].map((literal) => ({
    file: 'packages/templates/cartridges/src/coasys-core/space/dna.ts',
    literal,
    reason:
      'The workflow map is laid out in px from STATION, MID and LANE_GAP in the kit (workflows.ts); a step would misalign its lines.',
  })),
];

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
files.push(...(await templateSources(roots)));
const sources = new Map<string, string>();
for (const file of files) sources.set(file, await readFile(file, 'utf-8').catch(() => ''));

/** Every literal on every node, with every file whose walk reached it. */
const found = new Map<Node, Map<string, { type: string; files: Set<string> }>>();
/*
  Nodes each file's walk has reached. Per file: one shared set let the first file to reach a node
  (a package's `index.ts`, which only re-exports) claim everything under it, so a re-export was
  charged with literals its own source never wrote and the files that wrote them showed none.
*/
const seenIn = new Map<string, Set<Node>>();

function scan(node: Node, props: Record<string, unknown>, file: string) {
  for (const id of lookLiterals(node.type ?? '', props)) record(node, file, id);
}

function record(node: Node, file: string, id: string) {
  const at = found.get(node) ?? new Map<string, { type: string; files: Set<string> }>();
  const entry = at.get(id) ?? { type: node.type ?? '?', files: new Set<string>() };
  entry.files.add(file);
  at.set(id, entry);
  found.set(node, at);
}

function walk(node: Node, file: string) {
  const seen = seenIn.get(file) ?? seenIn.set(file, new Set()).get(file)!;
  if (seen.has(node)) return;
  seen.add(node);
  scan(node, node.props ?? {}, file);
  for (const child of childrenOf(node as SchemaNode)) walk(child, file);
}

for (const file of files) {
  if (FIXTURES.some((re) => re.test(file))) continue;
  let mod: Record<string, unknown>;
  const loaded = await templateExports(file);
  if (!loaded) continue; // Not every file in a template package is a schema.
  mod = loaded;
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
  `\n${total} literal look values where a component, a name, a step or the theme belongs ` +
    `(${Object.values(baseline).reduce((a, b) => a + b, 0)} in the baseline). --all lists them.`,
);
if (failed || stale.length > 0) {
  console.log(
    '\nA template sizes things by component (`size`), by name (`gap: peers`, `p: surface`, ' +
      "`variant: 'caption'`) or by scale step (`gap: '250'`), so the theme decides the length. " +
      'See docs/architecture/theming.md.',
  );
  process.exitCode = 1;
}
