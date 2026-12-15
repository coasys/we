# Policy: conformance

The judgement as cases, in one language-neutral file every implementation of it runs:
[`policy.json`](../../../packages/backend-system/conformance/vectors/policy/policy.json).

## The file

`{ about, policies, requests, who, cases }`:

| Member     | Holds                                                                                                                    |
| ---------- | ------------------------------------------------------------------------------------------------------------------------ |
| `policies` | Named policy documents, as stored: some valid, some needing lenient reading, one in a newer format.                      |
| `requests` | Named [requests](judgement.md#the-write-as-judged): an action, and the author, `before`, `after` and `changed` it needs. |
| `who`      | Named [facts](judgement.md#the-write-as-judged) about the writer: `person`, `member`, `roles`.                           |
| `cases`    | One per policy, request and writer: `{ policy, request, who, expected }`.                                                |

`expected` is `null` for an allowed write, or the [refusal](judgement.md#refusals), as an object.

## Running

For each case: read the named policy leniently ([A valid policy](format.md#a-valid-policy)), judge
the named request with the named facts, and compare the answer with `expected` as JSON values. An
implementation conforms when every case matches.

The cases are every combination of the file's policies, requests and writers, so a change to the
judgement shows up as each case it changed. The requests include flow actions (`review.start`,
`review.done.propose`, `review.done.vote` with a `record` condition, `review.complete`, a workflow
covered only by `F.*`) and `Bundle.install` / `Bundle.uninstall`, so the file pins the flow
wildcards, the scope rule for a move named exactly, and that no wildcard, `*` included, reaches
setting a dataset up for an app. They are recorded from the reference implementation and
re-recorded only on purpose.

> **Planned.** Cases for [the policy in force](judgement.md#the-policy-in-force): a dataset's policy
> versions, roles and grants over time, and the policy each moment reads as. Today they are pinned by
> [`spacePolicy.test.ts`](../../../packages/app-shell/tests/spacePolicy.test.ts).

---

Implemented by: [`policyVectors.test.ts`](../../../packages/backend-system/shared/src/policyVectors.test.ts)
(makes the cases from WE's evaluator, and fails when the file no longer matches;
`UPDATE_POLICY_VECTORS=1` rewrites it).
