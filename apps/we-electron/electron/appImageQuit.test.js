/**
 * Quitting an AppImage must reap Chromium children whose executable is still on the FUSE mount.
 * The runtime unmounts that mount as the main process exits, and the next page-in is SIGBUS.
 */
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, describe, expect, it } from 'vitest';

import {
  appImageMount,
  installAppImageQuitReap,
  listProcExes,
  pidsOnMount,
  procIsGone,
  reapAppImageChildren,
} from './appImageQuit.js';

const root = mkdtempSync(join(tmpdir(), 'we-appimage-quit-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const mount = '/tmp/.mount_WE Dev8fqQO3';

describe('appImageMount', () => {
  it('reads the mount from this process, not from APPDIR', () => {
    expect(appImageMount(`${mount}/we-dev`)).toBe(mount);
  });

  it('returns null when this process is not on a mount, whatever APPDIR says', () => {
    expect(appImageMount('/usr/bin/electron')).toBeNull();
    expect(appImageMount('')).toBeNull();
  });
});

describe('pidsOnMount', () => {
  const processes = [
    { pid: 1, exe: `${mount}/we-dev` },
    { pid: 2, exe: `${mount}/we-dev` },
    { pid: 3, exe: '/usr/bin/ad4m-executor' },
    { pid: 4, exe: '/tmp/.mount_other/we-dev' },
    { pid: 5, exe: `${mount}/we-dev (deleted)` },
  ];

  it('returns only other processes whose executable is on this mount', () => {
    expect(pidsOnMount(mount, processes, 1)).toEqual([2, 5]);
  });

  it('returns nothing when there is no mount', () => {
    expect(pidsOnMount(null, processes, 1)).toEqual([]);
  });
});

describe('listProcExes', () => {
  it('reads exe links and skips names that are not pids', () => {
    const proc = join(root, 'proc');
    mkdirSync(join(proc, '12'), { recursive: true });
    symlinkSync(`${mount}/we-dev`, join(proc, '12', 'exe'));
    mkdirSync(join(proc, 'self'));
    writeFileSync(join(proc, 'stat'), '');
    expect(listProcExes(proc)).toEqual([{ pid: 12, exe: `${mount}/we-dev` }]);
  });

  it('skips a pid whose exe link cannot be read', () => {
    const proc = join(root, 'proc-gone');
    mkdirSync(join(proc, '9'), { recursive: true });
    expect(listProcExes(proc)).toEqual([]);
  });

  it('returns nothing when the proc directory cannot be read', () => {
    expect(listProcExes(join(root, 'missing'))).toEqual([]);
  });
});

describe('reapAppImageChildren', () => {
  function harness(processes, { budgetMs = 30, aliveFor = 0 } = {}) {
    const kills = [];
    const logs = [];
    let scans = 0;
    const result = reapAppImageChildren({
      selfExe: `${mount}/we-dev`,
      selfPid: 1,
      listProcesses: () => {
        scans += 1;
        return processes.filter((proc) => proc.alive);
      },
      kill: (pid, sig) => {
        kills.push([pid, sig]);
        const proc = processes.find((item) => item.pid === pid);
        if (proc) proc.alive = scans <= aliveFor;
      },
      alive: (pid) => processes.find((item) => item.pid === pid)?.alive ?? false,
      pause: () => {},
      budgetMs,
      log: (line) => logs.push(line),
    });
    return { result, kills, logs };
  }

  it('does nothing when this process is not an AppImage', () => {
    const kills = [];
    const result = reapAppImageChildren({
      selfExe: '/usr/bin/electron',
      selfPid: 1,
      listProcesses: () => [{ pid: 2, exe: '/usr/bin/electron' }],
      kill: (pid, sig) => kills.push([pid, sig]),
      alive: () => true,
      pause: () => {},
      budgetMs: 0,
    });
    expect(result).toEqual({ mount: null, killed: [], left: [] });
    expect(kills).toEqual([]);
  });

  it('does not kill the processes of another AppImage when this process is not on a mount', () => {
    const kills = [];
    const result = reapAppImageChildren({
      selfExe: '/usr/bin/electron',
      selfPid: 1,
      listProcesses: () => [{ pid: 2, exe: '/tmp/.mount_other/we-dev' }],
      kill: (pid, sig) => kills.push([pid, sig]),
      alive: () => true,
      pause: () => {},
      budgetMs: 0,
    });
    expect(result).toEqual({ mount: null, killed: [], left: [] });
    expect(kills).toEqual([]);
  });

  it('reaps only this mount and leaves another AppImage alone', () => {
    const processes = [
      { pid: 2, exe: `${mount}/we-dev`, alive: true },
      { pid: 4, exe: '/tmp/.mount_other/we-dev', alive: true },
    ];
    const kills = [];
    const result = reapAppImageChildren({
      selfExe: `${mount}/we-dev`,
      selfPid: 1,
      listProcesses: () => processes.filter((proc) => proc.alive),
      kill: (pid, sig) => {
        kills.push([pid, sig]);
        const proc = processes.find((item) => item.pid === pid);
        if (proc) proc.alive = false;
      },
      alive: (pid) => processes.find((item) => item.pid === pid)?.alive ?? false,
      pause: () => {},
      budgetMs: 0,
      log: () => {},
    });
    expect(kills).toEqual([[2, 'SIGKILL']]);
    expect(result).toMatchObject({ mount, killed: [2], left: [] });
    expect(processes.find((proc) => proc.pid === 4).alive).toBe(true);
  });

  it('kills mount-backed children and waits until they are gone', () => {
    const processes = [
      { pid: 1, exe: `${mount}/we-dev`, alive: true },
      { pid: 2, exe: `${mount}/we-dev`, alive: true },
      { pid: 3, exe: '/home/nico/.local/bin/ad4m-executor', alive: true },
    ];
    const { result, kills, logs } = harness(processes);
    expect(kills).toEqual([[2, 'SIGKILL']]);
    expect(result.killed).toEqual([2]);
    expect(result.left).toEqual([]);
    expect(logs[0]).toContain('Killing them before the mount goes away');
    expect(processes.find((proc) => proc.pid === 3).alive).toBe(true);
  });

  it('reports a child that is still alive when the wait runs out', () => {
    const processes = [{ pid: 2, exe: `${mount}/we-dev`, alive: true }];
    const { result, logs } = harness(processes, { budgetMs: 20, aliveFor: 100 });
    expect(result.left).toEqual([2]);
    expect(logs.some((line) => line.includes('still alive'))).toBe(true);
  });
});

describe('procIsGone', () => {
  it('treats a zombie as gone, including when the name contains parentheses', () => {
    expect(procIsGone('8 (we-dev) Z 1 1 1')).toBe(true);
    expect(procIsGone('8 (we (dev)) R 1 1 1')).toBe(false);
    expect(procIsGone('8 (we-dev) X 1')).toBe(true);
  });

  it('does not guess when the stat line has no state', () => {
    expect(procIsGone('')).toBe(false);
    expect(procIsGone(null)).toBe(false);
  });
});

describe('installAppImageQuitReap', () => {
  it('does not register an exit hook off Linux', () => {
    let registered = false;
    installAppImageQuitReap({ platform: 'darwin', onExit: () => (registered = true) });
    expect(registered).toBe(false);
  });

  it('reaps on the exit hook', () => {
    let hook;
    const kills = [];
    installAppImageQuitReap({
      platform: 'linux',
      onExit: (fn) => (hook = fn),
      selfExe: `${mount}/we-dev`,
      selfPid: 1,
      listProcesses: () => [{ pid: 8, exe: `${mount}/we-dev` }],
      kill: (pid, sig) => kills.push([pid, sig]),
      alive: () => false,
      pause: () => {},
      budgetMs: 0,
      log: () => {},
    });
    hook();
    expect(kills).toEqual([[8, 'SIGKILL']]);
  });
});
