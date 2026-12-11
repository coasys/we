/** Account-owned diagnostic files. Renderer IPC never supplies a source or destination pathname. */
import { randomUUID } from 'node:crypto';
import { constants, createReadStream, createWriteStream } from 'node:fs';
import { lstat, mkdir, open, readdir, rename, unlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import archiver from 'archiver';

export function createLogFiles({ dataPath, shell, dialog, parent = () => undefined }) {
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
      const target = resolve(destination);
      if (
        (dirname(target) === resolve(account, 'logs') && target.endsWith('.log')) ||
        (dirname(target) === resolve(account) && /^ad4m.*\.log$/.test(basename(target)))
      ) {
        throw new Error('Choose a ZIP destination, not an active log file.');
      }
      const temporary = join(dirname(destination), `.${basename(destination)}.${randomUUID()}.tmp`);
      const handles = [];
      const archive = archiver('zip', { zlib: { level: 6 } });
      const output = createWriteStream(temporary, { flags: 'wx', mode: 0o600 });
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
            if (!(await lstat(directory)).isDirectory() || (await lstat(directory)).isSymbolicLink()) return;
          } catch (error) {
            if (error.code === 'ENOENT') return;
            throw error;
          }
          for (const name of (await readdir(directory)).filter(matches).sort()) {
            const path = join(directory, name);
            if (!(await lstat(path)).isFile()) continue;
            // Do not follow a log file replaced by a symlink between listing and opening.
            const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
            handles.push(handle);
            const snapshot = await handle.stat();
            if (!snapshot.isFile()) continue;
            // Bound each stream to its discovered size even while an executor keeps appending.
            const source = snapshot.size
              ? createReadStream(path, { fd: handle.fd, autoClose: false, end: snapshot.size - 1 })
              : Buffer.alloc(0);
            archive.append(source, { name: `${prefix}${name}` });
          }
        };
        await add(join(account, 'logs'), 'logs/', (name) => name.endsWith('.log'));
        await add(account, '', (name) => /^ad4m.*\.log$/.test(name));
        await archive.finalize();
        await done;
        await rename(temporary, destination);
        return destination;
      } catch (error) {
        archive.abort();
        output.destroy();
        await unlink(temporary).catch(() => {});
        throw error;
      } finally {
        await Promise.all(handles.map((handle) => handle.close()));
      }
    },
  };
}
