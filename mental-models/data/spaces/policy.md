# Policy

A space's **policy** is an allow-list of permissions, kept in the space as versioned `Policy` records: nothing is allowed that no permission allows, and there are no deny rules. Where the backend enforces space rules, the host judges every record write against the policy in force, at one point: the write check that `PolicyStore` makes and `wireHost` registers with `@we/entities`.

**Why:** Allow and deny rules together need an order, and that order makes a rulebook hard to read; a mute or a ban is an `except` on the permission instead. The check is at the write path, not in a store or a template, so no caller can go around it. A template's `can()` only decides what to offer, because the write is judged again when it is made.

**Parent:** [Spaces](README.md)

<details><summary>How it works</summary>

1. The rules are held where the backend sets `BackendPorts.enforcesSpaceRules` (`rulesHeld`). The in-memory backend sets it, and the AD4M backend does not. Elsewhere the space keeps and shows its roles and rules, `can()` allows every action, and the newest readable version is the one in force.
2. Every entity has its actions: `<Entity>.create`, `.edit` and `.delete`, and `<Entity>.<relation>.add` and `.remove` (`actionOf`). A permission names one action, or a wildcard (`*.create`, `*.edit`, `*.delete`, `*.*.add`, `*.*.remove`, `*`).
3. A permission is `{ action, by, except?, when? }`. An `Actor` is `anyone`, `member`, `author` or `{ role }`. A `when` holds equality conditions on the record, and for an edit the fields it may change (`only` / `not`).
4. A permission that names an action exactly is the only kind that governs that action. A wildcard covers only the actions that the policy does not name.
5. Every write to a `Policy` record is `Policy.edit`, and handing out a space role is `RoleGrant.create`. No wildcard matches an action on a governance class (`GOVERNANCE_CLASSES`: `Policy`, `Role`, `RoleGrant`, `RoleRevocation`, `Wiring`). `validatePolicy` refuses a policy that names nobody who may edit it, unless it is `frozen`.
6. A [workflow](../backend/workflows.md) has actions too (`flowActionOf`): `<workflow>.start`, `<workflow>.<state>.propose` and `.vote`, and `<workflow>.complete`. `createFlowCheck` judges them.
7. `evaluate(policy, request, who)` returns `null` or a `Refusal`: `not-permitted`, `condition`, `frozen`, `newer-format`, `unreadable`, `needs-agreement` or `append-only`. `PolicyRefusal` is the error, and `isPolicyRefusal` tests for it.
8. `policyInForce` walks the versions oldest first from `OPEN_POLICY`. A version counts only if the policy in force before it let its author do `Policy.edit`, with the space roles held when it was written.
9. `createPolicyCheck` builds the check. A dataset that is not a space is not judged. Rules that cannot be read refuse with `unreadable`. The record is read only when the rule needs it (`needsRecord`).
10. A known space whose `Space` record has not arrived yet (`SpaceArriving`) refuses every write with `unreadable` and `arriving: true`, except the create of its `Space` record.
11. `wireHost` registers the write check (`registerEntityWriteCheck`) and the workflow check (`registerFlowActionCheck`), and removes both on cleanup. A toast shows each `PolicyRefusal`. `governedSpace` returns `null` for system datasets and keeps other spaces for 5 s.
12. Space roles: `Role` and `RoleGrant` records, and a `RoleRevocation` record that ends a grant. The creator writes the `admin` grant (`writeAdminGrant`) and the starting policy (`writeStartingPolicy`, the starter's `policy` preset) before the space is shared. The grant itself is kept, so a version's author can still be judged by the space roles held then.

| Preset                           | Rules                                                                                                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `open` (`OPEN_POLICY`)           | every member may do anything; only admins change the rules and grant space roles. A space with no policy reads as this.                                             |
| `community` (`COMMUNITY_POLICY`) | members create and link, and start, propose and vote in workflows; the author and admins edit; the author, moderators and admins delete; muted members are excepted |

</details>

<details><summary>Where in the code</summary>

- [packages/backend-system/shared/src/policy.ts](../../../packages/backend-system/shared/src/policy.ts): `Policy`, `Permission`, `Actor`, `Condition`, `actionOf`, `evaluate`, `needsRecord`, `validatePolicy`, `readPolicy`, `flowActionOf`, `Refusal`, `PolicyRefusal`, `isPolicyRefusal`, `POLICY_EDIT`.
- [packages/app-shell/src/shared/spacePolicy.ts](../../../packages/app-shell/src/shared/spacePolicy.ts): `OPEN_POLICY`, `COMMUNITY_POLICY`, `POLICY_PRESETS`, `policyInForce`, `createPolicyCheck`, `createFlowCheck`, `SpaceArriving`, `canFrom`.
- [packages/app-shell/src/shared/spaceRoles.ts](../../../packages/app-shell/src/shared/spaceRoles.ts): `ADMIN_ROLE`, `RoleRow`, `RoleGrantRow`, `RoleRevocationRow`.
- [packages/app-shell/src/shared/stores/PolicyStore.ts](../../../packages/app-shell/src/shared/stores/PolicyStore.ts): `PolicyStore`, over its parts in [policy/](../../../packages/app-shell/src/shared/stores/policy): `context.ts` (`rulesHeld`), `writeCheck.ts` (`governedSpace`, `composeWriteCheck`), `roles.ts` (`writeAdminGrant`), `policy.ts` (`writeStartingPolicy`, `setPolicyPreset`) and `wiring.ts`.
- [packages/app-shell/src/shared/wireHost.ts](../../../packages/app-shell/src/shared/wireHost.ts): the registration.
- [docs/spec/policy/](../../../docs/spec/policy/README.md): the format and how it is judged.
- [docs/architecture/space-policy.md](../../../docs/architecture/space-policy.md) and [the decision](../../../docs/architecture/decisions/2026-10-25-a-space-policy-is-an-allow-list-judged-at-the-write.md): the long form.

</details>
