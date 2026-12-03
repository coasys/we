/**
 * The local world with real processes: scripts stand where the identity store and the executor of an
 * ad4m checkout would, and print and wait as the test says.
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Checkout } from '../src/world/checkout.ts';
import { LocalWorld } from '../src/world/local.ts';
import { Proc } from '../src/world/proc.ts';

const dirs: string[] = [];
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'acceptance-local-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function script(path: string, body: string): string {
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(process.platform !== 'linux')('the local world', () => {
  /** A checkout whose store says it listens, and whose executor never ends. */
  function checkout() {
    const root = temp();
    const testsJs = join(root, 'tests/js');
    mkdirSync(join(testsJs, 'scripts'), { recursive: true });
    writeFileSync(join(testsJs, 'scripts/centralized-agent-language-hash'), 'QmAgent\n');
    writeFileSync(
      join(testsJs, 'bootstrapSeed.json'),
      JSON.stringify({ languageLanguageBundle: 'bundle', neighbourhoodLanguage: 'QmNeighbourhood' }),
    );
    const pidFile = join(root, 'init.pid');
    return {
      testsJs,
      pidFile,
      checkout: {
        testsJs,
        identityStore: script(
          join(root, 'identity-store'),
          'echo "identity-store listening on http://127.0.0.1:9 store-key k"\nexec sleep 60',
        ),
        executor: script(join(root, 'ad4m-executor'), `echo $$ > '${pidFile}'\nexec sleep 60`),
      } as Checkout,
    };
  }

  it('says why it could not start, also when stopping what did start fails', async () => {
    const fixture = checkout();
    script(fixture.checkout.identityStore, 'echo no database >&2\nexit 1');
    const stop = vi.spyOn(LocalWorld.prototype, 'stop').mockRejectedValue(new Error('still running: store'));
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(LocalWorld.start(fixture.checkout)).rejects.toThrow('exited before listening line');
      expect(said).toHaveBeenCalledWith(expect.stringContaining('still running: store'));
      dirs.push((stop.mock.contexts[0] as LocalWorld).dir);
    } finally {
      stop.mockRestore();
      said.mockRestore();
    }
  });

  it('stops an executor’s `init` that is still running when the world stops', async () => {
    const fixture = checkout();
    const world = await LocalWorld.start(fixture.checkout);
    dirs.push(world.dir);
    const init = expect(world.initDataFolder(join(world.dir, 'data'))).rejects.toThrow('init of');
    await vi.waitFor(() => expect(readFileSync(fixture.pidFile, 'utf8')).toMatch(/\d+\n/));
    const pid = Number(readFileSync(fixture.pidFile, 'utf8'));
    try {
      await world.stop();
      expect(alive(pid)).toBe(false);
      await init;
    } finally {
      if (alive(pid)) process.kill(-pid, 'SIGKILL');
    }
  });

  it('reads the store key from the store’s listening line', async () => {
    const world = await LocalWorld.start(checkout().checkout);
    dirs.push(world.dir);
    try {
      expect(world.storeKey).toBe('k');
    } finally {
      await world.stop();
    }
  });

  it('starts no process once the world stops', async () => {
    const fixture = checkout();
    const world = await LocalWorld.start(fixture.checkout);
    dirs.push(world.dir);
    await world.stop();
    expect(() => world.spawn('late', 'sh', ['-c', 'sleep 60'], {})).toThrow('the world stopped before late started');
    await expect(world.startExecutor({ name: 'late' })).rejects.toThrow('the world stopped before init of');
    expect(existsSync(fixture.pidFile)).toBe(false);
  });

  it('has the scan read every folder its languages keep data in', async () => {
    const fixture = checkout();
    const world = await LocalWorld.start(fixture.checkout);
    dirs.push(world.dir);
    try {
      const data = join(world.dir, 'data');
      world.writeLanguageSettings(data);
      const settings = readdirSync(join(data, 'ad4m/languages')).map(
        (address) =>
          JSON.parse(readFileSync(join(data, 'ad4m/languages', address, 'settings.json'), 'utf8')) as {
            storagePath: string;
          },
      );
      expect(settings).toHaveLength(3);
      for (const { storagePath } of settings) {
        expect(existsSync(storagePath)).toBe(true);
        const read = world.scanPaths().some((path) => storagePath === path || storagePath.startsWith(path + sep));
        expect(read, storagePath).toBe(true);
      }
    } finally {
      await world.stop();
    }
  });
});

describe.skipIf(process.platform !== 'linux')('a process of the world', () => {
  const start = (command: string) => {
    const log = join(temp(), 'proc.log');
    return { log, proc: new Proc('test', 'sh', ['-c', command], { log }) };
  };

  it('has in its log what was still in the pipes when it was stopped', async () => {
    // A process outside the group holds the pipe and writes after the leader has ended.
    const { log, proc } = start('setsid sh -c "sleep 0.8; echo late-line" & sleep 0.3; echo first-line');
    await proc.done();
    await proc.stop();
    expect(readFileSync(log, 'utf8')).toContain('first-line\n');
    expect(readFileSync(log, 'utf8')).toContain('late-line\n');
  });

  it('does not wait for ever on a pipe something else holds open', async () => {
    const { proc } = start('setsid sleep 9 & sleep 0.3; echo up');
    await proc.done();
    const from = Date.now();
    await proc.stop();
    expect(Date.now() - from).toBeLessThan(8000);
  }, 15_000);

  // A process of the group holds the pipes and writes after the leader has ended, as unread output
  // is still in them when `exit` is reported.
  const LATE = '(sleep 0.4; echo the-reason) & exit 1';

  it('reads a line still in the pipes when it exits, before it answers a wait', async () => {
    const { proc } = start(LATE);
    try {
      await expect(proc.waitFor((l) => l === 'the-reason', 10_000, 'the reason')).resolves.toBe('the-reason');
    } finally {
      await proc.stop();
    }
  });

  it('has its last lines in the failure of a wait, and once it is done', async () => {
    const waited = start(LATE).proc;
    const done = start(LATE).proc;
    try {
      await expect(waited.waitFor(() => false, 10_000, 'a line')).rejects.toThrow(
        /exited before a line; last lines:\nthe-reason/,
      );
      await done.done();
      expect(done.tail(1)).toBe('the-reason');
    } finally {
      await Promise.all([waited.stop(), done.stop()]);
    }
  });

  it('puts what it prints in its log and not on the runner’s own output', async () => {
    vi.stubEnv('ACCEPTANCE_VERBOSE', '1');
    const out = vi.spyOn(process.stdout, 'write');
    const err = vi.spyOn(process.stderr, 'write');
    try {
      const { log, proc } = start('echo printed-by-the-process; echo printed-on-stderr >&2');
      await proc.done();
      await proc.stop();
      expect(readFileSync(log, 'utf8')).toContain('printed-by-the-process');
      const said = [...out.mock.calls, ...err.mock.calls].map((call) => String(call[0])).join('');
      expect(said).not.toContain('printed-');
    } finally {
      out.mockRestore();
      err.mockRestore();
      vi.unstubAllEnvs();
    }
  });
});
