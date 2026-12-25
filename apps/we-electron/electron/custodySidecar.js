/**
 * The custody service, as the `ad4m-custody` sidecar (ad4m's `ad4m-custody`, `src/sidecar.rs`): the person's
 * master key and the identity flows, in a process of its own beside the executor. The Tauri app
 * links the same crate; here it is a child process because the main process is Node.
 *
 * It speaks lines of JSON: a request `{id, method, params}` on its stdin, the answer `{id, result}`
 * or `{id, error}` on its stdout, in the order they finish. It exits when its stdin closes, so it
 * never outlives this process.
 *
 * The custody credential (the one the executor's `--custody-channel` admits, distinct from the admin
 * credential the window gets) is the first line written to its stdin, before any request — never on
 * its command line, which every user of the computer can read through `ps`, and never in its
 * environment, a file (`/proc/<pid>/environ`) the renderer's admin credential can read through an
 * executor call. The sidecar refuses to start with `AD4M_CUSTODY_CREDENTIAL` or
 * `AD4M_CUSTODY_CREDENTIAL_FILE` set. The admin credential does not reach it at all.
 */
import { spawn } from 'child_process';
import { createInterface } from 'readline';

import { stopProcess, withoutCustodyCredential } from './executorProcess.js';

/** How long a closing sidecar has to exit on its own before it is killed. */
const EXIT_GRACE_MS = 3_000;

/**
 * The command, arguments and environment of one sidecar start, and `stdin`: the line to write to it
 * before anything else, the credential.
 */
export function custodySpawn({ binary, executorPort, universe, credential, baseEnv }) {
  // The universe picks the custody folder and the names in the secret store: no default, a sidecar
  // of the wrong one would keep a staging app's keys beside production's.
  if (universe !== 'development' && universe !== 'staging' && universe !== 'production') {
    throw new Error(
      `[we] the custody sidecar needs the universe, development, staging or production, not ${JSON.stringify(universe)}`,
    );
  }
  if (typeof credential !== 'string' || !credential.trim() || /[\r\n]/.test(credential)) {
    throw new Error('[we] the custody sidecar needs the custody credential, one non-blank line');
  }
  // The admin credential is the renderer's, and a custody credential travels on stdin only.
  const env = withoutCustodyCredential(baseEnv);
  delete env.AD4M_ADMIN_CREDENTIAL;
  delete env.WE_EXTERNAL_AD4M_TOKEN;
  return {
    command: binary,
    args: ['--executor-port', String(executorPort), '--universe', universe],
    env,
    stdin: `${credential}\n`,
  };
}

/**
 * Requests over `child`'s stdin and stdout. `call` resolves with the answer's `result`, and rejects
 * with its `error`, or when the sidecar has stopped.
 */
export function custodyClient(child) {
  let nextId = 1;
  const pending = new Map();
  let stopped = null;

  const fail = (reason) => {
    stopped = reason;
    for (const { reject } of pending.values()) reject(new Error(reason));
    pending.clear();
  };

  createInterface({ input: child.stdout }).on('line', (line) => {
    let answer;
    try {
      answer = JSON.parse(line);
    } catch {
      return;
    }
    const waiting = pending.get(answer.id);
    if (!waiting) return;
    pending.delete(answer.id);
    if ('error' in answer) waiting.reject(new Error(answer.error));
    else waiting.resolve(answer.result);
  });
  child.on('exit', () => fail('the custody service stopped'));
  child.on('error', (err) => fail(`the custody service could not start: ${err.message}`));
  // Writing to a sidecar that has just exited is answered by `exit` above, not by a throw here.
  child.stdin.on('error', () => {});

  return {
    call(method, params = {}) {
      if (stopped) return Promise.reject(new Error(stopped));
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        child.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
      });
    },
  };
}

/**
 * Starts the sidecar. Its stderr goes to `log` (the executor log): the crate writes no secret
 * there, and stdout carries only answers.
 */
export function startCustody({
  binary,
  executorPort,
  universe,
  credential,
  baseEnv = process.env,
  log = console.log,
  onExit = () => {},
}) {
  const { command, args, env, stdin } = custodySpawn({
    binary,
    executorPort,
    universe,
    credential,
    baseEnv,
  });
  // A group of its own, as the executor's is, so a stop can reach it whatever it started.
  const child = spawn(command, args, { detached: true, stdio: ['pipe', 'pipe', 'pipe'], env });
  child.unref();
  // The credential before any request: the sidecar reads nothing else until it has it. A sidecar
  // that failed to start is answered by `exit`/`error` below, not by a throw from this write.
  child.stdin.on('error', () => {});
  child.stdin.write(stdin);
  createInterface({ input: child.stderr }).on('line', (line) => log(line));
  const client = custodyClient(child);
  // How it ended goes to the log whatever ended it, and to `onExit`, which decides whether to start
  // another: a sidecar that stopped on its own leaves every later call failing until one does.
  child.on('exit', (code, signal) => {
    log(`[custody] exited (code ${code}, signal ${signal})`);
    onExit({ code, signal });
  });

  return {
    call: client.call,
    /** Closes its stdin, which ends the open step and the process; kills it if it lingers. */
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
      let timer;
      const exited = new Promise((resolve) => child.once('exit', () => resolve(true)));
      const late = new Promise((resolve) => (timer = setTimeout(() => resolve(false), EXIT_GRACE_MS)));
      child.stdin.end();
      const inTime = await Promise.race([exited, late]);
      clearTimeout(timer);
      if (!inTime) await stopProcess(child.pid);
    },
  };
}

/**
 * Keeps one sidecar running: `start({ onExit })` starts one, and one that stops on its own — a crash,
 * or killed from outside — is started again, so identity does not stay off for the rest of the
 * session. Not endlessly: a sidecar that cannot stay up is broken, and a loop would only fill the
 * log, so after `restarts` stops within `windowMs` it is left off. A supervisor stopped on purpose
 * starts nothing again. A start that throws (a credential that is not one line, say) leaves it off
 * too, rather than stopping whatever called it: the app opens with identity off.
 */
export function superviseCustody({ start, restarts = 3, windowMs = 60_000, now = Date.now, log = console.error }) {
  let current = null;
  let crashes = [];
  let stopped = false;

  const run = () => {
    let started = null;
    try {
      started = start({
        onExit: ({ code, signal }) => {
          if (stopped || current !== started) return;
          current = null;
          const at = now();
          crashes = crashes.filter((then) => at - then < windowMs);
          if (crashes.length >= restarts) {
            log(
              `[custody] stopped ${restarts + 1} times within ${windowMs / 1000} s (last: code ${code}, signal ${signal}); identity is off until the executor starts again.`,
            );
            return;
          }
          crashes.push(at);
          log(`[custody] stopped on its own (code ${code}, signal ${signal}); starting it again.`);
          run();
        },
      });
    } catch (err) {
      log(`[custody] could not start (${err.message}); identity is off until the executor starts again.`);
    }
    current = started;
  };
  run();

  return {
    /** The running sidecar's client, or null while none runs. */
    current: () => current,
    /** Stops it, and starts nothing again. */
    async stop() {
      stopped = true;
      const running = current;
      current = null;
      await running?.stop();
    },
  };
}
