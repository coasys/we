/**
 * What a suite of the built Coasys app stands on: one executor (multi-user, MCP on), one served build
 * of the app, one browser, and the model servers the executor uses (`coasys-spaces/models.mjs`): a
 * language model, the stub or a real one by tier, and in the real tier a speech-to-text model.
 *
 * Made once per suite by {@link createWorldContext}, which takes the suite's environment prefix. The
 * coasys-spaces suite passes `COASYS_SPACES` (`coasys-spaces/context.mjs`), so the variable names its
 * callers set, ad4m's nightly among them, stay as they were. The view suite passes `WE_VIEWS`.
 *
 * The world is made on the first call to `world()` and closed once, after the last test of the file
 * that made the context. Each vertical then makes its own people (fresh accounts, so one vertical's
 * installs and spaces never leak into the next) and wraps each step in `step`, which saves a screenshot
 * of every page the vertical holds when a step fails, skips the steps after it, and keeps the
 * vertical's Playwright trace when anything in it failed.
 *
 * Environment, each name read with the prefix (`<PREFIX>_TIER`):
 *
 * - `TIER` — `stub` (default) or `real`.
 * - `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` — the real tier's OpenAI-compatible language model.
 * - `TRANSCRIPTION_BASE_URL` — the real tier's OpenAI-compatible speech server
 *   (`/v1/audio/transcriptions`, e.g. speaches). Not set: the stub server writes the transcript, and
 *   the run log says so. `TRANSCRIPTION_MODEL` (default: the transcription model AD4M recommends) and
 *   `TRANSCRIPTION_API_KEY` go with it. The stub tier uses none of them: it types its lines into the
 *   call.
 * - `WAV` — the real tier's recording the fake microphone plays.
 * - `ARTIFACTS` — where failure screenshots, traces and the executor log go; else `WE_E2E_ARTIFACTS`,
 *   as for every journey; else a new temp directory.
 * - `LLM_ENDPOINT_KIND`, `LLM_NATIVE_TOOLS`, `LLM_REQUEST_TIMEOUT_SECS`, `LLM_MAX_NUM_CTX` — see
 *   `coasys-spaces/models.mjs`.
 */
import { dirname, join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createAd4mBackendPorts } from '@we/backend-ad4m';
import {
  artifactsDir,
  captureFailure,
  device,
  launchBrowser,
  mintTenant,
  saveArtifact,
  serveDist,
  slug,
  startExecutor,
} from '@we/e2e';

import { modelsFor, needsStubServer, registerModels } from '../coasys-spaces/models.mjs';
import { startStubLlm } from '../coasys-spaces/stub-llm.mjs';
import { dismissNamePrompt } from './space.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

/** The web build under test: `pnpm build:web`, with `WE_SEED=seeds/coasys.seed.json`. */
export const DIST = join(HERE, '..', '..', 'dist');

/** The names `coasys-spaces/models.mjs` reads, each without its prefix. */
const MODEL_VARIABLES = [
  'LLM_BASE_URL',
  'LLM_MODEL',
  'LLM_API_KEY',
  'LLM_ENDPOINT_KIND',
  'LLM_NATIVE_TOOLS',
  'LLM_REQUEST_TIMEOUT_SECS',
  'LLM_MAX_NUM_CTX',
  'TRANSCRIPTION_BASE_URL',
  'TRANSCRIPTION_MODEL',
  'TRANSCRIPTION_API_KEY',
];

/**
 * The model variables of a suite's prefix, under the names `models.mjs` reads. `models.mjs` is written
 * for `COASYS_SPACES_*`; another suite's `<PREFIX>_LLM_BASE_URL` is handed to it under that name.
 */
export function modelEnv(prefix, env = process.env) {
  const out = {};
  for (const name of MODEL_VARIABLES) {
    const value = env[`${prefix}_${name}`];
    if (value !== undefined) out[`COASYS_SPACES_${name}`] = value;
  }
  return out;
}

/**
 * The shared world of one suite, and its verticals.
 *
 * - `prefix` — the environment prefix (`COASYS_SPACES`).
 * - `name` — what the suite's log lines and its artifacts directory are called (`coasys-spaces`).
 * - `wav` — the recording the fake microphone plays in the real tier, unless `<PREFIX>_WAV` names one.
 * - `env` — the environment to read; default `process.env`.
 * - `timeouts` — `{ world }`: how long making the world may take; default 600 s.
 */
export function createWorldContext({ prefix, name, wav, env = process.env, timeouts = {} }) {
  const variable = (key) => env[`${prefix}_${key}`];
  const TIER = variable('TIER') === 'real' ? 'real' : 'stub';
  const STUB = TIER === 'stub';
  const ARTIFACTS = artifactsDir({ dir: variable('ARTIFACTS'), prefix: `${name}-` });

  /** How long a step waits for what interpretation, sync or a flow write produces. Longer for a real model. */
  const SLOW = STUB ? 120_000 : 600_000;

  /** How long a step may take by default: one {@link SLOW} wait, and two minutes for the screen around it. */
  const STEP = SLOW + 120_000;

  /**
   * How long a step that holds a call until it finds records may take (`callThatFinds` in
   * `coasys-spaces/steps.mjs`): the lines landing, then interpretation, each up to {@link SLOW}, and five
   * minutes for starting, leaving and reaching the call on the screen.
   */
  const CALL_STEP = 2 * SLOW + 300_000;

  /**
   * How long making the world may take: the executor, its models, the served app and the browser. Its
   * own budget, apart from a step's. The executor downloads no model: each runs on a server of its own.
   */
  const WORLD = timeouts.world ?? 600_000;

  let made = null;

  /**
   * What the world has started so far. Kept apart from `made` so that a world which fails half-way —
   * no web build to serve, say — still has its stub and its executor stopped.
   */
  const started = { stub: null, executor: null, app: null, browser: null };

  /** The shared world, made on first use. */
  function world() {
    made ??= (async () => {
      // The scripted lines, spoken (fixtures/call.wav), unless another recording is named.
      const recording = resolve(variable('WAV') ?? wav);
      try {
        const models = modelEnv(prefix, env);
        // In the real tier the stub server only writes the transcript, and only when no speech server
        // is named; `stub` below is the stub tier's language model, which steps read the script from.
        const server = (started.stub = needsStubServer(TIER, models) ? await startStubLlm() : null);
        const { llm, transcriber } = modelsFor({ tier: TIER, env: models, stub: server });
        const executor = (started.executor = await startExecutor({ mcp: true }));
        await registerModels(executor.admin, { llm, transcriber });
        const app = (started.app = await serveDist(DIST));
        const browser = (started.browser = await launchBrowser({ fakeAudio: STUB ? undefined : recording }));
        return {
          executor,
          app,
          browser,
          llm,
          transcriber,
          stub: STUB ? server : null,
          // The stub that writes the real tier's transcript, when no speech server is named. V4 pins
          // its question on it. Null in the stub tier, and when a speech server does the writing.
          speech: transcriber?.stubbed ? server : null,
        };
      } catch (error) {
        await stopStarted();
        throw error;
      }
    })();
    return made;
  }

  /**
   * Stops whatever the world has started, once each, and leaves the executor's log beside the other
   * artifacts.
   */
  async function stopStarted() {
    const { browser, app, executor, stub } = started;
    Object.assign(started, { stub: null, executor: null, app: null, browser: null });
    try {
      await browser?.close().catch(() => {});
      await app?.close().catch(() => {});
      if (executor) {
        saveArtifact(join(ARTIFACTS, 'executor.log'), executor.log());
        try {
          executor.admin.close?.();
        } finally {
          await executor.stop().catch(() => {});
        }
      }
    } finally {
      await stub?.close().catch(() => {});
    }
  }

  /** Closes the world, whether it was made or failed half-way. */
  async function closeWorld() {
    if (!made) return;
    await made.catch(() => null);
    await stopStarted();
    console.log(`${name}: artifacts in ${ARTIFACTS}`);
  }
  after(closeWorld);

  /**
   * A screenshot and an accessibility snapshot of every page a vertical holds, named for the vertical,
   * the step and the person, and the executor's log so far.
   */
  function snapshotAll(v, title) {
    const pages = v.people.flatMap((who) =>
      (who.device?.context.pages() ?? []).map((page, i) => ({ label: `${slug(who.name)}-${i}`, page })),
    );
    return captureFailure({
      dir: ARTIFACTS,
      name: `${v.slug}-${slug(title).slice(0, 60)}`,
      pages,
      executor: started.executor,
    });
  }

  /**
   * A vertical: one `describe`, its people, and its failure artifacts. `body(v)` declares the steps with
   * `v.step(name, fn)` and `v.todo(words)`, and makes people with `await v.person(name)` inside a step.
   */
  function vertical(verticalName, body) {
    const v = {
      name: verticalName,
      slug: slug(verticalName),
      failed: false,
      people: [],
      /** A fresh account signed in on its own device, its app open and its name given. */
      async person(display) {
        const w = await world();
        const account = await mintTenant(w.executor, `${slug(display)}-${v.slug}`);
        // Held from here, so the vertical's teardown closes the account's client even if a step below
        // throws; `device`, `page` and `ports` are filled in as they are made.
        const who = { name: display, account, client: account.client, did: account.did, device: null, page: null };
        v.people.push(who);
        const dev = (who.device = await device(w.browser, w.executor, account, { name: `${display}/${v.slug}` }));
        await dev.context.tracing.start({ screenshots: true, snapshots: true, title: `${verticalName}: ${display}` });
        const page = (who.page = await dev.tab('main'));
        await page.goto(w.app.url);
        await page.getByRole('textbox', { name: 'Name...', exact: true }).waitFor({ timeout: 120_000 });
        await dismissNamePrompt(page, display);
        await page.getByRole('textbox', { name: 'Name...', exact: true }).waitFor({ state: 'hidden', timeout: 30_000 });
        // The prompt can come back on a later load, before the saved name has reached the app. It covers
        // the page, so it is answered whenever it stands in the way of an action.
        await page.addLocatorHandler(page.getByRole('textbox', { name: 'Name...', exact: true }), () =>
          dismissNamePrompt(page, display),
        );
        who.ports = createAd4mBackendPorts(account.client, { selfId: () => account.did });
        return who;
      },
      step(title, fn, opts = {}) {
        it(title, { timeout: opts.timeout ?? STEP }, async (t) => {
          if (v.failed) {
            t.skip('an earlier step of this vertical failed');
            return;
          }
          try {
            await fn(t);
          } catch (error) {
            v.failed = true;
            await snapshotAll(v, title);
            throw error;
          }
        });
      },
      todo(words) {
        it.todo(words);
      },
      closers: [],
      /** Something to undo when the vertical ends, pass or fail — a client with no browser, say. */
      onClose(fn) {
        v.closers.push(fn);
      },
    };

    describe(verticalName, () => {
      // Made before the first step, on its own budget: see `WORLD`.
      before(() => world(), { timeout: WORLD });
      after(async () => {
        for (const who of v.people) {
          try {
            if (who.device) {
              try {
                const trace = v.failed ? join(ARTIFACTS, `${v.slug}-${slug(who.name)}.trace.zip`) : undefined;
                await who.device.context.tracing.stop(trace ? { path: trace } : {}).catch(() => {});
                if (v.failed || process.env.WE_LIVE_VERBOSE) {
                  saveArtifact(join(ARTIFACTS, `${v.slug}-${slug(who.name)}.console.log`), who.device.logs.join('\n'));
                }
              } finally {
                await who.device.close().catch(() => {});
              }
            }
          } finally {
            // The account's client reconnects its socket for ever once the executor stops, which keeps
            // the test process alive after the last test.
            await Promise.resolve()
              .then(() => who.account.client.close?.())
              .catch(() => {});
          }
        }
        for (const close of v.closers)
          await Promise.resolve()
            .then(close)
            .catch(() => {});
      });
      body(v);
    });
    return v;
  }

  return { TIER, STUB, ARTIFACTS, SLOW, STEP, CALL_STEP, WORLD, world, vertical, closeWorld, started };
}
