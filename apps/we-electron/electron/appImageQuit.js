/**
 * The AppImage runtime unmounts its FUSE mount when this process exits. Chromium's utility
 * processes keep that binary mapped. The next page-in after the unmount is SIGBUS (BUS_ADRERR),
 * and the desktop reports a crash on every quit.
 *
 * Kill those processes, and wait until they are gone, while the mount is still up. A signal they
 * have to handle would run more code from the mount, so the signal is SIGKILL.
 */
import { readdirSync, readFileSync, readlinkSync } from 'fs';

const MOUNT_PREFIX = '/tmp/.mount_';
const REAP_BUDGET_MS = 1000;

/** The `/tmp/.mount_*` directory `exe` is on, or null when it is not. */
function mountOf(exe) {
  if (typeof exe !== 'string' || !exe.startsWith(MOUNT_PREFIX)) return null;
  const slash = exe.indexOf('/', MOUNT_PREFIX.length);
  return slash < 0 ? exe : exe.slice(0, slash);
}

/**
 * The FUSE mount this process's binary is on, or null when this is not an AppImage.
 *
 * The mount comes from `selfExe` (`/proc/self/exe` at the call site). The runtime execs the
 * payload from that mount, so the path is the one that disappears on exit. `APPDIR` is accepted
 * only when it names the same directory. It is not a fallback: a dev or extracted launch can
 * inherit another AppImage's `APPDIR`, and quitting would then SIGKILL that app's processes.
 */
export function appImageMount(env, selfExe) {
  const fromExe = mountOf(selfExe);
  if (!fromExe) return null;
  const fromEnv = typeof env.APPDIR === 'string' ? stripTrailingSlash(env.APPDIR) : '';
  // A different APPDIR is another app. The processes to reap are still on this binary's mount.
  if (isMountPath(fromEnv) && fromEnv !== fromExe) return fromExe;
  return fromExe;
}

function isMountPath(dir) {
  return dir.startsWith(MOUNT_PREFIX) && dir.length > MOUNT_PREFIX.length;
}

function stripTrailingSlash(dir) {
  return dir.length > 1 && dir.endsWith('/') ? dir.slice(0, -1) : dir;
}

/** `/proc` appends this once the file behind the mapping is gone. The path before it is the one that was mapped. */
function exePath(exe) {
  const suffix = ' (deleted)';
  return exe.endsWith(suffix) ? exe.slice(0, -suffix.length) : exe;
}

/** Pids, other than this process, whose executable is on `mount`. */
export function pidsOnMount(mount, processes, selfPid) {
  if (!mount) return [];
  const prefix = `${mount}/`;
  const pids = [];
  for (const proc of processes) {
    if (proc.pid === selfPid) continue;
    const exe = exePath(proc.exe);
    if (exe === mount || exe.startsWith(prefix)) pids.push(proc.pid);
  }
  return pids;
}

/** `{ pid, exe }` for each process under `procRoot` whose `exe` link can be read. */
export function listProcExes(procRoot = '/proc') {
  let names;
  try {
    names = readdirSync(procRoot);
  } catch {
    return [];
  }
  const out = [];
  for (const name of names) {
    if (!/^[0-9]+$/.test(name)) continue;
    try {
      out.push({ pid: Number(name), exe: readlinkSync(`${procRoot}/${name}/exe`) });
    } catch {
      // Gone, or not readable. A process we cannot see is not one we can reap.
    }
  }
  return out;
}

/**
 * Kills every process whose executable is on this process's AppImage mount, then waits until
 * those processes are gone or `budgetMs` has passed. No mount: does nothing.
 */
export function reapAppImageChildren(opts) {
  const mount = appImageMount(opts.env, opts.selfExe);
  if (!mount) return { mount: null, killed: [], left: [] };

  const killed = [];
  let waited = 0;
  let announced = false;
  for (;;) {
    const pids = pidsOnMount(mount, opts.listProcesses(), opts.selfPid);
    if (!announced && pids.length > 0) {
      announced = true;
      opts.log?.(
        `[main] ${pids.length} child process(es) still have this AppImage's binary mapped. ` +
          'Killing them before the mount goes away.',
      );
    }
    for (const pid of pids) {
      if (!killed.includes(pid)) killed.push(pid);
      try {
        opts.kill(pid, 'SIGKILL');
      } catch {
        // Already gone, or not ours.
      }
    }
    const left = pids.filter((pid) => opts.alive(pid));
    if (left.length === 0) return { mount, killed, left: [] };
    if (waited >= opts.budgetMs) {
      opts.log?.(
        `[main] ${left.length} of those processes were still alive after ${opts.budgetMs} ms. Exiting anyway.`,
      );
      return { mount, killed, left };
    }
    const step = Math.min(10, opts.budgetMs - waited);
    opts.pause(step);
    waited += step;
  }
}

/** On Linux, reap mount-backed children in the `exit` hook, before the AppImage runtime unmounts. */
export function installAppImageQuitReap(hooks = {}) {
  const platform = hooks.platform ?? process.platform;
  if (platform !== 'linux') return;
  const onExit = hooks.onExit ?? ((fn) => process.on('exit', fn));
  onExit(() => {
    try {
      reapAppImageChildren({
        env: hooks.env ?? process.env,
        selfExe: hooks.selfExe ?? readSelfExe(),
        selfPid: hooks.selfPid ?? process.pid,
        listProcesses: hooks.listProcesses ?? (() => listProcExes()),
        kill: hooks.kill ?? ((pid, sig) => process.kill(pid, sig)),
        alive: hooks.alive ?? processAlive,
        pause: hooks.pause ?? pauseMs,
        budgetMs: hooks.budgetMs ?? REAP_BUDGET_MS,
        log: hooks.log ?? ((line) => console.log(line)),
      });
    } catch (err) {
      console.error('[main] Could not reap AppImage-mounted children:', err);
    }
  });
}

function readSelfExe() {
  try {
    return readlinkSync('/proc/self/exe');
  } catch {
    return '';
  }
}

function pauseMs(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      // SharedArrayBuffer can be blocked. A short spin still lets SIGKILL land.
    }
  }
}

/**
 * True when `stat` (the contents of `/proc/<pid>/stat`) says the process is a zombie or dead.
 * A zombie is not running. `kill(pid, 0)` still succeeds for one, until the parent reaps it.
 */
export function procIsGone(stat) {
  if (typeof stat !== 'string') return false;
  const close = stat.lastIndexOf(')');
  if (close < 0 || close + 2 >= stat.length) return false;
  const state = stat[close + 2];
  return state === 'Z' || state === 'X';
}

function processAlive(pid) {
  try {
    process.kill(pid, 0);
  } catch (err) {
    return err.code === 'EPERM';
  }
  try {
    return !procIsGone(readFileSync(`/proc/${pid}/stat`, 'utf8'));
  } catch {
    return true;
  }
}
