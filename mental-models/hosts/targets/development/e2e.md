# End-to-end tests

`@we/e2e` is the host that every live test runs on. It starts a fresh AD4M executor and makes accounts on it, serves a built app with its production Content-Security-Policy, opens Chrome with one browser context for each device, and saves screenshots and logs when a step fails. A **journey** is a test that follows a person's path through the built web app with this host.

**Why:** The served app gets the production policy from `@we/csp` as a header, so a journey also checks that the app works under that policy (`app.mjs`). The executor is multi-user, as a remote host runs, and every live test signs in as a tenant that joined with a key (`mintTenant`; a host has no email and password sign-up), so what passes for a test also passes for a person (`executor.mjs`). The executor has fresh data, free ports, and no bootstrap, proxy or mDNS, so it never joins a network.

**Parent:** [Development hosts](README.md)

<details><summary>How it works</summary>

| Entry       | Gives                                                                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `env`       | `ROOT`, `executorBinary()` (the binary that `scripts/ad4m-executor.mjs` chooses), `chromePath()` (`WE_CHROME`)                                          |
| `executor`  | `startExecutor()` (data in a temp folder with the prefix `DATA_PREFIX`, `we-live-web-`), `mintTenant`, `registerLlm`, `registerTranscriber`, `freePort` |
| `app`       | `serveDist(dir)`, `productionCsp()`, `currentSeed()`                                                                                                    |
| `browser`   | `launchBrowser()`, `device()` (a signed-in browser context; `size`, `clock` and `session: false` for a view shot), `openConnections`, `videoFlow`       |
| `shots`     | `viewShot` (a picture and the page's text for one state), `settle`, `normalizeAria`, `Manifest`, `sampleMemory`, `SIZES`                                |
| `compare`   | `judge` (a shot against its baseline: same, changed, changed a lot, new, missing), `comparePixels` (pixelmatch over pngjs), `diffText`                  |
| `waits`     | `until`, `within`, `sleep`                                                                                                                              |
| `artifacts` | `captureFailure` (a screenshot and an aria snapshot of each page, and the executor log), `capturing`, `artifactsDir` (`WE_E2E_ARTIFACTS`)               |
| `fake-ai`   | `fakeAiAdmin()`: the `ai` calls of an admin client, refused as the executor refuses them, for tests that start no executor                              |
| `mcp`       | `mcpSession(url, token)`                                                                                                                                |

`pnpm e2e <suite>` runs a suite. The journeys are `calls`, `spaces`, `feed-scale` and `views`, in `apps/we-web/e2e/`. Steps that more than one journey uses are in `apps/we-web/e2e/steps/`; the world that `spaces` and `views` both build (an executor, the served app, Chrome, the models) is `steps/world.mjs`, made once for each prefix of environment variables.

`views` opens every state that its four groups declare (`before-session`, `app-settings`, `calls`, `space-pages`) of the built Coasys app, at a desktop and a phone size, in a world that is the same each time (`views/world.mjs`, a fixed clock, fixed people and spaces). It checks each state, takes a picture and the page's text, and compares both with the baselines. A new view is one file in `apps/we-web/e2e/views/groups/`; the shape and the settings are in `docs/testing/e2e.md`.

</details>

<details><summary>Where in the code</summary>

- [packages/e2e/src/](../../../../packages/e2e/src/): one `.mjs` file and one `.d.mts` file for each entry; [src/index.mjs](../../../../packages/e2e/src/index.mjs) gives all of them.
- [apps/we-web/e2e/](../../../../apps/we-web/e2e/): the journeys; [views/](../../../../apps/we-web/e2e/views/): the view suite and its group files; [scripts/e2e.mjs](../../../../scripts/e2e.mjs): `pnpm e2e`; [scripts/ad4m-executor.mjs](../../../../scripts/ad4m-executor.mjs): which executor binary.
- Depth: [docs/testing/e2e.md](../../../../docs/testing/e2e.md).

</details>
