# Session start

Session start takes the session from the first connection to the first space. `SessionStore.initialise` connects through the backend connector once and sets the **boot state**: `initialising`, `login`, `createAgent`, `finishing`, `ready` or `error`. The boot screen reads one **sign-in step**, which `signInStep` computes from the boot state and four flags. When the session unlocks, the boot sequence (`startBoot`) loads the person's data and opens the first space.

**Why:** A boot screen that computes its own step from several flags must exclude each branch by hand. A screen that a deployment redraws must then repeat every exclusion, or it shows two steps or none. So `signInStep` computes the step once, and a screen draws the step that it gets. The password is not template state: the [credential field](../../interface/chrome/protected-pieces.md) holds it, and no action that a template can call takes the password as an argument.

**Parent:** [Boot](README.md)

<details><summary>How it works</summary>

1. `composeStores` builds `SessionStore` and registers `startBoot` with `onSessionUnlocked`. `BootController` then starts the [app bridge](../platform/embedded-apps.md). An effect in the store runs `initialise` once.
2. `initialise` calls `firstScreen.hold()`, then `backend.initialize({ selfId, afterFirstScreen, timers })`.
3. `session.status()` sets the state: no agent gives `createAgent`, a locked agent gives `login`, and an unlocked agent runs the post-unlock load. A failure sets `error` and keeps `bootError`.
4. `unlock()` reads `credential.read()`, calls `login`, and then calls `credential.clear()`. `login` calls `session.signIn`. `profileStore.completeAccountSetup` calls `createAgent`, which calls `session.signUp`. After a first run's load, `markReady` sets `finishing` until `finishSetup` sets `ready`.
5. On unlock, `startBoot` runs: `refreshMe`, `subscribeToChanges` and `readDatasets`, then the system datasets and the opening space (`prepareSpaceAt`) in parallel, then `loadDatasets` and `markReady`. After the first screen opens, it runs `loadSpaces`.
6. A guest goes to `/space/<id>`, and joins first when the guest link says `autoJoin`. Any other session goes to the saved deep link, or to `/`.

| Sign-in step             | Shown when                                                                       |
| ------------------------ | -------------------------------------------------------------------------------- |
| `starting`, `failed`     | the data layer comes up, or cannot be reached                                    |
| `waitingOnPerson`        | the connector waits on the person in a window of its own (`ctx.waitingOnPerson`) |
| `unlock`, `create`       | the account is locked, or has no identity yet                                    |
| `settingUp`, `setUpAi`   | a new account's identity is made; then the AI choice (`aiSetupStep.ts`)          |
| `switching`, `preparing` | another account is chosen, or a new account directory is made                    |
| `ready`                  | signed in                                                                        |

</details>

<details><summary>Where in the code</summary>

- [shared/stores/SessionStore.ts](../../../packages/app-shell/src/shared/stores/SessionStore.ts): `BootState`, `initialise`, `login`, `unlock`, `createAgent`, `markReady`, `finishSetup`, `onSessionUnlocked`. The store itself: [Session store](../../data/stores/session.md).
- [shared/composeStores.ts](../../../packages/app-shell/src/shared/composeStores.ts): `startBoot`, the post-unlock load and the first navigation.
- [shared/signInStep.ts](../../../packages/app-shell/src/shared/signInStep.ts): `SignInStep`, `signInStep`; [aiSetupStep.ts](../../../packages/app-shell/src/shared/stores/runtime/aiSetupStep.ts): the AI step of a first run.
- [components/CredentialField.tsx](../../../packages/app-shell/src/frameworks/solid/components/CredentialField.tsx) and [shared/credential.ts](../../../packages/app-shell/src/shared/credential.ts): the credential field and `createCredential`; [credential.ts](../../../packages/app-shell/src/frameworks/solid/credential.ts): the app's one `credential`.

</details>
