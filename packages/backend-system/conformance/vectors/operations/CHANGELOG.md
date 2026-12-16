# Operations vectors: changes

An implementation states the version of this set it passes. The version is in every file of the set
(`version`): `operations.json`, `static-checks.json`, `effects.json`, `ids.json`, `rdf.json`, and
WE's core operations under `we-core/`. A major version changes a file's shape or an answer a case
expects; a minor one adds cases; a patch changes wording only.

## 1.3.0

Pins the operations spec 1.6: an operation needing agreement runs only as the completion of a move that
asked at least as much. No case's answer changed, but a runner must now hand on a completion's `agreed`.

- `operations.json`: a case's `completion` may carry `agreed`, the rule the move met, and
  `completion-agreed` does. A new case, `completion-agreed-by-fewer`, runs the same operation after a
  move of one person and fails `needsAgreement` with nothing written. A completion without `agreed` is
  one nobody is known to have agreed to.
- `static-checks.json`: `static.call-needs-agreement`, a `call` to an operation needing agreement
  (check 12).
- Every file of the set is at this version and pins spec 1.6.

## 1.2.0

Pins the operations spec 1.5: an operation needing agreement. No case's answer changed.

- `operations.json`: four cases. An operation declaring `agreement`, run straight rather than as the
  completion of its agreement, fails `needsAgreement` with nothing written (a new static code); run as
  that completion, it runs with the args its run kept (`receipt.params`). A completion may now be about
  no record, and carry the `params` an opened run was asked with: a record they name by id is on the
  closed list, and one they do not name is not (`closedRead`). The schema's `completion` makes `record`
  and `entity` optional and adds `params`. The file's operations add `renameOnceAgreed`.
- Every file of the set is at this version and pins spec 1.5.

## 1.1.0

Pins the operations spec 1.4: an operation run as a workflow's completion. No case's answer changed.

- `operations.json`: a case may carry `completion` (the record that completed, its entity, the call's
  args read from `this` and `receipt`, and the receipt), and five cases do: the args read from the
  record and the move, a find scoped under the record reaching what its relations hold, a find by an id
  its relations hold, and a find or a write off the closed list failing `closedRead` with nothing
  written. The file's entities add `Wiring`, which is protected.
- `static-checks.json` and `we-core/operations.json`: `Wiring` is a protected entity.
- `we-core/`: WE's `core.moveCard` takes `keepState` (a card the space's workflow moved keeps the state
  its run gave it), and `core.setTaskState` is described as writing the state of a task no workflow
  governs.

## 1.0.0

The first versioned set, pinning the operations spec 1.3. No case's answer changed.

- Every file says what it is: its schema beside it, its family and version, the spec version it pins,
  what a runner does with a case (`about`) and how answers are compared (`compare`). The integer
  `version` each file had (`operations.json` and `we-core/operations.json` at 2, the rest at 1) is
  replaced by the set's version.
- Every operation a case's summary reaches through a call is in the case: `we-core/effects.json`
  carries `calls` for each core operation that calls another, and `rdf.json` for each document that
  does. A runner resolves calls from the file alone; before, those cases needed WE's core operations
  from its source.
- `we-core/placement-drawn.json`'s `note` is its `about`.
