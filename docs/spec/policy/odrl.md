# Policy: ODRL reading

Every policy of this spec is an [ODRL 2.2](https://www.w3.org/TR/odrl-model/) policy. This file
gives the ODRL policy a document denotes, so that a reader that knows ODRL reads it with its meaning,
and the profile's own terms are told apart from ODRL's.

The profile is `https://we.example/ns/policy#`, written `pol:` here. **The IRI is provisional**, as
the other readings' are, until the family's shared namespace is decided. ODRL's terms are `odrl:`.
Record types and fields are the IRIs [Records: RDF reading](../records/rdf.md#iris) gives them.

## The policy

| Document        | ODRL                                                                            |
| --------------- | ------------------------------------------------------------------------------- |
| the policy      | an `odrl:Set` with `odrl:profile pol:`, its `odrl:uid` the `Policy` record's id |
| `format`        | `pol:format`                                                                    |
| `frozen: true`  | `pol:frozen true`                                                               |
| each permission | an `odrl:permission` of the set                                                 |

The profile uses permissions only. A policy of this profile has no `odrl:prohibition`, no
`odrl:obligation` and no `odrl:duty`; a reader that finds one is not reading a policy of this profile.

## A permission

| Document                             | ODRL                                                                                                                                                                                                       |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `action: "T.create"`                 | `odrl:action pol:create` and `odrl:target` the asset collection of records of `T` (below)                                                                                                                  |
| `T.edit`, `T.delete`                 | `pol:edit`, `pol:delete` likewise                                                                                                                                                                          |
| `T.r.add`, `T.r.remove`              | `pol:add`, `pol:remove`, with `pol:relation` the relation `r`'s IRI                                                                                                                                        |
| `F.start`, `F.complete`              | `pol:start`, `pol:complete`, and `odrl:target` the asset collection of workflow `F`'s runs (below)                                                                                                         |
| `F.s.propose`, `F.s.vote`            | `pol:propose`, `pol:vote`, likewise, with `pol:state` the state `s`'s IRI                                                                                                                                  |
| `Bundle.install`, `Bundle.uninstall` | `pol:install`, `pol:uninstall`, and `odrl:target` the dataset                                                                                                                                              |
| a wildcard                           | the same actions, with no `odrl:target` for `*`, and for `*.create` (and the rest, `*.start` and `*.*.propose` among them) the action alone; `F.*` is every flow action with `odrl:target` the runs of `F` |
| `by`                                 | `odrl:assignee`: one party per actor, or a party collection of them                                                                                                                                        |
| `except`                             | an `odrl:refinement` on each assignee party collection: `pol:actor odrl:isNoneOf ( … )`                                                                                                                    |
| `when.record`                        | an `odrl:refinement` on the target collection: per field, a constraint `odrl:leftOperand` the field's IRI, `odrl:operator odrl:eq`, `odrl:rightOperand` the value                                          |
| `when.change.only`                   | an `odrl:constraint` on the permission: `odrl:leftOperand pol:changed`, `odrl:operator pol:within`, the list                                                                                               |
| `when.change.not`                    | the same, with `odrl:operator odrl:isNoneOf`                                                                                                                                                               |

**The target.** An action on records of `T` targets an `odrl:AssetCollection` whose `odrl:source` is
the dataset and whose refinement selects records of `T` (`rdf:type` is `T`, or a type extending it).

**The runs of a workflow.** A flow action on workflow `F` targets an `odrl:AssetCollection` of the
records going through `F`, with `odrl:source` the dataset: a run is a record's place in the workflow,
and the record is what `author` and `when.record` read ([Judgement](judgement.md#the-write-as-judged)).

**The actions.** ODRL's common vocabulary has no action for creating a record, or for adding to a
relation, and its `odrl:modify` and `odrl:delete` are about an asset as a whole. The profile defines
its five: `pol:create`, `pol:edit` (`odrl:includedIn odrl:modify`), `pol:delete`
(`odrl:includedIn odrl:delete`), `pol:add` and `pol:remove` (both `odrl:includedIn odrl:modify`).
For workflows it defines `pol:start`, `pol:propose`, `pol:vote` and `pol:complete` (all
`odrl:includedIn odrl:use`), and for apps `pol:install` and `pol:uninstall` (both
`odrl:includedIn odrl:modify`, of the dataset).

**The actors.**

| Actor         | Party                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------- |
| `anyone`      | `pol:anyone`, a party collection of every party                                                         |
| `member`      | `pol:members`, the party collection of the dataset's members                                            |
| `author`      | `pol:author`, the function party "the creator of the target record": the person `dcterms:creator` names |
| `{ role: s }` | `pol:role/s`, the party collection of the holders of role `s`                                           |

**The operator `pol:within`.** Holds when every member of the left operand (here, the fields an edit
changes) is in the right operand. ODRL's `odrl:isAllOf` and `odrl:isPartOf` are defined for a single
value; `pol:within` is the subset test.

## What ODRL leaves to the profile

ODRL defines what a policy says, and leaves how a policy is evaluated to implementations. This profile
fixes it: a write is allowed exactly when [the judgement](judgement.md) says so. In ODRL's terms:

- **Conflict strategy** is moot: there are only permissions, and any one is enough.
- **Scope** is the profile's own rule: a permission whose target names a type governs that type's
  action alone, and permissions with no type (the wildcards) govern only actions no permission names
  ([Wildcards](format.md#wildcards)). ODRL has no counterpart.
- **Governance actions** (on `Policy`, `Role`, `RoleGrant`, `RoleRevocation`, and `pol:install`,
  `pol:uninstall`) are never in a wildcard's scope.

---

Implemented by: nothing yet.
Pinned by: nothing yet. Planned: an `odrl.json` family, a policy and the triples it denotes.
