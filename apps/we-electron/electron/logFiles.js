/** Account-owned diagnostic files. Renderer IPC never supplies a source or destination pathname. */
import { randomUUID } from 'node:crypto';
import { constants, createWriteStream } from 'node:fs';
import { lstat, mkdir, open, readdir, realpath, rename, unlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import archiver from 'archiver';

export function createLogFiles({
  dataPath,
  shell,
  dialog,
  parent = () => undefined,
  listFiles = readdir,
  openFile = open,
}) {
  return {
    async openFolder() {
      const folder = join(dataPath(), 'logs');
      await mkdir(folder, { recursive: true });
      if ((await lstat(folder)).isSymbolicLink()) throw new Error('The log folder must not be a symlink.');
      const error = await shell.openPath(folder);
      if (error) throw new Error(error);
    },
    async exportLogs() {
      const account = dataPath();
      const selected = await dialog.showSaveDialog(parent(), {
        title: 'Export executor logs',
        defaultPath: 'we-executor-logs.zip',
        filters: [{ name: 'ZIP archive', extensions: ['zip'] }],
      });
      if (selected.canceled || !selected.filePath) return null;
      if (dataPath() !== account) throw new Error('The account changed. Export its logs again.');
      const destination = selected.filePath;
      // Resolve directory aliases before comparing; the selected filename may not exist yet.
      const target = join(await realpath(dirname(resolve(destination))), basename(destination));
      const canonicalAccount = await realpath(account);
      const canonicalLogs = await realpath(join(account, 'logs')).catch((error) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (
        (dirname(target) === canonicalLogs && target.endsWith('.log')) ||
        (dirname(target) === canonicalAccount && /^ad4m.*\.log$/.test(basename(target)))
      ) {
        throw new Error('Choose a ZIP destination, not an active log file.');
      }
      const temporary = join(dirname(destination), `.${basename(destination)}.${randomUUID()}.tmp`);
      const handles = new Set();
      const sources = [];
      const archive = archiver('zip', { zlib: { level: 6 } });
      const output = createWriteStream(temporary, { flags: 'wx', mode: 0o600 });
      const closed = new Promise((resolve) => output.once('close', resolve));
      try {
        const done = new Promise((resolve, reject) => {
          output.on('close', resolve);
          output.on('error', reject);
          archive.on('error', reject);
          archive.on('warning', reject);
        });
        // Observe rejection immediately, including while discovering files.
        void done.catch(() => {});
        archive.pipe(output);
        const add = async (directory, prefix, matches) => {
          try {
            const stat = await lstat(directory);
            if (!stat.isDirectory() || stat.isSymbolicLink()) return;
          } catch (error) {
            if (error.code === 'ENOENT') return;
            throw error;
          }
          let names;
          try {
            names = await listFiles(directory);
          } catch (error) {
            if (error.code === 'ENOENT') return;
            throw error;
          }
          for (const name of names.filter(matches).sort()) {
            try {
              const path = join(directory, name);
              if (!(await lstat(path)).isFile()) continue;
              // Do not follow a log file replaced by a symlink between listing and opening.
              const handle = await openFile(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
              handles.add(handle);
              const snapshot = await handle.stat();
              if (!snapshot.isFile()) continue;
              // Bound each stream to its discovered size even while an executor keeps appending.
              const source = snapshot.size
                ? handle.createReadStream({ autoClose: true, end: snapshot.size - 1 })
                : Buffer.alloc(0);
              if (snapshot.size) {
                // The FileHandle-backed stream exclusively owns closure, including on destroy.
                handles.delete(handle);
                const closed = new Promise((resolve) => source.once('close', resolve));
                source.on('error', () => {}); // archiver reports it; closure must remain observed.
                sources.push({ stream: source, closed });
              }
              archive.append(source, { name: `${prefix}${name}` });
            } catch (error) {
              // Rotation may remove a listed name. Keep the remaining available records.
              if (error.code !== 'ENOENT') throw error;
            }
          }
        };
        // Read through the resolved account path: a symlinked account folder still exports its host
        // logs. A symlinked `logs` folder inside it is still skipped by `add`.
        await add(join(canonicalAccount, 'logs'), 'logs/', (name) => name.endsWith('.log'));
        await add(canonicalAccount, '', (name) => /^ad4m.*\.log$/.test(name));
        await Promise.all([archive.finalize(), done]);
        // The account can change while the archive is written. Do not publish another account's
        // export under the name the user chose; the catch below removes the temporary file.
        if (dataPath() !== account) throw new Error('The account changed. Export its logs again.');
        await rename(temporary, destination);
        return destination;
      } catch (error) {
        archive.abort();
        for (const source of sources) source.stream.destroy();
        output.destroy();
        await closed;
        await Promise.all(sources.map((source) => source.closed));
        await unlink(temporary).catch(() => {});
        throw error;
      } finally {
        // Source streams own transferred handles. Only never-transferred handles close here.
        await Promise.all(sources.map((source) => source.closed));
        await Promise.allSettled([...handles].map((handle) => handle.close()));
      }
    },
  };
}
