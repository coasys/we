# Policy: conformance

The judgement as cases, in one language-neutral file every implementation of it runs:
[`policy.json`](../../../packages/backend-system/conformance/vectors/policy/policy.json). The file
needs nothing beside it but its schema,
[`policy.schema.json`](../../../packages/backend-system/conformance/vectors/policy/policy.schema.json):
every policy, request and writer a case names is in the file.

## The file

`{ $schema, family, version, spec, about, compare, policies, requests, who, cases }`:

| Member     | Holds                                                                                                                    |
| ---------- | ------------------------------------------------------------------------------------------------------------------------ |
| `$schema`  | The schema the file is valid against, beside it.                                                                         |
| `family`   | `"policy"`.                                                                                                              |
| `version`  | The vector set's version ([Versions](#versions)).                                                                        |
| `spec`     | The spec and its version whose judgement the cases pin: `{ "name": "policy", "version": "0.1" }`.                        |
| `compare`  | How an answer is compared with `expected` ([Comparing](#comparing)).                                                     |
| `policies` | Named policy documents, as stored: some valid, some holding permissions that are not well formed, one in a newer format. |
| `requests` | Named [requests](judgement.md#the-write-as-judged): an action, and the author, `before`, `after` and `changed` it needs. |
| `who`      | Named [facts](judgement.md#the-write-as-judged) about the writer: `person`, `member`, `roles`.                           |
| `cases`    | One per policy, request and writer: `{ policy, request, who, expected }`.                                                |

`expected` is `null` for an allowed write, or the [refusal](judgement.md#refusals), as an object.

The policies are not held to the [policy format](format.md) by the schema, on purpose: reading a
stored policy that is not valid is part of what the cases test. Each is an object with a `format` and a
`permissions` list, and nothing more is promised about it.

## The runner

An implementation writes one function:

```
judge(policy, request, who) → refusal | null
```

`policy` is the stored document exactly as the file holds it; `judge` reads it as a stored policy
([A valid policy](format.md#a-valid-policy)) and judges `request` for the writer `who`
([Whether a write is allowed](judgement.md#whether-a-write-is-allowed)). The answer is `null` for an
allowed write, or the refusal as a JSON object. `judge` may answer with a promise of either.

For each case: look up its `policy`, `request` and `who` in the file's tables, call `judge`, and compare
the answer with `expected`. An implementation conforms to a version of the set when every case of it
matches.

[`runners/policy.mjs`](../../../packages/backend-system/conformance/runners/policy.mjs) does this for
any implementation that can be called from JavaScript. It needs Node and nothing else:

```sh
node runners/policy.mjs --judge ./my-judge.mjs   # a module exporting judge
```

It is also how WE runs the cases, with WE's judgement bound to the same contract in
[`runners/we-policy.mjs`](../../../packages/backend-system/conformance/runners/we-policy.mjs), so this
section and WE's own run cannot say different things.

## Comparing

The answer and `expected` are compared as JSON values: an object's keys in any order, a list in its
order, numbers and strings exactly. `compare` is `{ "ignore": [], "unordered": [] }`: nothing is left
out and no list is a set, since a refusal is a flat object. (The same member, in the other families'
files, lists the JSON Pointers each leaves out or compares as a set.) A message is never compared: a
refusal carries none.

## Versions

The file carries the set's version as semver. A major version changes the file's shape or the answer a
case expects; a minor version adds cases; a patch changes only wording. An implementation states the
version of the set it passes, as in "policy vectors 1.1.0". What each version changed is in the
family's [`CHANGELOG.md`](../../../packages/backend-system/conformance/vectors/policy/CHANGELOG.md).

## The cases

The cases are every combination of the file's policies, requests and writers, so a change to the
judgement shows up as each case it changed. The requests include flow actions (`review.start`,
`review.done.propose`, `review.done.vote` with a `record` condition, `review.complete`, a workflow
covered only by `F.*`) and `Bundle.install` / `Bundle.uninstall`, so the file pins the flow
wildcards, the scope rule for a move named exactly, and that no wildcard, `*` included, reaches
setting a dataset up for an app. Two policies (`misspelt`, `unnamed`) hold permissions that are not well
formed beside a `*`, so the file pins that one allows nobody and opens nothing to the wildcard, and
that somebody can still change the rules. The inputs are written in the file by hand; `expected` is recorded
from the reference implementation and re-recorded only on purpose.

> **Planned.** Cases for [the policy in force](judgement.md#the-policy-in-force): a dataset's policy
> versions, roles and grants over time, and the policy each moment reads as. Today they are pinned by
> [`spacePolicy.test.ts`](../../../packages/app-shell/tests/spacePolicy.test.ts).

---

Implemented by: [`runners/policy.mjs`](../../../packages/backend-system/conformance/runners/policy.mjs)
(the runner and the contract), [`runners/compare.mjs`](../../../packages/backend-system/conformance/runners/compare.mjs)
(the comparison), [`runners/we-policy.mjs`](../../../packages/backend-system/conformance/runners/we-policy.mjs)
(WE's judgement bound to it).
Pinned by: [`policyVectors.test.ts`](../../../packages/backend-system/conformance/tests/policyVectors.test.ts)
(runs every case through WE's judgement, and checks the cases are every combination;
`UPDATE_POLICY_VECTORS=1` re-records `expected`) and
[`vectorFiles.test.ts`](../../../packages/backend-system/conformance/tests/vectorFiles.test.ts) (the
file is valid against its schema, and its version is in the changelog).
