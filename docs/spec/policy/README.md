# Policy

**Spec version 0.1 (draft).** Offered as the starting point for a shared policy spec. Until one is
agreed, this is WE's.

A dataset's **policy** says who may write what in it: who may create a record of a type, edit one,
delete one, or add to and remove from its relations. It is held in the dataset, as records, so it
travels with the data, and every engine that writes to the dataset judges each write by it the same
way.

This spec defines the policy document, the one judgement every implementation makes from it, and
which of a dataset's policy versions is in force. It is a profile of ODRL: a policy is an ODRL
policy, read through the [ODRL reading](odrl.md), and a reader that knows ODRL reads it with its
meaning.

> **Why one judgement, everywhere.** In a shared dataset, a write made in one engine is read in
> another. If the two judged it differently, one replica would keep a record the other discarded,
> and the dataset would quietly become two. The judgement is a pure function of the policy, the write
> and the facts about the writer, so every implementation can compute it, and the vectors hold them to
> the same answer.

## Reuses, restricts, adds

**Reuses:**

| Standard                                                        | For                                                                                                                                   |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| [ODRL 2.2 Information Model](https://www.w3.org/TR/odrl-model/) | What a policy is: a set of permissions, each an action an assignee may take on a target, under constraints ([ODRL reading](odrl.md)). |
| [ODRL 2.2 Vocabulary](https://www.w3.org/TR/odrl-vocab/)        | Policy, permission, party collection, asset collection, refinement, the operators `eq`, `isAnyOf`, `isNoneOf`.                        |
| [Records](../records/README.md)                                 | What is written: record types, records, the six writes.                                                                               |

**Restricts:** permissions only: no prohibitions, no duties, no obligations. An ODRL policy with a
prohibition is not a policy of this profile.

**Adds:**

- **record actions**: an action per record type and write, and wildcards over them, with one scope
  rule (an action named exactly is governed only by the permissions naming it);
- **actors** a dataset knows: anyone, its members, the record's author, the holders of a role;
- **conditions on the record before and after the write**, and on which fields an edit changes;
- **a deterministic judgement**: allowed, or refused with a typed reason (ODRL leaves evaluation to
  the implementation);
- **governance actions** no wildcard reaches, so a rule opening everything to members cannot hand them
  the rules;
- **the policy in force**: which of a dataset's policy versions counts, judged by the policy and the
  roles in force when each was written.

## Contents

| File                          | What it specifies                                                              |
| ----------------------------- | ------------------------------------------------------------------------------ |
| [This file](#levels)          | What a policy is for, levels, terms, open questions.                           |
| [Format](format.md)           | The policy document: permissions, actions, actors, conditions; a valid policy. |
| [Judgement](judgement.md)     | Whether a write is allowed; refusals; the policy in force; asking first.       |
| [ODRL reading](odrl.md)       | The ODRL policy each document is.                                              |
| [Conformance](conformance.md) | The vectors.                                                                   |

## Levels

| Level        | What it holds                                                                                                         | Requires    |
| ------------ | --------------------------------------------------------------------------------------------------------------------- | ----------- |
| **core**     | The document, actions and wildcards, the actors `anyone`, `member` and `author`, conditions, the judgement, refusals. | —           |
| **roles**    | The `{ role }` actor: roles, and grants of them as records.                                                           | core        |
| **versions** | The policy in force, from a dataset's policy versions.                                                                | core, roles |

An engine that judges writes implements every level. A reader that only answers "may this person do
this?" (a template choosing what to offer) MAY implement core and roles, with the policy in force
given to it.

## Terms

| Term           | Meaning                                                                                       |
| -------------- | --------------------------------------------------------------------------------------------- |
| **Policy**     | A document of permissions: what a dataset allows, and nothing else.                           |
| **Permission** | That some actors may take an action, perhaps only under a condition.                          |
| **Action**     | A kind of write to a kind of record: `Task.edit`, `Post.replies.add`.                         |
| **Actor**      | Who a permission reaches: anyone, members, the record's author, a role's holders.             |
| **Role**       | A named position in a dataset (`admin`, `moderator`, `muted`), held by the people granted it. |
| **Judgement**  | Whether a write is allowed under a policy, and if not, why.                                   |

## Open for the shared version

1. **No deny rules.** A policy only allows; a mute or a ban is an `except` on the permissions it
   narrows. A profile of ODRL with prohibitions is the alternative. Allow and deny together need
   an order between them; this draft avoids it, at the cost of writing a mute into each permission it
   narrows.
2. **The action vocabulary.** This draft names actions by record type and write (`Task.edit`). An
   engine with governance of its own may name its actions its own way. One vocabulary,
   or a declared mapping between them, is needed before two engines judge one dataset.
3. **Conditions beyond equality.** A condition holds field values by equality only. The where-object
   ([Query](../query/core.md#the-where-object)) is the obvious richer form, so one condition grammar
   serves queries, workflows and policy.
4. **Judging at the write's own moment.** The policy in force is judged by when each version was
   written, read from its timestamp. A timestamp is the writer's to choose, so a demoted writer can
   backdate a write. Judging by a write's causal position (what its writer had seen) fixes that, and
   needs the write to name it.
5. **Reads.** A policy governs writes only. Who may read is the dataset's sharing, not its policy.

## Pending renames

| Key today                                                 | Means                                           | Proposed                      |
| --------------------------------------------------------- | ----------------------------------------------- | ----------------------------- |
| `Entity` in an action                                     | the record type's name                          | kept: the action names a type |
| `RoleGrant`, `RoleRevocation`, `Policy`, `Role`, `Wiring` | the governance record types, known by class IRI | kept                          |

---

Implemented by: [`policy.ts`](../../../packages/backend-system/shared/src/policy.ts) (the format and
the judgement), [`spacePolicy.ts`](../../../packages/app-shell/src/shared/spacePolicy.ts) (presets,
the policy in force, the write check).
Pinned by: [Conformance](conformance.md).
