#!/usr/bin/env node
// Runs the operations vectors against any implementation of the operations spec.
//
//   node operations.mjs --implementation ./my-operations.mjs [file.json ...]
//
// With no files named, every file of the set under `../vectors/operations/` runs. Each file says by
// its `$schema` what kind of file it is, and each kind asks the implementation for one function, the
// contract `docs/spec/operations/conformance.md` states:
//
//   operations.json, we-core/operations.json   run(file, case) → { outcome, records }
//   static-checks.json                         check(file, case) → paths
//   effects.json, we-core/effects.json         summarise(operation, calls) → summary
//   ids.json                                   deriveId(case) → id
//   rdf.json                                   toNQuads(document) → nquads
//                                              fromNQuads(nquads) → document
//                                              effectNQuads(name, operation, calls) → nquads
//   we-core/placement-drawn.json               drawn(rows) → id | null
//
// Any of them may answer with a promise. A kind whose function the implementation does not export is
// skipped, and says so: an operations-only host has no `drawn`.
//
// This file needs Node and nothing else, and reads only the vector files. WE's own suites run each
// case through `runCase` below, so this script and WE's harness cannot disagree about what a case is.

import { readdirSync, readFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { difference } from './compare.mjs';

/** The set's folder: `../vectors/operations/`. */
export const OPERATIONS_VECTORS = new URL('../vectors/operations/', import.meta.url);

/** Every vector file of the set, by path, in code-point order. */
export function operationsFiles(folder = fileURLToPath(OPERATIONS_VECTORS)) {
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? walk(join(dir, entry.name))
        : entry.name.endsWith('.json') && !entry.name.endsWith('.schema.json')
          ? [join(dir, entry.name)]
          : [],
    );
  return walk(folder).sort();
}

/** A file, parsed. */
export function readOperationsFile(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** What kind of file it is, from the schema it names: `operations`, `static-checks`, `effects`, `ids`, `rdf` or `placement-drawn`. */
export function kindOf(file) {
  return basename(String(file.$schema)).replace(/\.schema\.json$/, '');
}

/** The functions each kind asks of an implementation. */
export const CONTRACT = {
  operations: ['run'],
  'static-checks': ['check'],
  effects: ['summarise'],
  ids: ['deriveId'],
  rdf: ['toNQuads', 'fromNQuads', 'effectNQuads'],
  'placement-drawn': ['drawn'],
};

/**
 * What invoking an operation needs under one host's table, read from its summary: the widest group,
 * in the order `groups.width` lists them, that an entity of the summary reaches (an entity the table
 * does not list is in `groups.default`); the categories chosen at call time; whether it destroys; and
 * whether it writes at all.
 */
export function permissionOf(summary, groups) {
  let widest = 0;
  for (const entity of Object.keys(summary.entities))
    widest = Math.max(widest, groups.width.indexOf(groups.entities[entity] ?? groups.default));
  return {
    group: groups.width[widest],
    chosen: Object.keys(summary.categories).sort(),
    destructive: summary.destructive,
    writes: Object.keys(summary.entities).length > 0 || Object.keys(summary.categories).length > 0,
  };
}

/** What a case of each kind expects, and how the implementation's answer is made. */
const KINDS = {
  operations: {
    expected: (c) => ({ outcome: c.outcome, records: c.records }),
    actual: async (file, c, impl) => impl.run(structuredClone(file), structuredClone(c)),
  },
  'static-checks': {
    expected: (c) => ({ refused: c.refused, paths: c.paths }),
    actual: async (file, c, impl) => {
      const paths = await impl.check(structuredClone(file), structuredClone(c));
      return { refused: paths.length > 0, paths };
    },
  },
  effects: {
    expected: (c) => ({ summary: c.summary, permission: c.permission }),
    actual: async (file, c, impl) => {
      const summary = await impl.summarise(structuredClone(c.operation), structuredClone(c.calls ?? {}));
      return { summary, permission: permissionOf(summary, file.groups) };
    },
  },
  ids: {
    expected: (c) => ({ result: c.result }),
    actual: async (_file, c, impl) => ({ result: await impl.deriveId(structuredClone(c)) }),
  },
  rdf: {
    expected: (c) => ({ nquads: c.nquads, document: c.document, summaries: c.summaries }),
    actual: async (_file, c, impl) => {
      const summaries = {};
      for (const [name, operation] of Object.entries(c.document.operations))
        summaries[name] = await impl.effectNQuads(
          `conformance.${name}`,
          structuredClone(operation),
          structuredClone(c.calls ?? {}),
        );
      return {
        nquads: await impl.toNQuads(structuredClone(c.document)),
        document: await impl.fromNQuads(structuredClone(c.nquads)),
        summaries,
      };
    },
  },
  'placement-drawn': {
    expected: (c) => ({ drawn: c.drawn }),
    actual: async (_file, c, impl) => ({ drawn: (await impl.drawn(structuredClone(c.rows))) ?? null }),
  },
};

/**
 * One case, run: `{ id, expected, actual, difference }`, `difference` the JSON Pointer of the first
 * place the answer differs under the file's `compare` (`null` when it matches). A retired case, or one
 * whose function the implementation lacks, comes back `{ id, skipped }` with the reason.
 */
export async function runCase(file, c, impl) {
  const kind = KINDS[kindOf(file)];
  if (!kind) throw new Error(`no runner for a file of kind ${kindOf(file)}`);
  if ('retired' in c) return { id: c.id, skipped: `retired: ${c.retired}` };
  const missing = CONTRACT[kindOf(file)].filter((name) => typeof impl[name] !== 'function');
  if (missing.length) return { id: c.id, skipped: `the implementation has no ${missing.join(', ')}` };
  const expected = kind.expected(c);
  const actual = await kind.actual(file, c, impl);
  return { id: c.id, expected, actual, difference: difference(expected, actual, file.compare) };
}

/** Every case of one file, in order. */
export async function runOperationsFile(file, impl) {
  const results = [];
  for (const c of file.cases) results.push(await runCase(file, c, impl));
  return results;
}

async function main(argv) {
  const i = argv.indexOf('--implementation');
  const implementation = i >= 0 ? argv[i + 1] : undefined;
  if (!implementation) {
    console.error('usage: node operations.mjs --implementation <module> [vector file ...]');
    return 2;
  }
  const named = argv.filter((_, index) => index !== i && index !== i + 1);
  const impl = await import(pathToFileURL(resolve(implementation)).href);
  const paths = named.length ? named.map((path) => resolve(path)) : operationsFiles();
  let failed = 0;
  for (const path of paths) {
    const file = readOperationsFile(path);
    const results = await runOperationsFile(file, impl);
    const ran = results.filter((r) => !r.skipped);
    const wrong = ran.filter((r) => r.difference !== null);
    failed += wrong.length;
    for (const r of wrong)
      console.log(
        `FAIL ${r.id} at ${r.difference}\n  expected ${JSON.stringify(r.expected)}\n  answered ${JSON.stringify(r.actual)}`,
      );
    const name = relative(fileURLToPath(OPERATIONS_VECTORS), path);
    console.log(
      `${name} ${file.version}: ${ran.length - wrong.length} passed, ${wrong.length} failed, ${results.length - ran.length} skipped`,
    );
  }
  return failed ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await main(process.argv.slice(2));
