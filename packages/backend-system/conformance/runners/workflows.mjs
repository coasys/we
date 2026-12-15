#!/usr/bin/env node
// Runs the workflow vectors against any implementation of the workflows spec.
//
//   node workflows.mjs --implementation ./my-workflows.mjs [--settle 2000] [file.json ...]
//
// With no files named, every file of the set under `../vectors/workflows/` runs. Each file says by its
// `$schema` what kind of file it is, and each kind asks the implementation for one function, the
// contract `docs/spec/workflows/conformance.md` states:
//
//   workflows.json    open(file, case) → { step(step) → answer, close?() }
//   consensus.json    holds(rule, grants, votes) → boolean
//   completion.json   complete(file, case) → { asks, titles, state } | { refusedAtInstall: true }
//   agreement.json    invoke(file, case) → { steps, titles }
//
// Any of them may answer with a promise. A kind whose function the implementation does not export is
// skipped, and says so: a rule library with no engine has only `holds`.
//
// In `workflows.json` a case is a sequence of steps on one fresh dataset, each with the answer it
// expects. `open` makes a fresh dataset holding the file's `entities` and the case's `dataset`, written
// as the invoker, and answers a session; `step` performs one step as the invoker and answers what it
// came to; `close` lets the dataset go. A step that reads (`read`, `list`, `view`, `history`), or one
// marked `settles`, may be repeated until its answer matches, for up to `--settle` milliseconds: an
// implementation whose writes arrive a moment later is not wrong. Every other step runs once.
//
// In `consensus.json` the runner replays a case's votes itself, asking `holds` after each: whether the
// rule holds, given the role grants, over each voter's last vote. The record moves at the first accept
// after which it holds, since a move happens the moment it does and a vote against moves nothing.
//
// This file needs Node and nothing else, and reads only the vector files. WE's backend suite runs each
// case through the functions below, so this script and WE's harness cannot disagree about a case.

import { readdirSync, readFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { difference } from './compare.mjs';

/** The set's folder: `../vectors/workflows/`. */
export const WORKFLOWS_FOLDER = new URL('../vectors/workflows/', import.meta.url);

/** The step cases: `../vectors/workflows/workflows.json`. */
export const WORKFLOW_VECTORS = new URL('workflows.json', WORKFLOWS_FOLDER);

/** The consensus rules: `../vectors/workflows/consensus.json`. */
export const CONSENSUS_VECTORS = new URL('consensus.json', WORKFLOWS_FOLDER);

/** Completions calling an operation: `../vectors/workflows/completion.json`. */
export const COMPLETION_VECTORS = new URL('completion.json', WORKFLOWS_FOLDER);

/** Operations needing agreement: `../vectors/workflows/agreement.json`. */
export const AGREEMENT_VECTORS = new URL('agreement.json', WORKFLOWS_FOLDER);

/** Every vector file of the set, by path, in code-point order. */
export function workflowsFiles(folder = fileURLToPath(WORKFLOWS_FOLDER)) {
  return readdirSync(folder)
    .filter((name) => name.endsWith('.json') && !name.endsWith('.schema.json'))
    .sort()
    .map((name) => join(folder, name));
}

/** What kind of file it is, from the schema it names: `workflows`, `consensus`, `completion` or `agreement`. */
export function kindOf(file) {
  return basename(String(file.$schema)).replace(/\.schema\.json$/, '');
}

/** The function each kind asks of an implementation. */
export const CONTRACT = { workflows: 'open', consensus: 'holds', completion: 'complete', agreement: 'invoke' };

/** The steps that only read, and so may be repeated. */
export const READS = ['read', 'list', 'view', 'history'];

/** A file of the set, parsed; with none named, `workflows.json`. */
export function readWorkflowVectors(file = WORKFLOW_VECTORS) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** A step's answer as it is compared: under the step's kind, so the file's rule can name each kind's paths. */
const under = (step, answer) => ({ [step.do]: answer === undefined ? null : answer });

/** A step with what it names from the file's tables looked up: an install's definition. */
export function resolveStep(file, step) {
  if (step.do !== 'install') return structuredClone(step);
  const definition = file.definitions[step.definition];
  if (!definition) throw new Error(`no definition "${step.definition}" in the file`);
  return { ...structuredClone(step), definition: structuredClone(definition) };
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * One case, run: `{ id, steps, difference }`. `steps` holds, for each step run, what it expected, what
 * it answered and where they differ; the case stops at the first step that differs, since every later
 * one stands on it. `difference` is `null` when every step matched, otherwise `"step N at <pointer>"`.
 */
export async function runWorkflowCase(file, c, impl, { settle = 0 } = {}) {
  const session = await impl.open(structuredClone(file), structuredClone(c));
  const steps = [];
  try {
    for (const [index, step] of c.steps.entries()) {
      const expected = under(step, step.expect);
      const repeatable = READS.includes(step.do) || step.settles === true;
      const until = Date.now() + settle;
      let actual;
      let found;
      for (;;) {
        const { expect: _expect, settles: _settles, ...asked } = resolveStep(file, step);
        actual = under(step, await session.step(asked));
        found = difference(expected, actual, file.compare);
        if (found === null || !repeatable || Date.now() >= until) break;
        await pause(Math.min(50, Math.max(1, until - Date.now())));
      }
      steps.push({ index, do: step.do, expected, actual, difference: found });
      if (found !== null) return { id: c.id, steps, difference: `step ${index} (${step.do}) at ${found}` };
    }
    return { id: c.id, steps, difference: null };
  } finally {
    await session.close?.();
  }
}

/** Every case of the file, in order. */
export async function runWorkflowVectors(file, impl, opts) {
  const results = [];
  for (const c of file.cases) results.push(await runWorkflowCase(file, c, impl, opts));
  return results;
}

/** Each voter's last vote among the first `count` of `votes`, as `holds` is asked it: `{ [agent]: value }`. */
export function tallyOf(votes, count = votes.length) {
  const tally = {};
  for (const { by, value } of votes.slice(0, count)) tally[by] = value;
  return tally;
}

/**
 * What a consensus case comes to under `holds`: whether the rule holds over everybody's last vote, and
 * the index of the vote at which the record moves (the first accept after which the rule holds), or
 * `null` when it never does.
 */
export async function consensusOf(c, holds) {
  let movesAt = null;
  for (const [at, vote] of c.votes.entries()) {
    if (vote.value !== 'accept') continue;
    if ((await holds(structuredClone(c.rule), structuredClone(c.grants), tallyOf(c.votes, at + 1))) === true) {
      movesAt = at;
      break;
    }
  }
  const holdsNow = (await holds(structuredClone(c.rule), structuredClone(c.grants), tallyOf(c.votes))) === true;
  return { holds: holdsNow, movesAt };
}

/** One consensus case, run: `{ id, expected, actual, difference }`, each answer under `consensus`. */
export async function runConsensusCase(file, c, impl) {
  const expected = { consensus: { holds: c.holds, movesAt: c.movesAt } };
  const actual = { consensus: await consensusOf(c, impl.holds) };
  return { id: c.id, expected, actual, difference: difference(expected, actual, file.compare) };
}

/** `file` with every case's `holds` and `movesAt` replaced by what `holds` answers: how the file is re-recorded. */
export async function recordConsensusVectors(file, holds) {
  const cases = [];
  for (const c of file.cases) cases.push({ ...c, ...(await consensusOf(c, holds)) });
  return { ...file, cases };
}

/** What a completion case expects, as `complete` answers it. */
export function completionExpected(c) {
  if (c.refusedAtInstall) return { complete: { refusedAtInstall: true } };
  return { complete: { asks: c.asks.map(({ by: _by, ...answer }) => answer), titles: c.titles, state: c.state } };
}

/** One completion case, run: `{ id, expected, actual, difference }`, each answer under `complete`. */
export async function runCompletionCase(file, c, impl) {
  const expected = completionExpected(c);
  const actual = { complete: (await impl.complete(structuredClone(file), structuredClone(c))) ?? null };
  return { id: c.id, expected, actual, difference: difference(expected, actual, file.compare) };
}

/** What an agreement case expects, as `invoke` answers it. */
export function agreementExpected(c) {
  return { invoke: { steps: c.steps.map((step) => step.answer), titles: c.titles } };
}

/** One agreement case, run: `{ id, expected, actual, difference }`, each answer under `invoke`. */
export async function runAgreementCase(file, c, impl) {
  const expected = agreementExpected(c);
  const actual = { invoke: (await impl.invoke(structuredClone(file), structuredClone(c))) ?? null };
  return { id: c.id, expected, actual, difference: difference(expected, actual, file.compare) };
}

/**
 * Every case of a file of any kind, in order. A kind whose function `impl` does not export answers
 * `{ skipped }` instead.
 */
export async function runWorkflowsFile(file, impl, opts) {
  const kind = kindOf(file);
  const wanted = CONTRACT[kind];
  if (!wanted) throw new Error(`no runner for a file of kind ${kind}`);
  if (typeof impl[wanted] !== 'function') return { skipped: `the implementation exports no ${wanted}` };
  if (kind === 'workflows') return { results: await runWorkflowVectors(file, impl, opts) };
  const run = kind === 'consensus' ? runConsensusCase : kind === 'agreement' ? runAgreementCase : runCompletionCase;
  const results = [];
  for (const c of file.cases) results.push(await run(file, c, impl));
  return { results };
}

async function main(argv) {
  const arg = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const implementation = arg('--implementation');
  if (!implementation) {
    console.error('usage: node workflows.mjs --implementation <module> [--settle <ms>] [file.json ...]');
    return 2;
  }
  const valued = new Set(['--implementation', '--settle', '--vectors']);
  const named = argv.filter((a, i) => !a.startsWith('--') && !valued.has(argv[i - 1]));
  if (arg('--vectors')) named.push(arg('--vectors'));
  const paths = named.length ? named.map((p) => resolve(p)) : workflowsFiles();
  const impl = await import(pathToFileURL(resolve(implementation)).href);
  const settle = Number(arg('--settle') ?? 0);
  let failures = 0;
  let ran = 0;
  for (const path of paths) {
    const file = readWorkflowVectors(path);
    const name = relative(fileURLToPath(WORKFLOWS_FOLDER), path);
    const run = await runWorkflowsFile(file, impl, { settle });
    if (run.skipped) {
      console.log(`skip ${name}: ${run.skipped}`);
      continue;
    }
    for (const r of run.results) {
      ran++;
      if (r.difference === null) continue;
      failures++;
      const shown = r.steps ? r.steps.at(-1) : r;
      console.log(
        `FAIL ${name} ${r.id}: ${r.difference}\n  expected ${JSON.stringify(shown.expected)}\n  answered ${JSON.stringify(shown.actual)}`,
      );
    }
  }
  const version = readWorkflowVectors(paths[0]).version;
  console.log(`workflow vectors ${version}: ${ran - failures} passed, ${failures} failed`);
  return failures ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await main(process.argv.slice(2));
