#!/usr/bin/env node
// Runs the policy vectors against any implementation of the judgement.
//
//   node policy.mjs --judge ./my-judge.mjs [--vectors ../vectors/policy/policy.json]
//
// The implementation is a module exporting one function, the contract `conformance.md` states:
//
//   judge(policy, request, who) → refusal | null      (or a promise of one)
//
// `policy` is a stored policy document exactly as the file holds it, to be read as `format.md` says; `request`
// and `who` are the request and the facts about the writer, as the file holds them. The answer is
// `null` for an allowed write, or the refusal as a JSON object.
//
// This file needs Node and nothing else: no package of WE's, no install. It reads only the vector
// file, and the comparison is `compare.mjs` beside it. WE's own test runs its judgement through
// `runPolicyVectors` below, so this script and WE's harness cannot disagree about what a case means.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { difference } from './compare.mjs';

/** The vector file beside this folder: `../vectors/policy/policy.json`. */
export const POLICY_VECTORS = new URL('../vectors/policy/policy.json', import.meta.url);

/** The file, parsed. */
export function readPolicyVectors(file = POLICY_VECTORS) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/**
 * Every case of `vectors`, judged by `judge`: one result per case, in the file's order, each with what
 * was expected, what the judgement answered, and where they differ (`null` when they do not).
 */
export async function runPolicyVectors(vectors, judge) {
  const results = [];
  for (const c of vectors.cases) {
    const policy = vectors.policies[c.policy];
    const request = vectors.requests[c.request];
    const who = vectors.who[c.who];
    if (policy === undefined || request === undefined || who === undefined)
      throw new Error(`case ${c.policy} / ${c.request} / ${c.who} names something the file does not hold`);
    const actual = (await judge(structuredClone(policy), structuredClone(request), structuredClone(who))) ?? null;
    results.push({ ...c, actual, difference: difference(c.expected, actual, vectors.compare) });
  }
  return results;
}

/** `vectors` with every case's `expected` replaced by what `judge` answers: how the file is re-recorded. */
export async function recordPolicyVectors(vectors, judge) {
  const results = await runPolicyVectors(vectors, judge);
  return {
    ...vectors,
    cases: results.map(({ policy, request, who, actual }) => ({ policy, request, who, expected: actual })),
  };
}

/**
 * The file as text, laid out the way it is committed: one case per line, so a change to the
 * judgement reads as the cases it changed.
 */
export function printPolicyVectors(vectors) {
  const { cases, ...head } = vectors;
  const top = JSON.stringify(head, null, 2).replace(/\n}$/, '');
  return `${top},\n  "cases": [\n${cases.map((c) => `    ${JSON.stringify(c)}`).join(',\n')}\n  ]\n}\n`;
}

async function main(argv) {
  const arg = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const judgePath = arg('--judge');
  if (!judgePath) {
    console.error('usage: node policy.mjs --judge <module exporting judge> [--vectors <policy.json>]');
    return 2;
  }
  const vectorsPath = arg('--vectors');
  const vectors = readPolicyVectors(vectorsPath ? resolve(vectorsPath) : POLICY_VECTORS);
  const { judge } = await import(pathToFileURL(resolve(judgePath)).href);
  if (typeof judge !== 'function') {
    console.error(`${judgePath} exports no judge function`);
    return 2;
  }
  const results = await runPolicyVectors(vectors, judge);
  const failed = results.filter((r) => r.difference !== null);
  for (const r of failed)
    console.log(
      `FAIL ${r.policy} / ${r.request} / ${r.who} at ${r.difference}\n  expected ${JSON.stringify(r.expected)}\n  answered ${JSON.stringify(r.actual)}`,
    );
  console.log(`policy vectors ${vectors.version}: ${results.length - failed.length} passed, ${failed.length} failed`);
  return failed.length ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await main(process.argv.slice(2));
