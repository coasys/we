# Workflow vectors: changes

An implementation states the version of this set it passes. The version is in every file of the set
(`version`). A major version changes the file's shape or an answer a step expects; a minor one adds
cases; a patch changes wording only.

## 1.3.0

Adds two cases. Every file of the set is now at this version; no answer of an earlier case changed.

- `completion.json`: an operation needing the agreement of two, called by a state one person may enter,
  is refused when installed (`agreement-short-at-install`); called by a state asking for three, it runs
  once they have asked (`agreement-met`). The file's operations add `stampOnceAgreed`.

## 1.2.0

Adds a kind of file, with its schema and its function in the runner's contract, pinning what the
workflows spec 0.1 now says about runs opened apart from records, and what the operations spec 1.5
says about an operation needing agreement. Every file of the set is now at this version; no answer of
an earlier case changed.

- `agreement.json`: 7 cases of an operation declaring `agreement`, over an `Errand` type the file
  declares. Invoking it writes nothing and answers pending with the run it opened; the agreement runs it
  with the args that run kept; two invocations on one record are two runs, each completing once with
  its own args; an agreement the invoker alone meets runs it at once; a vote against holds back a rule
  with no veto; an operation on no record keeps its args too; a withdrawn ask starts the count again;
  args the operation would refuse open nothing. An implementation answers `invoke(file, case)`.

## 1.1.0

Adds a step and two cases, and two kinds of file, each with its schema and its function in the
runner's contract, pinning what the workflows spec 0.1 now says about votes against a move, unwired
slots, consensus rules beyond a count and a final state that calls an operation. Every file of the set
is now at this version; no answer of a 1.0.0 case changed.

- `workflows.json`: a `vote` step (`reject` or `abstain` on a move), the outcomes `not-asked` and
  `unwired` in the schema of a move's answer, and two cases: `unwired` (an ask into a state counting a
  slot nobody has wired is refused, and nothing waits) and `vote-against` (a vote against a move
  nobody asked for is refused `not-asked`; the asker's vote against replaces their ask). Both were
  cases of WE's backend conformance suite, written in TypeScript.
- `consensus.json`: 21 cases, one rule each over role grants (some revoked) and votes in order, with
  whether the rule holds over the last votes and at which vote the record moves. Every form of rule
  (`atLeast`, `ratio`, `majority`, `every`, `noVeto`, `allOf`, `anyOf`), a tie, nobody holding the
  role, a changed mind, and votes by somebody the rule does not count. An implementation answers
  `holds(rule, grants, votes)`; the runner replays the votes.
- `completion.json`: 7 cases of a final state calling a declared operation, over an `Errand` type the
  file declares: the operation runs as the person whose ask agreed the move, with args read from the
  record and the move; it reaches what the record's relations hold, and a read off the closed list
  fails `closedRead` when it runs and is refused when installed; an operation that fails, or a
  completion the policy refuses, leaves the move waiting with what held it. An implementation answers
  `complete(file, case)`.

## 1.0.0

The first set, pinning the workflows spec 0.1: six cases over a workflow of four states, one of
them needing two approvals and one needing evidence.

- A definition reads back as written, and a changed rule replaces the old one.
- A move is reported, seen by a watcher and kept as a step; an ask short of agreement waits; a move
  whose evidence is missing is refused, and made once it is there, with it as the move's evidence.
- A record that predates the workflow enters where the caller says it stands.
- A second ask by the same person does not count again, and the asker can withdraw.
- A workflow a record is going through cannot be removed.

These were cases of WE's backend conformance suite, written in TypeScript; they are the same cases
as data, over two neutral record types the file declares.
