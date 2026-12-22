import { mkdir, mkdtemp, open, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createLogFiles } from './logFiles.js';

let root;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'we-log-export-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});
it('opens only the account log directory and propagates shell refusal', async () => {
  const shell = { openPath: vi.fn(async () => '') };
  const logs = createLogFiles({ dataPath: () => root, shell, dialog: {} });
  await logs.openFolder('ignored renderer path');
  expect(shell.openPath).toHaveBeenCalledWith(join(root, 'logs'));
  shell.openPath.mockResolvedValue('No application');
  await expect(logs.openFolder()).rejects.toThrow('No application');
});
it('cancel does not create an archive or inspect source files', async () => {
  const logs = createLogFiles({
    dataPath: () => root,
    shell: {},
    dialog: { showSaveDialog: async () => ({ canceled: true }) },
  });
  expect(await logs.exportLogs()).toBeNull();
  expect(await readdir(root)).toEqual([]);
});
it('archives only account logs, not unrelated files or symlinks', async () => {
  await mkdir(join(root, 'logs'));
  await writeFile(join(root, 'logs/executor-0.log'), 'runtime-record');
  await writeFile(join(root, 'ad4m.log'), 'host-record');
  await writeFile(join(root, 'ad4m.previous.log'), 'previous-host-record');
  await writeFile(join(root, 'secrets.json'), 'never-export-secret');
  await symlink(join(root, 'secrets.json'), join(root, 'logs/linked.log'));
  const destination = join(root, 'out.zip');
  const logs = createLogFiles({
    dataPath: () => root,
    shell: {},
    dialog: { showSaveDialog: async () => ({ filePath: destination }) },
  });
  expect(await logs.exportLogs()).toBe(destination);
  const zip = await readFile(destination);
  expect(zip.subarray(0, 2).toString()).toBe('PK');
  expect(zip.includes(Buffer.from('logs/executor-0.log'))).toBe(true);
  expect(zip.includes(Buffer.from('ad4m.log'))).toBe(true);
  expect(zip.includes(Buffer.from('ad4m.previous.log'))).toBe(true);
  expect(zip.includes(Buffer.from('linked.log'))).toBe(false);
  expect(zip.includes(Buffer.from('secrets.json'))).toBe(false);
});
it('refuses an account switch while the save dialog is open', async () => {
  let account = root;
  const logs = createLogFiles({
    dataPath: () => account,
    shell: {},
    dialog: {
      showSaveDialog: async () => {
        account = join(root, 'other');
        return { filePath: join(root, 'out.zip') };
      },
    },
  });
  await expect(logs.exportLogs()).rejects.toThrow('account changed');
  expect(await readdir(root)).toEqual([]);
});
it('exports the host logs of an account folder that is a symlink', async () => {
  const real = join(root, 'real-account');
  await mkdir(join(real, 'logs'), { recursive: true });
  await writeFile(join(real, 'logs/executor-0.log'), 'runtime-record');
  await writeFile(join(real, 'ad4m.log'), 'host-record');
  const linked = join(root, 'linked-account');
  await symlink(real, linked);
  const destination = join(root, 'out.zip');
  const logs = createLogFiles({
    dataPath: () => linked,
    shell: {},
    dialog: { showSaveDialog: async () => ({ filePath: destination }) },
  });
  expect(await logs.exportLogs()).toBe(destination);
  const zip = await readFile(destination);
  expect(zip.includes(Buffer.from('logs/executor-0.log'))).toBe(true);
  expect(zip.includes(Buffer.from('ad4m.log'))).toBe(true);
});
it('refuses an account switch while the archive is written and leaves no file', async () => {
  await mkdir(join(root, 'logs'));
  await writeFile(join(root, 'logs/executor-0.log'), 'runtime-record');
  await writeFile(join(root, 'ad4m.log'), 'host-record');
  // dataPath is read before the dialog, after it, and before the ZIP is published.
  let reads = 0;
  const destination = join(root, 'out.zip');
  const logs = createLogFiles({
    dataPath: () => (++reads <= 2 ? root : join(root, 'other')),
    shell: {},
    dialog: { showSaveDialog: async () => ({ filePath: destination }) },
  });
  await expect(logs.exportLogs()).rejects.toThrow('account changed');
  expect(reads).toBe(3);
  expect((await readdir(root)).sort()).toEqual(['ad4m.log', 'logs']);
});
it('does not open a symlinked log directory outside the account', async () => {
  await symlink(tmpdir(), join(root, 'logs'));
  const shell = { openPath: vi.fn() };
  await expect(createLogFiles({ dataPath: () => root, shell, dialog: {} }).openFolder()).rejects.toThrow('symlink');
  expect(shell.openPath).not.toHaveBeenCalled();
});

it('refuses to overwrite a source log as the chosen ZIP destination', async () => {
  await mkdir(join(root, 'logs'));
  const file = join(root, 'logs/executor-0.log');
  await writeFile(file, 'keep this run');
  const logs = createLogFiles({
    dataPath: () => root,
    shell: {},
    dialog: { showSaveDialog: async () => ({ filePath: file }) },
  });
  await expect(logs.exportLogs()).rejects.toThrow('active log file');
  expect(await readFile(file, 'utf8')).toBe('keep this run');
});

it('keeps remaining records when rotation removes a name after listing', async () => {
  await mkdir(join(root, 'logs'));
  await writeFile(join(root, 'logs/executor-0.log'), 'current');
  await writeFile(join(root, 'logs/executor-1.log'), 'rotated');
  const destination = join(root, 'out.zip');
  const logs = createLogFiles({
    dataPath: () => root,
    shell: {},
    dialog: { showSaveDialog: async () => ({ filePath: destination }) },
    listFiles: async (folder) => {
      const names = await readdir(folder);
      if (folder === join(root, 'logs')) await rm(join(folder, 'executor-1.log'));
      return names;
    },
  });
  await logs.exportLogs();
  const archive = await readFile(destination);
  expect(archive.includes(Buffer.from('executor-0.log'))).toBe(true);
  expect(archive.includes(Buffer.from('executor-1.log'))).toBe(false);
  expect((await readdir(root)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
});
it('awaits output closure and removes a partial archive on a real discovery failure', async () => {
  await mkdir(join(root, 'logs'));
  const destination = join(root, 'out.zip');
  const logs = createLogFiles({
    dataPath: () => root,
    shell: {},
    dialog: { showSaveDialog: async () => ({ filePath: destination }) },
    listFiles: async () => {
      throw Object.assign(new Error('access denied'), { code: 'EACCES' });
    },
  });
  await expect(logs.exportLogs()).rejects.toThrow('access denied');
  expect(await readdir(root)).toEqual(['logs']);
});

it('rejects a failed output stream without waiting forever for archive finalization', async () => {
  const logs = createLogFiles({
    dataPath: () => root,
    shell: {},
    dialog: { showSaveDialog: async () => ({ filePath: join(root, 'missing/out.zip') }) },
  });
  await expect(logs.exportLogs()).rejects.toMatchObject({ code: 'ENOENT' });
  expect(await readdir(root)).toEqual([]);
});

it('preserves the original failure after a nonempty source owns a FileHandle-backed stream', async () => {
  await mkdir(join(root, 'logs'));
  await writeFile(join(root, 'logs/executor-0.log'), 'nonempty record\n'.repeat(10000));
  const handles = [];
  const logs = createLogFiles({
    dataPath: () => root,
    shell: {},
    dialog: { showSaveDialog: async () => ({ filePath: join(root, 'out.zip') }) },
    openFile: async (...args) => {
      const handle = await open(...args);
      handles.push(handle);
      return handle;
    },
    listFiles: async (folder) => {
      if (folder === root) throw Object.assign(new Error('original discovery failure'), { code: 'EACCES' });
      return readdir(folder);
    },
  });
  await expect(logs.exportLogs()).rejects.toMatchObject({ message: 'original discovery failure', code: 'EACCES' });
  expect(handles).toHaveLength(1);
  expect(handles[0].fd).toBe(-1);
  expect(await readdir(root)).toEqual(['logs']);
});

it.each(['account', 'logs', 'account-path'])('refuses active logs through a %s directory alias', async (aliasKind) => {
  const account = join(root, 'account');
  await mkdir(join(account, 'logs'), { recursive: true });
  const alias = join(root, 'alias');
  await symlink(aliasKind === 'logs' ? join(account, 'logs') : account, alias);
  const name = aliasKind === 'logs' ? 'executor-0.log' : 'ad4m.log';
  const file = join(aliasKind === 'logs' ? join(account, 'logs') : account, name);
  await writeFile(file, 'keep this run');
  const logs = createLogFiles({
    dataPath: () => (aliasKind === 'account-path' ? alias : account),
    shell: {},
    dialog: { showSaveDialog: async () => ({ filePath: join(aliasKind === 'account-path' ? account : alias, name) }) },
  });
  await expect(logs.exportLogs()).rejects.toThrow('active log file');
  expect(await readFile(file, 'utf8')).toBe('keep this run');
});

it('exports host logs when the account has no logs directory', async () => {
  await writeFile(join(root, 'ad4m.log'), 'host-only');
  const destination = join(root, 'out.zip');
  const logs = createLogFiles({
    dataPath: () => root,
    shell: {},
    dialog: { showSaveDialog: async () => ({ filePath: destination }) },
  });
  expect(await logs.exportLogs()).toBe(destination);
  expect((await readFile(destination)).includes(Buffer.from('ad4m.log'))).toBe(true);
});
