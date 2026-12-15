# Policy vectors: changes

An implementation states the version of this set it passes. The version is in every file of the set
(`version`). A major version changes the file's shape or an answer a case expects; a minor one adds
cases; a patch changes wording only.

## 1.1.0

Adds a policy and 14 requests, so 6 policies, 34 requests and 8 writers (1632 cases). Still pins the
policy spec 0.1. No answer to a 1.0.0 case changed.

- The `flows` policy names workflow actions: `*.start`, `*.*.propose` and `*.*.vote` for members, a
  move named exactly (`review.done.propose` for moderators, `review.done.vote` for the author while
  the record is open), every action of one workflow (`grants.*`), and `Bundle.install`.
- Requests for a workflow's actions: starting it (`review.start`), asking for and agreeing to a move
  (`review.in-review.propose`, `review.done.vote` with the record open and closed), completing a run
  (`review.complete`), and a workflow only `grants.*` covers. The cases pin the flow wildcards, the
  scope of a move named exactly, and that no wildcard, `*` included, reaches setting a dataset up for
  an app (`Bundle.install`, `Bundle.uninstall`).
- Requests may carry `classIri`, the class of the record written: governance records are known by
  their class, not their name. The cases make a `Role` of WE's class and one of another app's class
  of the same name, and rewire an app (`Wiring.edit`), a governance action.

## 1.0.0

The first versioned set: 5 policies, 20 requests and 8 writers, every combination as a case (800).
Pins the judgement of the policy spec 0.1.

- The file says what it is: its schema (`policy.schema.json`), its family and version, the spec
  version it pins, and how answers are compared (`compare`).
- The inputs are written in the file itself, no longer generated from the reference implementation's
  source; only `expected` is recorded from it.
