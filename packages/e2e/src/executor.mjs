/**
 * A throwaway ad4m executor, and tenants on it.
 *
 * Multi-user by default, as a hosted node runs: the main agent is made at start (it signs every
 * user's token), tenants join with a key (`mintTenant` in `tenants.mjs`; a host has no email and
 * password sign-up), and the admin credential acts as the node's operator — the one that registers
 * a model or grants free access.
 *
 * Isolated from anything else on the machine on purpose: a fresh data directory in the temp dir,
 * free ports for the API and for Holochain (whose defaults a desktop executor already running would
 * hold), and no bootstrap, proxy or mDNS, so it never joins a network. Its storage starts sealed
 * unless it is given a secret, so each executor gets one of its own (`storageSecretEnv`).
 *
 * The data directory's prefix is `we-live-web-` and must stay so: ad4m's own CI runs WE's journeys,
 * cleans `/tmp/we-live-web-*` afterwards, and finds an executor left running by that path.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Ad4mClient } from '@coasys/ad4m';

import { executorBinary } from './env.mjs';
import { startIdentityStore } from './identity-tools.mjs';
import { sleep, within } from './waits.mjs';

export { sleep };

/** The prefix of every data directory this starts. See the header. */
export const DATA_PREFIX = 'we-live-web-';

/** The ad4m universe every test executor runs in (`init --universe`, `run --universe`). */
const UNIVERSE = 'local';

/**
 * A storage secret made for one executor and nobody else: 32 random bytes as 64 hex characters, in
 * a file of its own (mode 0600) that `AD4M_STORAGE_SECRET_FILE` names. Without one the executor
 * starts sealed and answers nothing but its storage status and `storage.unlock`. It comes from a
 * file because `run` refuses `AD4M_STORAGE_SECRET`, and the file sits on the data folder's disk,
 * which the executor refuses too unless `AD4M_ALLOW_SECRET_ON_DATA_DISK` says it is a test.
 */
function storageSecretEnv(dir) {
  const file = join(dir, 'storage-secret');
  writeFileSync(file, `${randomBytes(32).toString('hex')}\n`, { mode: 0o600 });
  return { AD4M_STORAGE_SECRET_FILE: file, AD4M_ALLOW_SECRET_ON_DATA_DISK: 'true' };
}

/** A TCP port free on 127.0.0.1 a moment ago. */
export function freePort() {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });
}

/**
 * Starts an executor and resolves once its API answers and its main agent exists.
 *
 * - `multiUser` — a hosted node's mode (default). `false` runs one agent, as a desktop does.
 * - `mcp` — also serve the MCP endpoint, at the returned `mcpUrl`.
 * - `env` — added to the executor's environment.
 * - `holochain` — run Holochain (default). `false` is for an executor that never syncs, such as the
 *   one a minted tenant's identity is made on.
 * - `tenants` — start an identity-store and point the executor at it, so `mintTenant` can join people
 *   to it (default: with `multiUser`). Needs ad4m's `identity-store` (`identity-tools.mjs`).
 * - `binary` — the executor to run; default the one `scripts/ad4m-executor.mjs` chooses.
 * - `passphrase` — the main agent's.
 * - `logFile` — where its output is written when it stops; default `WE_LIVE_LOG`, else nowhere.
 * - `seed` — a bootstrap seed file to start from instead of the executor's own (`init
 *   --network-bootstrap-seed`): how a test runs languages that are not published yet. Default
 *   `AD4M_SEED`.
 * - `languageSettings` — settings for languages, by address (`{ "<address>": { … } }`), or the path
 *   of a JSON file holding them; written where the executor reads them when it loads a language,
 *   after `init` and before `run`. Default `AD4M_LANGUAGE_SETTINGS`. A seed's local
 *   language-language, for one, finds published languages through its `storagePath`.
 */
export async function startExecutor({
  multiUser = true,
  mcp = false,
  env = {},
  holochain = true,
  tenants = multiUser,
  binary = executorBinary(),
  passphrase = 'we-live',
  readyTimeout = 120_000,
  logFile = process.env.WE_LIVE_LOG,
  seed = process.env.AD4M_SEED || undefined,
  languageSettings = process.env.AD4M_LANGUAGE_SETTINGS || undefined,
} = {}) {
  const dataPath = mkdtempSync(join(tmpdir(), DATA_PREFIX));
  // Beside the data folder, not in it, and removed with it. It keeps the data prefix, which is how
  // ad4m's CI finds and cleans what a run left.
  const secretPath = mkdtempSync(join(tmpdir(), `${DATA_PREFIX}secret-`));
  const storageSecret = storageSecretEnv(secretPath);
  const [port, hcAdminPort, hcAppPort] = [await freePort(), await freePort(), await freePort()];
  const mcpPort = mcp ? await freePort() : null;
  const adminCredential = randomUUID();
  let identityStore = null;
  if (tenants) {
    try {
      identityStore = await startIdentityStore(await freePort());
    } catch (error) {
      rmSync(dataPath, { recursive: true, force: true });
      rmSync(secretPath, { recursive: true, force: true });
      throw error;
    }
  }
  const tenantClients = [];
  // Kept, not printed: it is only worth reading when something went wrong, and then all of it is.
  const output = [];

  // The `local` universe: its seed needs no bootstrap store gateway (its language-language carries the
  // other system languages) and names the link server on 127.0.0.1:3456. Without it the executor takes
  // the build's own universe, whose languages come from a deployed gateway a test must not reach. A
  // `seed` given on top replaces the universe's, for languages not published yet.
  const init = spawnSync(
    binary,
    ['init', '--data-path', dataPath, '--universe', UNIVERSE, ...(seed ? ['--network-bootstrap-seed', seed] : [])],
    { encoding: 'utf8' },
  );
  if (init.status !== 0) {
    rmSync(dataPath, { recursive: true, force: true });
    rmSync(secretPath, { recursive: true, force: true });
    await identityStore?.stop();
    throw new Error(`ad4m-executor init failed: ${init.stderr || init.error}`);
  }
  const settings =
    typeof languageSettings === 'string' ? JSON.parse(readFileSync(languageSettings, 'utf8')) : languageSettings;
  for (const [address, value] of Object.entries(settings ?? {})) {
    const dir = join(dataPath, 'ad4m', 'languages', address);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'settings.json'), JSON.stringify(value));
  }

  // A host lets one address join ten times an hour; a suite's tenants all join from this machine.
  const tenantEnv = identityStore ? { ...identityStore.executorEnv(), AD4M_JOINS_PER_HOUR: '100000' } : {};

  // prettier-ignore
  const child = spawn(binary, [
    'run', '--app-data-path', dataPath, '--universe', UNIVERSE, '--port', String(port),
    '--admin-credential', adminCredential,
    ...(multiUser ? ['--enable-multi-user', 'true'] : []),
    ...(holochain
      ? [
          '--hc-admin-port', String(hcAdminPort), '--hc-app-port', String(hcAppPort),
          '--hc-use-bootstrap', 'false', '--hc-use-proxy', 'false', '--hc-use-local-proxy', 'false',
          '--hc-use-mdns', 'false',
        ]
      : ['--run-holochain', 'false']),
    '--run-dapp-server', 'false',
    ...(mcpPort ? ['--enable-mcp', 'true', '--mcp-port', String(mcpPort)] : []),
  ], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...storageSecret, ...tenantEnv, ...env } });
  child.stdout.on('data', (chunk) => output.push(String(chunk)));
  child.stderr.on('data', (chunk) => output.push(String(chunk)));
  let exit = null;
  const exited = new Promise((done) =>
    child.on('exit', (code, signal) => {
      exit = `code ${code}, signal ${signal}`;
      done();
    }),
  );
  // An interrupted run skips teardown, and the executor outlives it holding its ports — so it goes
  // when this process does, however that happens.
  const orphanGuard = () => child.kill('SIGKILL');
  process.once('exit', orphanGuard);

  const url = `http://127.0.0.1:${port}`;
  const log = () => output.join('');
  let admin;
  let stopped = null;
  const stop = () =>
    (stopped ??= (async () => {
      process.off('exit', orphanGuard);
      // The admin client reconnects its socket for ever once the executor has gone, which would keep
      // the test process alive after the last test.
      admin?.close?.();
      for (const client of tenantClients) client.close?.();
      if (exit === null) {
        // It does not always honour SIGTERM, hence the escalation.
        child.kill('SIGTERM');
        await Promise.race([exited, sleep(10_000)]);
        if (exit === null) child.kill('SIGKILL');
        await exited;
      }
      if (logFile) writeFileSync(logFile, log());
      // Only once it has gone: it writes while shutting down, and a directory removed before that is
      // recreated behind it.
      rmSync(dataPath, { recursive: true, force: true });
      rmSync(secretPath, { recursive: true, force: true });
      await identityStore?.stop();
    })());

  try {
    // Ready means the API answers, not that the port is open: the RPC server comes up last. A fresh
    // client per attempt, each given a few seconds: a client whose first socket was refused never
    // recovers, and its calls hang rather than fail, so retrying on it waits forever.
    const deadline = Date.now() + readyTimeout;
    for (;;) {
      if (exit) throw new Error(`The executor exited before it was ready: ${exit}`);
      const client = new Ad4mClient(url, adminCredential);
      try {
        await within(client.agent.status(), 3_000, 'agent.status');
        admin = client;
        break;
      } catch {
        client.close?.();
        if (Date.now() > deadline) throw new Error(`The executor did not answer within ${readyTimeout / 1_000} s.`);
        await sleep(1_000);
      }
    }
    const status = await admin.agent.status();
    if (!status.isInitialized) await within(admin.agent.generate(passphrase), 120_000, 'agent.generate');
    const mcpUrl = mcpPort ? `http://127.0.0.1:${mcpPort}/mcp` : undefined;
    // `pid` lets a suite read the executor's own CPU and memory (`/proc/<pid>` on Linux).
    return {
      url,
      adminCredential,
      admin,
      mcpUrl,
      multiUser,
      dataPath,
      pid: child.pid,
      output,
      log,
      stop,
      identityStore,
      tenantClients,
    };
  } catch (error) {
    await stop();
    throw new Error(`${error.message}\n--- executor output ---\n${log().slice(-8_000)}`);
  }
}

/**
 * Registers a model server as an endpoint, then one model on it, and makes that model the executor's
 * default of its type. The executor knows a model only as a model on an endpoint (ad4m #1616): the
 * endpoint holds the URL, the key and what it can do; the model names the endpoint and the id the
 * server knows it by. Needs the admin client: endpoints and defaults are the executor's, not one
 * account's.
 *
 * `capabilities` are given, not probed, so a server that is not up yet still registers as what it
 * is. With no `apiKey`, no key is sent: the executor refuses a key over plain HTTP to another host.
 * Resolves with the model's id.
 */
export async function registerModel(
  admin,
  { name, kind, capabilities, modelType, baseUrl, apiKey, model, nativeTools, requestTimeoutSecs, maxNumCtx },
) {
  const endpoint = await within(
    admin.ai.addEndpoint({
      name,
      kind,
      baseUrl,
      capabilities,
      ...(apiKey ? { apiKey } : {}),
      ...(requestTimeoutSecs !== undefined ? { requestTimeoutSecs } : {}),
      ...(maxNumCtx !== undefined ? { maxNumCtx } : {}),
    }),
    60_000,
    'ai.addEndpoint',
  );
  const id = await within(
    admin.ai.addModel({
      name,
      modelType,
      endpointId: endpoint.id,
      remoteModel: model,
      ...(nativeTools !== undefined ? { nativeTools } : {}),
    }),
    60_000,
    'ai.addModel',
  );
  await within(admin.ai.setDefaultModel(modelType, id), 30_000, 'ai.setDefaultModel');
  return id;
}

/**
 * Makes a model on an OpenAI-compatible server (`/v1/chat/completions`) the executor's default
 * language model: the one that call interpretation runs on. `kind` names the server (default
 * `OPEN_AI_COMPATIBLE`; `LLAMA_SERVER` turns its thinking off). `nativeTools`,
 * `requestTimeoutSecs` and `maxNumCtx` are sent only when given; left out, the executor's defaults
 * apply. Resolves with the model's id.
 */
export function registerLlm(
  admin,
  {
    name = 'we-live-llm',
    baseUrl,
    apiKey,
    model,
    kind = 'OPEN_AI_COMPATIBLE',
    nativeTools,
    requestTimeoutSecs,
    maxNumCtx,
  },
) {
  return registerModel(admin, {
    name,
    kind,
    capabilities: ['chat'],
    modelType: 'LLM',
    baseUrl,
    apiKey,
    model,
    nativeTools,
    requestTimeoutSecs,
    maxNumCtx,
  });
}

/**
 * Makes a model on an OpenAI-compatible speech server (`/v1/audio/transcriptions`: speaches, a
 * Whisper or Parakeet wrapper, OpenAI) the executor's default transcription model: the one that
 * writes a call's transcript. Resolves with the model's id.
 */
export function registerTranscriber(admin, { name = 'we-live-transcriber', baseUrl, apiKey, model }) {
  return registerModel(admin, {
    name,
    kind: 'OPEN_AI_AUDIO',
    capabilities: ['transcription'],
    modelType: 'TRANSCRIPTION',
    baseUrl,
    apiKey,
    model,
  });
}
