# Dataset lifecycle

A **dataset** is the neutral name for one queryable data container; on AD4M it is a perspective. `DatasetLifecyclePort` manages which datasets exist: list, get, create, remove, publish, join and subscribe. `AgentSessionPort` says whether the agent's session is usable: `status`, `signUp`, `signIn`, `signOut` and `me`.

**Why:** Boot, dataset switching, and space create and join are expressible against these two ports. So the in-memory backend runs the same flows in tests with no executor. A `DatasetRef` pairs the metadata that the shell reads (id, name, shared address) with the opaque handle that queries use, so neither side has to reconstruct the other.

**Parent:** [Backend contract](README.md)

<details><summary>How it works</summary>

| `DatasetRef` field | Meaning                                                                   |
| ------------------ | ------------------------------------------------------------------------- |
| `id`               | the backend-local id; it has no meaning on another agent's machine        |
| `name`             | the dataset name                                                          |
| `sharedUri`        | the global address with its scheme, once published or joined              |
| `sharedId`         | the global id without a scheme; shared records store and compare this one |
| `handle`           | the opaque `DatasetHandle` ([Data source](data-source.md))                |

| `DatasetLifecyclePort` member                  | What it does                                                   |
| ---------------------------------------------- | -------------------------------------------------------------- |
| `list()`, `get(id)`                            | read the datasets                                              |
| `status?(id)`                                  | how far a shared dataset has synced (`DatasetStatus`)          |
| `create(name)`, `remove(id)`                   | make or delete a local dataset                                 |
| `publish?(id, { sharing, server })`            | share a local dataset; returns `uri` and `sharedId`            |
| `join?(idOrUri)`                               | join a shared dataset; accepts a full URI or a bare shared id  |
| `whenSynced?(id)`                              | resolves when a joined dataset holds the shared data           |
| `members?(id)`                                 | the other agents that hold a shared dataset                    |
| `sharingOptions?()`                            | the ways `publish` can sync: `peer-to-peer` or `server`        |
| `sharedIdOf(uri)`                              | the `sharedId` that a full URI names; a bare id stays as it is |
| `subscribe({ onAdded, onUpdated, onRemoved })` | change events; returns an unsubscribe function                 |

`signIn` rejects with `CredentialsRefusedError` for wrong credentials and for nothing else; the shell says "Incorrect password" only then. A dropped connection or a backend fault keeps its own error, and the sign-in screen shows its reason.

A backend with no sharing concept omits `publish` and `join`. `parseServerUrl` refuses a server that is not an http(s) address or that carries a username or password, and drops a bare origin's trailing "/". What WE does with these calls is on [Spaces](../spaces/README.md).

`list` and the subscription's events carry the datasets the backend counts as this agent's own — on a node that hosts other people, their perspectives would otherwise sit beside the operator's ([Hosting](../../hosts/platform/hosting.md)). An adapter that learns who the agent is after a first list announces `removed` for each ref it already returned that the filter now drops ([AD4M adapter](../adapters/ad4m.md)).

</details>

<details><summary>Where in the code</summary>

- [packages/backend-system/shared/src/lifecycle.ts](../../../packages/backend-system/shared/src/lifecycle.ts): `DatasetRef`, `DatasetChangeHandlers`, `SharingOption`, `DatasetLifecyclePort`, `AgentSessionPort`, `SessionTimeoutError`, `CredentialsRefusedError`, `parseServerUrl`.
- [packages/backend-system/ad4m/src/lifecycleAdapter.ts](../../../packages/backend-system/ad4m/src/lifecycleAdapter.ts): `createAd4mDatasetLifecycle`, `createAd4mAgentSession`.
- [packages/backend-system/inmemory/src/lifecycle.ts](../../../packages/backend-system/inmemory/src/lifecycle.ts): `createInMemoryLifecycle`, `createInMemoryAgentSession`.

</details>
