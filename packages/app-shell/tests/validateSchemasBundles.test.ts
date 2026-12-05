/**
 * `pnpm validate:schemas` judges a bundle's screens from before a session as an install does: a
 * reference past their tier is an error there too, since a deployment that edits its JSON base
 * meets no install screen to say so.
 *
 * Run as the real command, with the judge the package's own `validate` script hands it.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const schemaShared = resolve(root, 'packages/schema-system/shared');
const script = (
  JSON.parse(readFileSync(join(schemaShared, 'package.json'), 'utf-8')) as {
    scripts: { validate: string };
  }
).scripts.validate;
const judge = /--bundle-judge (\S+)/.exec(script)?.[1];

const made: string[] = [];
afterAll(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** The command over one directory: no schema files of its own, and the bundles in it. */
function validate(bundles: string) {
  const empty = mkdtempSync(join(tmpdir(), 'we-validate-'));
  made.push(empty);
  const run = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      'src/cli/we-validate-schemas.ts',
      empty,
      '--bundles',
      bundles,
      ...(judge ? ['--bundle-judge', judge] : []),
    ],
    { cwd: schemaShared, encoding: 'utf-8' },
  );
  return { status: run.status, output: `${run.stdout}${run.stderr}`.replace(/\x1b\[\d+m/g, '') };
}

/** A checked-in bundle without its templates, which are held to a baseline this run does not read. */
function checkedIn(file: string): Record<string, unknown> {
  const { templates: _templates, ...rest } = JSON.parse(readFileSync(join(root, 'bundles', file), 'utf-8')) as Record<
    string,
    unknown
  >;
  return rest;
}

function directoryOf(bundles: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'we-validate-'));
  made.push(dir);
  for (const [file, bundle] of Object.entries(bundles)) writeFileSync(join(dir, file), JSON.stringify(bundle));
  return dir;
}

/** The app's bundle with a read added to one of its screens. */
function bundleReading(screen: 'base' | 'bootScreen', reference: string): string {
  const bundle = checkedIn('coasys.bundle.json') as {
    base: { children: unknown[] };
    bootScreen: { props: { then: { children: unknown[] } } };
  };
  const children = screen === 'base' ? bundle.base.children : bundle.bootScreen.props.then.children;
  children.push({ type: 'we-text', children: [{ $: reference }] });
  return directoryOf({ 'edited.bundle.json': bundle });
}

describe('validate:schemas over a bundle’s screens from before a session', () => {
  it('passes the bundles checked in', () => {
    const files = readdirSync(join(root, 'bundles')).filter((file) => file.endsWith('.bundle.json'));
    const run = validate(directoryOf(Object.fromEntries(files.map((file) => [file, checkedIn(file)]))));
    expect(run.output).not.toContain('✗');
    expect(run.status).toBe(0);
  }, 60_000);

  it.each([
    ['base', 'spaceStore.spaceGate'],
    // Within `APP_TIER`, past the sign-in screen's three: `keys` is the base's, not its.
    ['bootScreen', 'identityStore.did'],
  ] as const)(
    'reports a reference in %s past its tier as an error, naming the screen and the reference',
    (screen, reference) => {
      const run = validate(bundleReading(screen, reference));
      expect(run.output).toMatch(new RegExp(`edited\\.bundle\\.json \\(${screen}\\)`));
      expect(run.output).toContain(reference);
      expect(run.status).toBe(1);
    },
    60_000,
  );
});
