#!/usr/bin/env node
/**
 * Does any template write a scale step where a family says what the step is for?
 *
 * A step (`gap: '300'`) is the theme's length, but it is still a size: a theme can make every 300
 * bigger, and cannot make a list's rows roomier without also moving every other 300 on the page. A
 * family (`gap: 'peers'`, `p: 'item'`, `r: 'control'`) names the job, so a theme reaches the job.
 * Families were there before this audit and templates used them about three times in four
 * thousand; this is what keeps the next family from going the same way.
 *
 * ## What is reported
 *
 * A quoted step on `gap`, a padding prop or a corner prop, equal to what some family resolves to
 * when no theme speaks (see familyRules.ts). Moving the step onto that family changes no pixel
 * under the default theme; picking which family, when several share the value, is the author's
 * call by job. A step no family matches is not reported: steps are the third choice, not a fault.
 *
 * ## Pins
 *
 * Some steps are steps on purpose: a nudge for one glyph's optics, geometry a shape needs, a place
 * that must not move when a theme makes things roomier. Write the reason just before the prop:
 *
 *     /* pinned: aligns the badge with the avatar's centre *\/ gap: '100',
 *
 * A pinned step is not reported, and is counted apart so the pins stay visible. A pin with no
 * reason is an error.
 *
 * ## The baseline: a ratchet
 *
 * As `audit:literals`: `family-baseline.json` holds each file's unpinned count, a file may not go
 * over it or under it, and `--update` rewrites it after a migration.
 *
 * Reads source text, not the composed tree: the finding is about a line an author edits.
 */
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';

import { type FamilyStep, familySteps } from './familyRules';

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

/** Fixtures that write every value on purpose, as in `audit:literals`. */
const FIXTURES = [/\/schemas\/shell\/tests\//, /SchemaTests\.schema\.ts$/, /\/generated\//];

const repoRoot = resolve(import.meta.dirname, '../../../../..');
const BASELINE = join(import.meta.dirname, 'family-baseline.json');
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

const counts: Record<string, number> = {};
const open = new Map<string, FamilyStep[]>();
const unreasoned: string[] = [];
let pinned = 0;
for (const file of files.sort()) {
  if (FIXTURES.some((re) => re.test(file))) continue;
  const rel = relative(repoRoot, file);
  const steps = familySteps(await readFile(file, 'utf-8'));
  const unpinned = steps.filter((s) => s.pinned === undefined);
  pinned += steps.length - unpinned.length;
  for (const s of steps) if (s.pinned === '') unreasoned.push(`${rel}:${s.line}`);
  if (unpinned.length === 0) continue;
  counts[rel] = unpinned.length;
  open.set(rel, unpinned);
}

const total = Object.values(counts).reduce((a, b) => a + b, 0);
if (update) {
  await writeFile(BASELINE, `${JSON.stringify(counts, null, 2)}\n`);
  console.log(`Wrote ${relative(repoRoot, BASELINE)}: ${total} steps in ${Object.keys(counts).length} files.`);
  process.exit(0);
}

const baseline = JSON.parse(await readFile(BASELINE, 'utf-8').catch(() => '{}')) as Record<string, number>;
const print = (file: string) => {
  for (const s of open.get(file) ?? [])
    console.log(`   ${file}:${s.line}  ${s.prop}: '${s.step}'  →  ${s.families.map((f) => `'${f}'`).join(' or ')}`);
};

let failed = false;
for (const file of Object.keys(counts)) {
  const allowed = baseline[file] ?? 0;
  if (counts[file] > allowed) {
    failed = true;
    console.log(`\n${file}: ${counts[file]} steps a family fits, ${allowed} allowed`);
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
    console.log(`\n${file}: ${now} steps a family fits, baseline ${allowed}. Lower it: pnpm audit:families --update`);
  }
}
for (const at of unreasoned) {
  failed = true;
  console.log(`\n${at}: a pin needs its reason: /* pinned: why this stays a step */`);
}

console.log(
  `\n${total} steps where a family says what they are for ` +
    `(${Object.values(baseline).reduce((a, b) => a + b, 0)} in the baseline), ${pinned} pinned. --all lists them.`,
);
if (failed) {
  console.log(
    '\nName the job (`gap: stack`, `p: item`, `r: control`) so a theme can reach it, or pin a step ' +
      'that must stay one: `/* pinned: reason */` just before the prop. See docs/architecture/theming.md.',
  );
  process.exitCode = 1;
}
